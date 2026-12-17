// worker/src/backoffice/suivi-communes.ts
// Étape 1 du remaniement du backoffice (2026-11-03, avec Léandre) : rendre visible tout seul ce
// qu'on découvrait jusqu'ici en fouillant la base.
// - GET /anomalies : incohérences entre forfait, formule, convention, DPA, prix (page Aujourd'hui) ;
// - GET /communes/:id/demarrage : liste de démarrage d'une commune, cochée automatiquement à
//   partir de ce qui existe en base (fiche commune).
// Lecture seule : rien n'est modifié ici.
import { Hono } from 'hono';
import { backofficeMiddleware } from '../middleware/backoffice';
import { z } from 'zod';
import { supabaseSelect, supabaseSelectTout, supabaseSelectParIds, supabaseCount, supabaseUpsert, journaliser } from '../db';
import { infosContratDpa, infosContratDpaPlusieurs } from './facturation';
import { LIBELLES_ONGLETS } from './convention-document';
import { peutReconduireOffre, RECONDUCTIONS_MAX } from './conventions';
import { SLUGS_COMMUNES_TEST } from '../lib/communes-test';
import { FORMULES_SOUHAITEES, JOURS_VALIDITE_DEMANDE } from '../lib/formule-commune';
import { PLACES_FONDATRICES } from './tarification';
import { santeDatatourisme } from '../lib/agenda-tourisme';

const app = new Hono();
app.use('*', backofficeMiddleware);

// Au-delà, la page d'accueil du site dit « nous consulter » : une fondatrice plus grande est
// probablement une erreur de saisie ou un test (cas d'Istres, 44 000 habitants, 2026-11-03).
const POPULATION_MAX_FONDATRICE = 8000;
const JOURS_CONVENTION_EN_ATTENTE = 30;

export type Anomalie = { code: string; gravite: 'haute' | 'moyenne' | 'info'; commune_id: string | null; commune_nom: string | null; commune_slug: string | null; message: string };

// Communes réellement suivies : fondatrices et payantes, hors démo, commune nationale et test.
async function communesSuivies(env: any) {
  const communes = await supabaseSelect(env, 'communes', {
    select: 'id,nom,slug,forfait,formule,statut_client,prix_annuel_ttc,population',
    forfait: 'not.in.(Gratuit)', niveau_national: 'not.is.true', acces_libre: 'not.is.true', slug: `not.in.(${SLUGS_COMMUNES_TEST.join(',')})`,
    order: 'nom.asc',
  });
  return communes.filter((cm: any) => cm.forfait && cm.statut_client !== 'resiliee');
}

const estPayante = (cm: any) => cm.forfait !== 'Fondateur';
const normaliserNom = (nom: string) => nom.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Règles pures, testables sans base : prend les données déjà lues, renvoie les anomalies.
export function detecterAnomalies(
  communes: any[], conventions: any[], dpaManquants: Map<string, number>, maintenant = Date.now(),
): Anomalie[] {
  const anomalies: Anomalie[] = [];
  const ajouter = (code: string, gravite: Anomalie['gravite'], cm: any, message: string) =>
    anomalies.push({ code, gravite, commune_id: cm?.id ?? null, commune_nom: cm?.nom ?? null, commune_slug: cm?.slug ?? null, message });

  for (const cm of communes) {
    if (!cm.formule) {
      ajouter('formule_manquante', 'haute', cm, 'Aucune formule enregistrée : ni modération automatique des photos, ni bilan mensuel.');
    }
    if (estPayante(cm) && cm.statut_client === 'active' && !cm.prix_annuel_ttc) {
      ajouter('prix_manquant', 'haute', cm, `Forfait « ${cm.forfait} » sans prix annuel : absente du chiffre d'affaires prévu.`);
    }
    const sesConventions = conventions.filter((cv) => cv.commune_id === cm.id && cv.statut !== 'annulee');
    if (cm.forfait === 'Fondateur') {
      if (!sesConventions.length) {
        ajouter('convention_manquante', 'moyenne', cm, 'Commune fondatrice sans convention.');
      }
      if ((cm.population ?? 0) > POPULATION_MAX_FONDATRICE) {
        ajouter('fondatrice_hors_cible', 'moyenne', cm, `Commune fondatrice de ${cm.population.toLocaleString('fr-FR')} habitants : au-delà de ${POPULATION_MAX_FONDATRICE.toLocaleString('fr-FR')}, l'offre est sur devis. Erreur ou test ?`);
      }
    }
    for (const cv of sesConventions) {
      const jours = Math.floor((maintenant - new Date(cv.created_at).getTime()) / 86400000);
      if (['brouillon', 'envoyee'].includes(cv.statut) && jours > JOURS_CONVENTION_EN_ATTENTE) {
        ajouter('convention_en_attente', 'info', cm, `Convention ${cv.statut === 'brouillon' ? 'en brouillon' : 'envoyée, non signée'} depuis ${jours} jours.`);
      }
    }
    const manquants = dpaManquants.get(cm.id) ?? 0;
    if (manquants > 0) {
      ajouter('dpa_incomplet', 'moyenne', cm, `Contrat DPA : ${manquants} information(s) manquante(s).`);
    }
  }

  const parNom = new Map<string, any[]>();
  for (const cm of communes) parNom.set(normaliserNom(cm.nom), [...(parNom.get(normaliserNom(cm.nom)) ?? []), cm]);
  for (const doublons of parNom.values()) {
    if (doublons.length < 2) continue;
    for (const cm of doublons) {
      ajouter('doublon', 'moyenne', cm, `Existe en ${doublons.length} exemplaires (adresses : ${doublons.map((d) => '/' + d.slug).join(', ')}).`);
    }
  }

  const fondatrices = communes.filter((cm) => cm.forfait === 'Fondateur').length;
  if (fondatrices > PLACES_FONDATRICES) {
    ajouter('places_fondatrices', 'moyenne', null, `${fondatrices} communes au forfait Fondateur pour ${PLACES_FONDATRICES} places annoncées.`);
  }

  const ordre = { haute: 0, moyenne: 1, info: 2 };
  return anomalies.sort((a, b) => ordre[a.gravite] - ordre[b.gravite] || (a.commune_nom ?? '').localeCompare(b.commune_nom ?? ''));
}

// — Parcours d'une commune (étape 2 du remaniement, 2026-11-03) —
// Une seule étape calculée à partir de ce qui existe (statut client, forfait, échéance, étapes de
// démarrage), au lieu de six champs à croiser à la main, et la prochaine action à mener.
type Etape = { cle: string; fait: boolean; detail?: string };
export type Parcours = { etape: string; libelle: string; prochaine_action: string | null; onglet: string | null; cle_action: string | null };

const JOURS_AVANT_RENOUVELLEMENT = 60;
// Ce qu'il faut faire pour chaque étape de démarrage manquante, et l'onglet de la fiche où le faire.
const ACTIONS: Record<string, [string, string | null]> = {
  formule: ['Enregistrer la formule de la commune', 'dossier'],
  convention: ['Faire signer la convention', 'dossier'],
  dpa: ['Compléter le contrat DPA', 'dossier'],
  facture: ['Émettre la première facture', 'dossier'],
  connexion: ['Obtenir une première connexion de la mairie (lien de connexion directe)', 'utilisateurs'],
  actualite: ['Aider la mairie à publier sa première actualité', null],
  evenement: ['Proposer d’ajouter un premier événement à l’agenda', null],
  habitants: ['Faire connaître l’application aux habitants : affiche et stickers', null],
  infos: ['Renseigner les horaires et le téléphone de la mairie', 'configuration'],
  logo: ['Ajouter le logo de la commune', 'configuration'],
  dechets: ['Configurer le calendrier des déchets', null],
  signalement: ['Traiter un premier signalement d’habitant', null],
};
const ORDRE_ABONNEE = ['formule', 'convention', 'dpa', 'facture', 'connexion', 'actualite', 'evenement', 'habitants', 'infos', 'logo', 'dechets', 'signalement'];
const ORDRE_GRATUITE = ['connexion', 'actualite', 'evenement', 'habitants', 'infos', 'logo', 'dechets', 'signalement'];

export function calculerParcours(commune: any, etapes: Etape[], maintenant = Date.now()): Parcours {
  const faite = (cle: string) => etapes.find((e) => e.cle === cle)?.fait ?? true;
  const premiereManquante = (ordre: string[]) => {
    const cle = ordre.find((k) => etapes.some((e) => e.cle === k) && !faite(k));
    if (!cle) return null;
    const detail = etapes.find((e) => e.cle === cle)?.detail;
    return { cle, action: ACTIONS[cle][0] + (cle === 'habitants' && detail ? ` (${detail})` : ''), onglet: ACTIONS[cle][1] };
  };
  const parcours = (etape: string, libelle: string, suite: { cle: string; action: string; onglet: string | null } | null) =>
    ({ etape, libelle, prochaine_action: suite?.action ?? null, onglet: suite?.onglet ?? null, cle_action: suite?.cle ?? null });

  if (commune.statut_client === 'resiliee') return parcours('resiliee', 'Résiliée', null);
  if (commune.statut_client === 'suspendue') return parcours('suspendue', 'Suspendue', null);

  if (commune.forfait && commune.forfait !== 'Gratuit') {
    const libelle = commune.forfait === 'Fondateur' ? 'Fondatrice' : 'Payante';
    if (commune.prochaine_echeance) {
      const jours = Math.ceil((new Date(commune.prochaine_echeance).getTime() - maintenant) / 86400000);
      if (jours <= JOURS_AVANT_RENOUVELLEMENT) {
        const date = new Date(commune.prochaine_echeance).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
        return parcours('a_renouveler', `À renouveler (${libelle.toLowerCase()})`, { cle: `renouvellement-${commune.prochaine_echeance}`, action: `Préparer le renouvellement : échéance le ${date}`, onglet: 'dossier' });
      }
    }
    return parcours('abonnee', libelle, premiereManquante(ORDRE_ABONNEE));
  }

  if (!faite('connexion')) return parcours('espace_ouvert', 'Espace ouvert, jamais utilisé', premiereManquante(ORDRE_GRATUITE));
  if (!faite('actualite') || !faite('habitants')) return parcours('prise_en_main', 'Prise en main', premiereManquante(ORDRE_GRATUITE));
  return parcours('active', 'Active', premiereManquante(ORDRE_GRATUITE) ?? { cle: 'offre-payante', action: 'Proposer une offre payante', onglet: 'dossier' });
}

// Demandes de changement de formule envoyées depuis l'app (volet « Votre formule », migration 105) :
// en tête de la page Aujourd'hui, à rappeler sous 48 h. Elles se closent d'elles-mêmes quand la
// formule ou le palier de la commune change (voir clorerDemandesFormule, administration.ts).
async function anomaliesDemandesFormule(env: any): Promise<Anomalie[]> {
  const demandes = await supabaseSelect(env, 'demandes_formule', {
    select: 'commune_id,formule_souhaitee,telephone,created_at,user_id', statut: 'eq.en_attente',
    created_at: `gte.${new Date(Date.now() - JOURS_VALIDITE_DEMANDE * 86400000).toISOString()}`, order: 'created_at.asc',
  }).catch(() => [] as any[]);
  if (!demandes.length) return [];
  const [communes, demandeurs] = await Promise.all([
    supabaseSelect(env, 'communes', { select: 'id,nom,slug', id: `in.(${demandes.map((d: any) => d.commune_id).join(',')})` }),
    supabaseSelect(env, 'users', { select: 'id,prenom,nom,role', id: `in.(${demandes.map((d: any) => d.user_id).filter(Boolean).join(',') || '00000000-0000-0000-0000-000000000000'})` }),
  ]);
  return demandes.map((d: any) => {
    const cm = communes.find((x: any) => x.id === d.commune_id);
    const u = demandeurs.find((x: any) => x.id === d.user_id);
    const quand = new Date(d.created_at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
    return {
      code: 'demande_formule', gravite: 'haute' as const, commune_id: d.commune_id, commune_nom: cm?.nom ?? null, commune_slug: cm?.slug ?? null,
      message: `📞 Demande de formule « ${FORMULES_SOUHAITEES[d.formule_souhaitee as keyof typeof FORMULES_SOUHAITEES] ?? d.formule_souhaitee} » le ${quand}`
        + `${u ? ` par ${u.prenom} ${u.nom} (${u.role})` : ''}, téléphone ${d.telephone ?? 'non donné'} : à rappeler sous 48 h ouvrées.`,
    };
  });
}

// Onglets offerts par une convention fondatrice (migrations 119-120) arrivant à leur date de fin :
// - reconduction tacite à venir (formule gratuite) : rappel entre J-90 et J-60, tant qu'un refus peut
//   encore être notifié à la mairie (préavis de 2 mois) ;
// - fermeture à venir (offre non reconductible, refusée ou 4 ans atteints) : rappel dans les 30 jours,
//   pour appeler la mairie et proposer l'abonnement.
// Règle pure, testable sans base.
export function anomalieFinOffre(conv: any, fin: string, noms: string[], maintenant = Date.now()): { message: string; gravite: Anomalie['gravite'] } | null {
  const jours = Math.ceil((new Date(fin + 'T23:59:59Z').getTime() - maintenant) / 86400000);
  const date = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
  const liste = noms.join(', ');
  if (peutReconduireOffre(conv)) {
    if (jours > 90 || jours <= 60) return null;
    const limite = new Date(fin + 'T12:00:00Z');
    limite.setUTCMonth(limite.getUTCMonth() - 2);
    return {
      gravite: 'info',
      message: `🔁 Onglets offerts (${liste}) jusqu'au ${date(fin)} : reconduits automatiquement pour 12 mois (reconduction ${(conv.offre_reconductions ?? 0) + 1}/${RECONDUCTIONS_MAX}). Pour arrêter : prévenir la mairie par mail avant le ${date(limite.toISOString().slice(0, 10))}, puis « Ne pas reconduire » sur la convention.`,
    };
  }
  if (jours > JOURS_RAPPEL_OFFRE) return null;
  return {
    gravite: 'moyenne',
    message: `🎁 Onglets offerts (${liste}) jusqu'au ${date(fin)}${conv?.offre_fin_mandat ? ', terme du mandat municipal' : conv?.formule === 'gratuit' ? (conv.offre_non_reconduite ? ', offre non reconduite' : ', fin des 4 ans') : ''} : appeler la mairie pour proposer l'abonnement, sinon ils se ferment seuls le lendemain.`,
  };
}

const JOURS_RAPPEL_OFFRE = 30;
async function anomaliesOngletsOfferts(env: any): Promise<Anomalie[]> {
  const limite = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  const onglets = await supabaseSelect(env, 'onglets_config', {
    select: 'commune_id,cle,offert_jusqu_au', offert_jusqu_au: `lte.${limite}`, actif: 'eq.true',
  }).catch(() => [] as any[]);
  if (!onglets.length) return [];
  const ids = [...new Set(onglets.map((o: any) => o.commune_id as string))];
  const [communes, conventions] = await Promise.all([
    supabaseSelect(env, 'communes', { select: 'id,nom,slug', id: `in.(${ids.join(',')})` }),
    supabaseSelect(env, 'conventions', {
      select: 'commune_id,formule,statut,offre_non_reconduite,offre_reconductions,offre_fin_mandat', commune_id: `in.(${ids.join(',')})`, statut: 'neq.annulee',
    }),
  ]);
  return ids.flatMap((id) => {
    const cm = communes.find((x: any) => x.id === id);
    const siens = onglets.filter((o: any) => o.commune_id === id);
    const fin = siens.map((o: any) => o.offert_jusqu_au).sort()[0];
    const a = anomalieFinOffre(conventions.find((cv: any) => cv.commune_id === id), fin, siens.map((o: any) => LIBELLES_ONGLETS[o.cle] ?? o.cle));
    return a ? [{ code: 'offre_fin_proche', gravite: a.gravite, commune_id: id, commune_nom: cm?.nom ?? null, commune_slug: cm?.slug ?? null, message: a.message }] : [];
  });
}

// Agenda « Autour de moi » privé des fêtes des offices de tourisme, sans que personne ne le voie
// (état des lieux du 2026-12-02, point 4b) : une anomalie pour toutes les communes.
export async function anomaliesDatatourisme(env: any): Promise<Anomalie[]> {
  const sante = await santeDatatourisme(env);
  if (sante.ok) return [];
  return [{
    code: 'datatourisme', gravite: sante.grave ? 'haute' : 'moyenne', commune_id: null, commune_nom: null, commune_slug: null,
    message: `DATAtourisme : ${sante.raison}. Les fêtes et manifestations des offices de tourisme n'apparaissent plus dans « Agenda → Autour de moi » (sans message aux habitants). Vérifier la clé dans l'espace DATAtourisme, puis le secret du Worker.`,
  }];
}

app.get('/anomalies', async (c) => {
  const [demandesFormule, offresFinProche, tourisme] = await Promise.all([
    anomaliesDemandesFormule(c.env), anomaliesOngletsOfferts(c.env), anomaliesDatatourisme(c.env).catch(() => [] as Anomalie[]),
  ]);
  const communes = await communesSuivies(c.env);
  const ids = communes.map((cm: any) => cm.id);
  if (!ids.length) return c.json({ anomalies: [...tourisme, ...demandesFormule, ...offresFinProche] });
  const [conventions, dpas] = await Promise.all([
    supabaseSelect(c.env, 'conventions', { select: 'commune_id,statut,created_at', commune_id: `in.(${ids.join(',')})` }),
    infosContratDpaPlusieurs(c.env, ids),
  ]);
  const dpaManquants = new Map<string, number>();
  for (const [id, d] of dpas) dpaManquants.set(id, d.champs.filter((ch: any) => !ch.valeur).length);
  // Plafonds d'inscriptions atteints ces dernières 24 h (lib/anti-robots.ts) : possible attaque de
  // robots, ou vrai succès d'un lancement — dans les deux cas, Léandre doit le savoir.
  const plafonds = await supabaseSelect(c.env, 'journal_activite', {
    select: 'details,created_at', action: 'eq.plafond_inscriptions',
    created_at: `gte.${new Date(Date.now() - 24 * 3600_000).toISOString()}`, order: 'created_at.desc', limit: '20',
  }).catch(() => [] as any[]);
  const alertesInscriptions: Anomalie[] = plafonds.map((p: any) => ({
    code: 'plafond_inscriptions', gravite: 'haute', commune_id: null, commune_nom: null, commune_slug: null,
    message: `Plafond d'inscriptions atteint (${p.details}) le ${new Date(p.created_at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })} : robots ou vrai lancement ? Les inscriptions reprennent seules après une heure.`,
  }));
  return c.json({ anomalies: [...tourisme, ...demandesFormule, ...alertesInscriptions, ...offresFinProche, ...detecterAnomalies(communes, conventions, dpaManquants)] });
});

// Liste de démarrage d'une commune (chaque étape se coche d'elle-même dès qu'elle est faite) et son
// parcours. Règles dans construireDemarrage, alimentée soit commune par commune (fiche :
// calculerDemarrage), soit pour toutes les communes d'un coup (liste des communes suivies :
// calculerDemarrages). Jamais calculerDemarrage en boucle : 7 à 16 requêtes PAR commune faisaient
// sauter la limite de sous-requêtes du Worker (« Aujourd'hui » en 500, constaté le 2026-12-14).
const COLONNES_DEMARRAGE = 'id,forfait,formule,statut_client,prochaine_echeance,logo_url,horaires_ouverture,telephone_mairie';
const FILTRE_HABITANTS = { role: 'eq.citoyen', compte_provisionne: 'not.is.true', compte_supprime_le: 'is.null', compte_visiteur_demo: 'not.is.true' };
const FILTRE_ACTUALITES = { or: '(section.is.null,section.eq.actualites)' };
const estPayanteOuFondatrice = (commune: any) => !!commune.forfait && commune.forfait !== 'Gratuit';

type DonneesDemarrage = {
  connexion: boolean; dechets: number; actualites: number; evenements: number; habitants: number; signalements: number;
  // Seulement pour une commune payante ou fondatrice :
  conventions?: { statut: string }[]; manquantsDpa?: number; factures?: number;
};

export function construireDemarrage(commune: any, d: DonneesDemarrage) {
  const etapes: { cle: string; groupe: 'mairie' | 'administratif'; libelle: string; fait: boolean; detail?: string }[] = [
    { cle: 'connexion', groupe: 'mairie', libelle: 'Quelqu’un à la mairie s’est connecté', fait: d.connexion },
    { cle: 'logo', groupe: 'mairie', libelle: 'Logo de la commune ajouté', fait: !!commune.logo_url },
    { cle: 'infos', groupe: 'mairie', libelle: 'Horaires et téléphone de la mairie renseignés', fait: !!(commune.horaires_ouverture && commune.telephone_mairie) },
    { cle: 'dechets', groupe: 'mairie', libelle: 'Calendrier des déchets configuré', fait: d.dechets > 0 },
    { cle: 'actualite', groupe: 'mairie', libelle: 'Première actualité publiée', fait: d.actualites > 0, detail: d.actualites ? `${d.actualites} publiée(s)` : undefined },
    { cle: 'evenement', groupe: 'mairie', libelle: 'Premier événement à l’agenda', fait: d.evenements > 0, detail: d.evenements ? `${d.evenements} au total` : undefined },
    { cle: 'habitants', groupe: 'mairie', libelle: '10 habitants inscrits', fait: d.habitants >= 10, detail: `${d.habitants} inscrit(s)` },
    { cle: 'signalement', groupe: 'mairie', libelle: 'Premier signalement traité', fait: d.signalements > 0 },
  ];

  if (estPayanteOuFondatrice(commune)) {
    const conventions = d.conventions ?? [];
    const manquantsDpa = d.manquantsDpa ?? 0;
    etapes.push({ cle: 'formule', groupe: 'administratif', libelle: 'Formule enregistrée (active modération et bilan)', fait: !!commune.formule, detail: commune.formule || undefined });
    if (commune.forfait === 'Fondateur') {
      etapes.push({ cle: 'convention', groupe: 'administratif', libelle: 'Convention signée', fait: conventions.some((cv) => cv.statut === 'signee'), detail: conventions[0]?.statut });
    }
    etapes.push({ cle: 'dpa', groupe: 'administratif', libelle: 'Contrat DPA complet', fait: manquantsDpa === 0, detail: manquantsDpa ? `${manquantsDpa} information(s) manquante(s)` : undefined });
    etapes.push({ cle: 'facture', groupe: 'administratif', libelle: 'Première facture émise', fait: (d.factures ?? 0) > 0 });
  }

  return { etapes, faites: etapes.filter((e) => e.fait).length, total: etapes.length, parcours: calculerParcours(commune, etapes) };
}

export type Demarrage = ReturnType<typeof construireDemarrage>;
const manquantsDpaDe = (dpa: any) => (dpa ? dpa.champs.filter((ch: any) => !ch.valeur).length : 0);

export async function calculerDemarrage(env: any, id: string): Promise<Demarrage | null> {
  const [commune] = await supabaseSelect(env, 'communes', { select: COLONNES_DEMARRAGE, id: `eq.${id}` });
  if (!commune) return null;
  const parCommune = { commune_id: `eq.${id}` };

  const [connexions, dechets, actualites, evenements, habitants, signalements] = await Promise.all([
    supabaseSelect(env, 'users', {
      select: 'id', ...parCommune, role: 'in.(admin,elu,maire)', derniere_connexion_streak: 'not.is.null', limit: '1',
    }),
    supabaseCount(env, 'dechets_config', parCommune),
    supabaseCount(env, 'articles', { ...parCommune, ...FILTRE_ACTUALITES }),
    supabaseCount(env, 'events', parCommune),
    supabaseCount(env, 'users', { ...parCommune, ...FILTRE_HABITANTS }),
    supabaseCount(env, 'alertes', { ...parCommune, statut: 'eq.resolue' }),
  ]);
  const donnees: DonneesDemarrage = { connexion: connexions.length > 0, dechets, actualites, evenements, habitants, signalements };

  if (estPayanteOuFondatrice(commune)) {
    const [conventions, dpa, factures] = await Promise.all([
      supabaseSelect(env, 'conventions', { select: 'statut', ...parCommune, statut: 'neq.annulee' }),
      infosContratDpa(env, id),
      supabaseCount(env, 'factures', parCommune),
    ]);
    Object.assign(donnees, { conventions, manquantsDpa: manquantsDpaDe(dpa), factures });
  }
  return construireDemarrage(commune, donnees);
}

// Toutes les communes demandées en un nombre FIXE de requêtes (16 par lot de 100 communes, plus la
// pagination), au lieu de 7 à 16 par commune. Mêmes filtres que calculerDemarrage : les lignes
// sont lues (colonne commune_id seule) puis comptées par commune.
export async function calculerDemarrages(env: any, ids: string[]): Promise<Map<string, Demarrage>> {
  const resultat = new Map<string, Demarrage>();
  if (!ids.length) return resultat;
  const lire = (table: string, filtres: Record<string, string>) =>
    supabaseSelectParIds(env, table, 'commune_id', ids, { select: 'commune_id', ...filtres });
  const [communes, connexions, dechets, actualites, evenements, habitants, signalements] = await Promise.all([
    supabaseSelectParIds(env, 'communes', 'id', ids, { select: COLONNES_DEMARRAGE }),
    lire('users', { role: 'in.(admin,elu,maire)', derniere_connexion_streak: 'not.is.null' }),
    lire('dechets_config', {}),
    lire('articles', FILTRE_ACTUALITES),
    lire('events', {}),
    lire('users', FILTRE_HABITANTS),
    lire('alertes', { statut: 'eq.resolue' }),
  ]);

  const payantes = communes.filter(estPayanteOuFondatrice).map((cm: any) => cm.id);
  const [conventions, dpas, factures] = payantes.length
    ? await Promise.all([
      supabaseSelectParIds(env, 'conventions', 'commune_id', payantes, { select: 'commune_id,statut', statut: 'neq.annulee' }),
      infosContratDpaPlusieurs(env, payantes),
      supabaseSelectParIds(env, 'factures', 'commune_id', payantes, { select: 'commune_id' }),
    ])
    : [[] as any[], new Map(), [] as any[]];

  const compter = (lignes: any[]) => {
    const n = new Map<string, number>();
    for (const l of lignes) n.set(l.commune_id, (n.get(l.commune_id) ?? 0) + 1);
    return n;
  };
  const [nConnexions, nDechets, nActualites, nEvenements, nHabitants, nSignalements, nFactures] =
    [connexions, dechets, actualites, evenements, habitants, signalements, factures].map(compter);

  for (const commune of communes) {
    const id = commune.id;
    const donnees: DonneesDemarrage = {
      connexion: (nConnexions.get(id) ?? 0) > 0, dechets: nDechets.get(id) ?? 0, actualites: nActualites.get(id) ?? 0,
      evenements: nEvenements.get(id) ?? 0, habitants: nHabitants.get(id) ?? 0, signalements: nSignalements.get(id) ?? 0,
    };
    if (estPayanteOuFondatrice(commune)) {
      Object.assign(donnees, {
        conventions: conventions.filter((cv: any) => cv.commune_id === id),
        manquantsDpa: manquantsDpaDe(dpas.get(id)), factures: nFactures.get(id) ?? 0,
      });
    }
    resultat.set(id, construireDemarrage(commune, donnees));
  }
  return resultat;
}

app.get('/communes/:id/demarrage', async (c) => {
  const demarrage = await calculerDemarrage(c.env, c.req.param('id'));
  if (!demarrage) return c.json({ erreur: 'Commune introuvable' }, 404);
  return c.json(demarrage);
});

// — Étape 3 (2026-11-04) : tâches de la page « Aujourd'hui » et vue en colonnes des communes —
// Communes « en mouvement » : fondatrices/payantes + gratuites réellement utilisées (au moins un
// vrai compte, même définition que la migration 091). Les ~14 000 espaces gratuits jamais
// utilisés ne sont que comptés : une carte chacun rendrait la vue illisible.
app.get('/communes-suivies', async (c) => {
  const [suivies, comptesReels, staff, decisions] = await Promise.all([
    communesSuivies(c.env),
    supabaseSelectTout(c.env, 'users', {
      select: 'commune_id', compte_provisionne: 'not.is.true', compte_supprime_le: 'is.null',
      compte_visiteur_demo: 'not.is.true', role: 'neq.superadmin',
    }),
    supabaseSelect(c.env, 'staff_backoffice', { select: 'id,nom,email', actif: 'eq.true', order: 'nom.asc' }),
    // Tolérant : sans la table (migration 093 pas encore passée), les tâches s'affichent quand même,
    // simplement sans report ni attribution.
    supabaseSelect(c.env, 'taches_suivi', { select: 'cle,masquee_jusqu_au,derniere_action,assignee_staff_id' }).catch(() => []),
  ]);
  const idsSuivies = new Set(suivies.map((cm: any) => cm.id));
  const idsUtilisees = [...new Set(comptesReels.map((u: any) => u.commune_id))].filter((id) => !idsSuivies.has(id)) as string[];
  // Par lots (supabaseSelectParIds) : des centaines d'identifiants dans une seule adresse la rendraient trop longue.
  const gratuitesUtilisees = await supabaseSelectParIds(c.env, 'communes', 'id', idsUtilisees, {
    select: 'id,nom,slug,forfait', niveau_national: 'not.is.true', acces_libre: 'not.is.true',
    slug: `not.in.(${SLUGS_COMMUNES_TEST.join(',')})`, statut_client: 'neq.resiliee',
  });
  const communes = [...suivies, ...gratuitesUtilisees];

  const demarrages = await calculerDemarrages(c.env, communes.map((cm: any) => cm.id));
  const parCle = new Map(decisions.map((d: any) => [d.cle, d]));
  const resultat = communes.map((cm: any) => {
    const d = demarrages.get(cm.id);
    if (!d) return null;
    const cle = d.parcours.cle_action ? `commune:${cm.id}:${d.parcours.cle_action}` : null;
    return {
      id: cm.id, nom: cm.nom, slug: cm.slug, forfait: cm.forfait,
      parcours: d.parcours, faites: d.faites, total: d.total,
      tache: cle ? { cle, ...(parCle.get(cle) ?? {}) } : null,
    };
  }).filter(Boolean);

  const nbGratuites = await supabaseCount(c.env, 'communes', { forfait: 'eq.Gratuit', niveau_national: 'not.is.true' });
  return c.json({
    communes: resultat,
    nb_espaces_inutilises: Math.max(0, nbGratuites - gratuitesUtilisees.length),
    staff: staff.map((s: any) => ({ id: s.id, libelle: `${s.nom} (${s.email})` })),
  });
});

// PUT /taches — décision du staff sur une tâche : « Fait » (masquée 7 jours, elle revient si le
// problème est toujours là), « Reporter » à une date, ou « Confier à » quelqu'un.
const JOURS_MASQUEE_APRES_FAIT = 7;
const tacheSchema = z.object({
  cle: z.string().regex(/^commune:[0-9a-f-]{36}:[a-z0-9-]{1,60}$/),
  action: z.enum(['faite', 'reporter', 'confier']),
  jusqu_au: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  assignee_staff_id: z.string().uuid().nullable().optional(),
});

app.put('/taches', async (c) => {
  const body = tacheSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: 'Tâche ou action invalide' }, 400);
  const { cle, action, jusqu_au, assignee_staff_id } = body.data;
  const aujourdhui = new Date().toISOString().slice(0, 10);

  const ligne: Record<string, unknown> = { cle, commune_id: cle.split(':')[1], updated_at: new Date().toISOString() };
  if (action === 'faite') {
    ligne.masquee_jusqu_au = new Date(Date.now() + JOURS_MASQUEE_APRES_FAIT * 86400000).toISOString().slice(0, 10);
    ligne.derniere_action = 'faite';
  } else if (action === 'reporter') {
    if (!jusqu_au || jusqu_au <= aujourdhui) return c.json({ erreur: 'Choisis une date à venir' }, 400);
    ligne.masquee_jusqu_au = jusqu_au;
    ligne.derniere_action = 'reportee';
  } else {
    ligne.assignee_staff_id = assignee_staff_id ?? null;
  }
  await supabaseUpsert(c.env, 'taches_suivi', [ligne], 'cle');
  await journaliser(c.env, c.get('staff_id'), 'tache_' + action, `${cle}${ligne.masquee_jusqu_au ? ' — masquée jusqu’au ' + ligne.masquee_jusqu_au : ''}`);
  return c.json({ ok: true });
});

export default app;
