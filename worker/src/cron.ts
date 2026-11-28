// worker/src/cron.ts
import { supabaseDelete, supabaseSelect, supabaseSelectTout, supabaseUpdate, journaliser } from './db';
import { deleteObject } from './storage';
import { romprePresenceCitoyenne, verifierSuspensionNoShow, crediterOrganisationAction } from './lib/points-citoyens';
import { envoyerEmailEcheance } from './backoffice/email-commune';
import { corrigerEmailsInvalides } from './backoffice/prospection';
import { gererVariantesProspectionAutomatiquement } from './backoffice/prospection-ab';
import { verifierRelanceInactivite } from './backoffice/onboarding';
import { verifierSequenceOnboarding } from './backoffice/onboarding-drip';
import { synchroniserEmailsRecus } from './backoffice/emails-recus';
import { envoyerBilansMensuels } from './lib/bilan-mensuel';
import { anonymiserComptes } from './auth';
import { SLUG_EXPLORATEURS } from './middleware/explorateurs';
import { peutReconduireOffre, prolongerDouzeMois, RECONDUCTIONS_MAX } from './backoffice/conventions';

export async function nettoyerCoupsDeMainExpires(env: any) {
  const seuil = new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
  await supabaseDelete(env, 'coups_de_main', { expires_at: `lt.${seuil}` });
}

// Purge quotidienne de "Photo du jour" — chaque commune a sa propre durée de rétention
// (1 jour / 1 semaine / 1 mois), donc on ne peut plus se contenter d'un seul jour fixe.
// Les purges partent des LIGNES à purger (filtrées sur la durée la plus courte possible), puis ne
// chargent que les communes concernées. Ne jamais revenir à une boucle sur toutes les communes :
// la table en compte 14 000+ (prospects auto-activés), soit au moins une requête par commune et par
// routine — bien au-delà de la limite de sous-requêtes Cloudflare par exécution du cron, ce qui
// faisait planter la routine ET toutes celles qui la suivent. À l'inverse, un supabaseSelect simple
// sur communes n'en voit que 1000 (plafond PostgREST) — le bug initial du Mur des voisins (2026-10-16).
function parPaquets<T>(liste: T[], taille = 100): T[][] {
  const paquets: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) paquets.push(liste.slice(i, i + taille));
  return paquets;
}

async function chargerCommunesConcernees(env: any, lignes: any[], select: string): Promise<Map<string, any>> {
  const ids = [...new Set(lignes.map((l) => l.commune_id))];
  const communes = new Map<string, any>();
  for (const paquet of parPaquets(ids)) {
    for (const c of await supabaseSelect(env, 'communes', { select, id: `in.(${paquet.join(',')})` })) communes.set(c.id, c);
  }
  return communes;
}

async function supprimerParIds(env: any, table: string, ids: string[]) {
  for (const paquet of parPaquets(ids)) await supabaseDelete(env, table, { id: `in.(${paquet.join(',')})` });
}

const ilYa = (heures: number) => Date.now() - heures * 3600 * 1000;

// Communes de démonstration (acces_libre = true, ex. Bonvivre embarquée sur la page d'accueil) :
// exclues des trois purges de contenu éphémère (photo du jour, énigmes, mur) — sinon la démo se
// vide toute seule en quelques jours (2026-11-06).
export async function purgerPhotosDuJour(env: any) {
  const plusCourt = new Date(ilYa(24)).toISOString().slice(0, 10);
  const photos = await supabaseSelectTout(env, 'photos_du_jour', {
    select: 'id,r2_key,commune_id,date_publication', date_publication: `lt.${plusCourt}`, order: 'id.asc',
  });
  if (!photos.length) return;
  const communes = await chargerCommunesConcernees(env, photos, 'id,photo_jour_duree,acces_libre');

  const aPurger = photos.filter((p: any) => {
    if (communes.get(p.commune_id)?.acces_libre) return false; // démo (Bonvivre) : contenu permanent
    const duree = communes.get(p.commune_id)?.photo_jour_duree ?? 'semaine';
    const jours = duree === 'jour' ? 1 : duree === 'mois' ? 30 : 7;
    return p.date_publication < new Date(ilYa(jours * 24)).toISOString().slice(0, 10);
  });
  await Promise.all(aPurger.map((p: any) => deleteObject(env, p.r2_key)));
  await supprimerParIds(env, 'photos_du_jour', aPurger.map((p: any) => p.id));
}

// Purge quotidienne de "Énigme photo" — durée bien plus généreuse que Photo du jour
// (48h / 1 semaine / 1 mois / 6 mois / 1 an), puisqu'il faut le temps de se déplacer physiquement
// pour résoudre une énigme, contrairement à un flux social quotidien.
export async function purgerEnigmes(env: any) {
  const enigmes = await supabaseSelectTout(env, 'photos_enigmes', {
    select: 'id,r2_key,commune_id,created_at', created_at: `lt.${new Date(ilYa(48)).toISOString()}`, order: 'id.asc',
  });
  if (!enigmes.length) return;
  const communes = await chargerCommunesConcernees(env, enigmes, 'id,enigme_duree,acces_libre');

  const aPurger = enigmes.filter((e: any) => {
    if (communes.get(e.commune_id)?.acces_libre) return false; // démo (Bonvivre) : contenu permanent
    const duree = communes.get(e.commune_id)?.enigme_duree ?? 'mois';
    const heures = duree === '48h' ? 48
      : duree === 'semaine' ? 24 * 7
      : duree === '6mois' ? 24 * 30 * 6
      : duree === 'an' ? 24 * 365
      : 24 * 30; // 'mois' par défaut
    return new Date(e.created_at).getTime() < ilYa(heures);
  });
  await Promise.all(aPurger.map((e: any) => deleteObject(env, e.r2_key)));
  await supprimerParIds(env, 'photos_enigmes', aPurger.map((e: any) => e.id));
}

// Purge quotidienne du Mur des voisins — messages éphémères (24h ou 48h selon la commune).
// Les messages n'ont pas de photo (module simplifié), pas de nettoyage R2 nécessaire.
export async function purgerMur(env: any) {
  // Activité du jour (limite, points, notifications ; migration 124) : inutile au-delà de la journée.
  await supabaseDelete(env, 'mur_activite_jour', { jour: `lt.${new Date(ilYa(7 * 24)).toISOString().slice(0, 10)}` });
  const posts = await supabaseSelectTout(env, 'posts', {
    select: 'id,commune_id,created_at', created_at: `lt.${new Date(ilYa(24)).toISOString()}`, order: 'id.asc',
  });
  if (!posts.length) return;
  const communes = await chargerCommunesConcernees(env, posts, 'id,mur_duree,acces_libre');

  const aPurger = posts.filter((p: any) => {
    if (communes.get(p.commune_id)?.acces_libre) return false; // démo (Bonvivre) : contenu permanent
    const heures = (communes.get(p.commune_id)?.mur_duree ?? '48h') === '24h' ? 24 : 48;
    return new Date(p.created_at).getTime() < ilYa(heures);
  });
  await supprimerParIds(env, 'posts', aPurger.map((p: any) => p.id));
}

// Récupère TOUTES les clés R2 référencées dans une colonne d'une table, en paginant pour
// ne jamais tronquer (une clé oubliée = un fichier vivant supprimé par erreur : à éviter).
async function ajouterClesReferencees(env: any, table: string, colonne: string, cles: Set<string>) {
  const page = 1000;
  let offset = 0;
  for (;;) {
    const lignes = await supabaseSelect(env, table, { select: colonne, limit: String(page), offset: String(offset) });
    for (const l of lignes) { if (l[colonne]) cles.add(l[colonne]); }
    if (lignes.length < page) break;
    offset += page;
  }
}

// Purge des fichiers R2 orphelins du module "Mémoire du village" : un habitant peut
// choisir une photo / un audio puis abandonner le formulaire → l'objet reste sur R2 sans
// jamais être rattaché en base. On supprime uniquement les objets du préfixe .../memoire/
// vieux de plus de 2 jours ET absents de la base (délai de grâce large : un formulaire est
// toujours soumis en quelques minutes). Volontairement limité à ce module pour rester sûr —
// extensible aux autres préfixes une fois éprouvé.
export async function purgerOrphelinsMemoire(env: any) {
  if (!env.BUCKET_R2) return;

  const clesReferencees = new Set<string>();
  await ajouterClesReferencees(env, 'souvenir_images', 'r2_key', clesReferencees);
  await ajouterClesReferencees(env, 'souvenirs', 'audio_r2_key', clesReferencees);

  const graceMs = 2 * 24 * 3600 * 1000;
  const maintenant = Date.now();
  // Un seul parcours du bucket (clés "<commune_id>/memoire/..."), pas un list() par commune :
  // 14 000+ communes dépasseraient la limite de sous-requêtes du cron (voir parPaquets).
  let cursor: string | undefined;
  for (;;) {
    const res: any = await env.BUCKET_R2.list({ cursor, limit: 1000 });
    for (const obj of res.objects) {
      if (obj.key.split('/')[1] !== 'memoire') continue;
      const uploaded = obj.uploaded ? new Date(obj.uploaded).getTime() : 0;
      if (maintenant - uploaded < graceMs) continue;      // trop récent, peut-être en cours d'attache
      if (clesReferencees.has(obj.key)) continue;          // référencé en base → on garde
      await deleteObject(env, obj.key);
    }
    if (!res.truncated) break;
    cursor = res.cursor;
  }
}

// Clôture quotidienne des actions civiques (participation citoyenne — voir
// worker/src/lib/points-citoyens.ts) :
// 1. Scanné mais jamais validé par l'organisateur, 48h après la fin -> "non confirmé"
//    (ni point ni pénalité, pour ne jamais punir un simple oubli d'organisateur).
// 2. Inscrit mais jamais scanné -> no-show (pénalité + vérification de suspension).
// 3. Organisateur récompensé une fois l'action terminée (idempotent par événement).
export async function cloturerActionsCiviques(env: any) {
  // Part des événements terminés, pas des communes (voir le commentaire de parPaquets).
  const seuil48h = new Date(Date.now() - 48 * 3600 * 1000).toISOString();
  const maintenant = new Date().toISOString();
  const tousEvents = await supabaseSelectTout(env, 'events', {
    select: 'id,user_id,date_fin,commune_id', necessite_validation_presence: 'eq.true', date_fin: `lt.${maintenant}`, order: 'id.asc',
  });
  const parCommune = new Map<string, any[]>();
  for (const e of tousEvents) parCommune.set(e.commune_id, [...(parCommune.get(e.commune_id) || []), e]);

  for (const [communeId, eventsTermines] of parCommune) {
    const commune = { id: communeId };
    const idsEvents = eventsTermines.map((e: any) => e.id);

    const idsAssezVieux = eventsTermines.filter((e: any) => e.date_fin < seuil48h).map((e: any) => e.id);
    if (idsAssezVieux.length) {
      await supabaseUpdate(env, 'participations_citoyennes', { statut: 'non_confirme' }, {
        commune_id: `eq.${commune.id}`, event_id: `in.(${idsAssezVieux.join(',')})`, statut: 'eq.scanne',
      });
    }

    const inscritsJamaisScannes = await supabaseSelect(env, 'participations_citoyennes', {
      select: 'id,user_id', commune_id: `eq.${commune.id}`,
      event_id: `in.(${idsEvents.join(',')})`, statut: 'eq.inscrit',
    });
    for (const p of inscritsJamaisScannes) {
      await romprePresenceCitoyenne(env, commune.id, p.user_id, p, 'no_show');
      await verifierSuspensionNoShow(env, commune.id, p.user_id);
    }

    for (const event of eventsTermines) {
      await crediterOrganisationAction(env, commune.id, event);
    }
  }
}

// Onglets offerts par une convention fondatrice (migrations 119-120), le lendemain de leur date
// « offert jusqu'au » (dernier jour inclus) :
// - formule gratuite, reconduction possible (peutReconduireOffre) : prolongés de 12 mois (tacite) ;
// - sinon : fermés. Si l'offre était tout ce qui la distinguait du gratuit (Fondateur sans prix), la
//   commune repasse au forfait Gratuit et suit alors les changements du palier gratuit.
// Une commune abonnée entre-temps n'a plus de date (appliquerOngletsSurCommune les efface).
export async function fermerOngletsOfferts(env: any) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const expires = await supabaseSelect(env, 'onglets_config', {
    select: 'commune_id,cle,offert_jusqu_au', offert_jusqu_au: `lt.${aujourdhui}`,
  });
  if (!expires.length) return;
  const communes = [...new Set(expires.map((o: any) => o.commune_id as string))];
  const conventions = await supabaseSelect(env, 'conventions', {
    select: 'id,commune_id,formule,statut,offre_non_reconduite,offre_reconductions', commune_id: `in.(${communes.join(',')})`, statut: 'neq.annulee',
  });
  const conventionDe = (id: string) => conventions.find((cv: any) => cv.commune_id === id);
  const aReconduire = communes.filter((id) => peutReconduireOffre(conventionDe(id)));
  const aFermer = communes.filter((id) => !aReconduire.includes(id));

  for (const id of aReconduire) {
    const conv = conventionDe(id);
    const siens = expires.filter((o: any) => o.commune_id === id);
    for (const date of new Set(siens.map((o: any) => o.offert_jusqu_au as string))) {
      await supabaseUpdate(env, 'onglets_config', { offert_jusqu_au: prolongerDouzeMois(date) }, { commune_id: `eq.${id}`, offert_jusqu_au: `eq.${date}` });
    }
    const n = (conv.offre_reconductions ?? 0) + 1;
    await supabaseUpdate(env, 'conventions', { offre_reconductions: n, updated_at: new Date().toISOString() }, { id: `eq.${conv.id}` });
    await journaliser(env, null, 'offre_reconduite', `${id} — reconduction ${n}/${RECONDUCTIONS_MAX} : ${siens.map((o: any) => o.cle).join(', ')}`);
  }

  if (!aFermer.length) return;
  await supabaseUpdate(env, 'onglets_config', { actif: false, offert_jusqu_au: null }, {
    commune_id: `in.(${aFermer.join(',')})`, offert_jusqu_au: `lt.${aujourdhui}`,
  });
  await supabaseUpdate(env, 'communes', { forfait: 'Gratuit' }, {
    id: `in.(${aFermer.join(',')})`, forfait: 'eq.Fondateur', prix_annuel_ttc: 'is.null',
  });
  for (const id of aFermer) {
    await journaliser(env, null, 'onglets_offerts_fermes', `${id} — ${expires.filter((o: any) => o.commune_id === id).map((o: any) => o.cle).join(', ')}`);
  }
}

// Rappel d'échéance d'abonnement — 60 jours avant (voir migration 034_facturation.sql).
// Une seule relance par cycle : derniere_relance_echeance_le n'est remise à zéro que quand le
// staff marque l'échéance payée (POST /administration/communes/:id/abonnement/marquer-paye),
// donc pas de spam quotidien tant que rien n'a changé.
export async function relancerEcheancesFacturation(env: any) {
  const dans60Jours = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const communes = await supabaseSelect(env, 'communes', {
    select: 'id,nom,contact_email,email_mairie,prix_annuel_ttc,prochaine_echeance,derniere_relance_echeance_le',
    niveau_national: 'not.is.true',
    prochaine_echeance: `lte.${dans60Jours}`,
  });

  for (const commune of communes) {
    if (!commune.prochaine_echeance || commune.derniere_relance_echeance_le) continue;
    const destinataire = commune.contact_email || commune.email_mairie;
    if (!destinataire) continue;

    await envoyerEmailEcheance(env, {
      nomCommune: commune.nom, destinataire,
      echeance: commune.prochaine_echeance, montant: commune.prix_annuel_ttc,
    });
    await supabaseUpdate(env, 'communes', { derniere_relance_echeance_le: new Date().toISOString() }, { id: `eq.${commune.id}` });
  }
}

// Rattrapage quotidien des emails de prospects signalés en échec (bounces Resend, voir
// migration 030) : retente l'annuaire officiel pour chacun, dans l'espoir d'une adresse plus à
// jour. Ne renvoie rien tout seul — corrige juste la donnée pour le prochain envoi manuel.
export async function corrigerEmailsProspectsInvalides(env: any) {
  await corrigerEmailsInvalides(env);
}

// Vérification quotidienne des variantes A/B de l'email de présentation : bascule d'urgence si
// la variante active bounce trop, ou promotion d'un gagnant clairement établi (voir
// backoffice/prospection-ab.ts pour les seuils et le détail de la décision).
export async function verifierVariantesProspection(env: any) {
  await gererVariantesProspectionAutomatiquement(env);
}

// Relance douce si une commune a eu une 1re inscription citoyenne puis plus aucune activité
// depuis 5 à 9 jours (voir verifierRelanceInactivite dans backoffice/onboarding.ts).
export async function verifierRelancesInactiviteProspection(env: any) {
  await verifierRelanceInactivite(env);
}

// Séquence d'onboarding/upsell des communes gratuites (voir backoffice/onboarding-drip.ts) :
// 4 emails déclenchés par ancienneté du compte (J+3/J+7) et par signaux d'activation réels
// (jamais l'email 5 sur un critère de date seul).
export async function verifierSequenceOnboardingCommunes(env: any) {
  await verifierSequenceOnboarding(env);
}

// Comble les trous de "Réponses reçues" en repartant de la liste faisant autorité de Resend —
// voir synchroniserEmailsRecus (backoffice/emails-recus.ts) : le webhook seul ne suffit pas
// (constaté le 2026-08-27, réponses d'absence des mairies jamais capturées).
export async function synchroniserEmailsRecusProspection(env: any) {
  await synchroniserEmailsRecus(env);
}

// Bilan mensuel envoyé au maire des communes en formule Accompagné/Premium — voir
// lib/bilan-mensuel.ts pour le détail et le pourquoi (argument de vente, remplace l'idée
// initiale de sondage hebdo automatique). Branché sur le cron du 1er du mois à 3h.
export async function envoyerBilansMensuelsCommunes(env: any) {
  await envoyerBilansMensuels(env);
}

// Rafraîchissement quotidien du contenu de démo de "Bonvivre" (voir migrations 075 et 077) —
// ce contenu a été semé avec des décalages relatifs ("il y a 2 jours", "dans 4 jours"...) mais
// reste figé en absolu une fois en base : sans ce correctif, la démo vieillit comme un vrai
// contenu et finit par paraître abandonnée (retour utilisateur du 2026-10-06, actus de juin
// vues en octobre). On recale chaque nuit les mêmes décalages par rapport à "maintenant", pour
// une démo toujours fraîche, sans jamais avoir à y retoucher à la main. Les décalages ci-dessous
// doivent rester synchronisés avec ceux des deux migrations de seed — elles ne tournent qu'une
// fois (à la création des lignes), ce correctif tourne toutes les nuits et fait foi ensuite.
//
// Sécurité : on exige acces_libre = true en plus du slug, pas l'un ou l'autre — si "bonvivre"
// était un jour repurposé en vraie commune cliente (slug conservé mais acces_libre repassé à
// false), ce correctif doit s'arrêter de lui-même plutôt que d'écraser silencieusement les
// dates de contenus réels qu'un élu aurait pu nommer à l'identique par coïncidence. Toujours
// scopé par commune_id sur chaque requête (comme toute écriture de ce projet), donc même en cas
// de bug ici, aucune autre commune ne peut être affectée. Entouré d'un try/catch : une panne
// Supabase sur ce correctif cosmétique ne doit jamais faire échouer les tâches plus critiques
// du même cron (relances de facturation, prospection...) qui s'exécutent avant lui.
export async function rafraichirContenuDemoBonvivre(env: any) {
  try {
    await rafraichirContenuDemoBonvivreInterne(env);
  } catch (err) {
    console.error('rafraichirContenuDemoBonvivre a échoué (sans impact sur le reste du cron) :', err);
  }
}

// Décalage UTC (en minutes) d'un fuseau à un instant donné — gère automatiquement l'heure d'été/
// hiver, sans dépendance externe (Intl à heure fixe, dispo nativement dans le runtime Workers).
function decalageUTCMinutes(date: Date, zone: string): number {
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date)) parts[p.type] = p.value;
  const commeUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((commeUTC - date.getTime()) / 60000);
}

// Instant UTC correspondant à heure:minute LOCAL PARIS le jour calendaire de `jourCalendaire`
// (seule sa partie année/mois/jour UTC est utilisée). Centralise la gestion CET/CEST : ne jamais
// faire `new Date(... + n * 24h)` puis afficher l'heure attendue sans passer par cette fonction,
// sous peine de revivre le bug des heures "14:39"/"08:14" (décalage CEST/CET non pris en compte).
function instantParis(jourCalendaire: Date, heure: number, minute: number): Date {
  const aaaaMmJj = jourCalendaire.toISOString().slice(0, 10);
  const approx = new Date(`${aaaaMmJj}T${String(heure).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
  return new Date(approx.getTime() - decalageUTCMinutes(approx, 'Europe/Paris') * 60000);
}

// Contenu "evergreen" sans date réelle (marché, atelier...) : toujours dans `nbJours` jours à
// partir d'aujourd'hui, à une heure ronde fixe (heure de Paris).
function dansJoursA(nbJours: number, heure: number, minute = 0): Date {
  return instantParis(new Date(Date.now() + nbJours * 24 * 3600 * 1000), heure, minute);
}

// Contenu ancré sur une vraie date calendaire récurrente (11 Novembre, Halloween...) : la
// PROCHAINE occurrence de jour/mois à heure fixe (heure de Paris) — bascule automatiquement sur
// l'année suivante une fois la date dépassée, pour ne jamais sembler périmé ni dans le passé
// (contrairement à un décalage relatif comme "+18 jours", qui n'a pas de sens pour une date fixe
// — bug corrigé le 2026-10-07 : "Commémoration du 11 Novembre" placée au 25 octobre).
function prochaineOccurrence(mois: number, jourDuMois: number, heure: number, minute = 0): Date {
  const annee = new Date().getUTCFullYear();
  const cetteAnnee = instantParis(new Date(Date.UTC(annee, mois - 1, jourDuMois)), heure, minute);
  return cetteAnnee.getTime() > Date.now() ? cetteAnnee : instantParis(new Date(Date.UTC(annee + 1, mois - 1, jourDuMois)), heure, minute);
}

async function rafraichirContenuDemoBonvivreInterne(env: any) {
  const [commune] = await supabaseSelect(env, 'communes', { select: 'id,acces_libre', slug: 'eq.bonvivre' });
  if (!commune || !commune.acces_libre) return;
  const commune_id = commune.id;

  const jours = (n: number) => new Date(Date.now() + n * 24 * 3600 * 1000).toISOString();
  const heures = (n: number) => new Date(Date.now() + n * 3600 * 1000).toISOString();

  // Actualités : created_at = updated_at (jamais modifiées après publication dans ce seed).
  const actus: Array<[string, number]> = [
    ['Le marché du samedi fait son grand retour !', -2],
    ["Travaux de réfection de la rue principale : ce qu'il faut savoir", -5],
    ['Un nouveau composteur collectif au quartier des Tilleuls', -9],
    ['Halloween des enfants : le programme complet', -1],
    ['Nouveaux horaires de la mairie à partir de septembre', -12],
    ['Collecte de jouets solidaire : donnez une seconde vie à vos jouets', -1],
  ];
  for (const [titre, decalageJours] of actus) {
    const date = jours(decalageJours);
    await supabaseUpdate(env, 'articles', { created_at: date, updated_at: date }, { commune_id: `eq.${commune_id}`, titre: `eq.${titre}` });
  }

  // Alertes
  await supabaseUpdate(env, 'alertes', { created_at: heures(-3) }, { commune_id: `eq.${commune_id}`, titre: "eq.Fuite d'eau rue des Lilas" });
  await supabaseUpdate(env, 'alertes', { created_at: jours(-1) }, { commune_id: `eq.${commune_id}`, titre: "eq.Nid de frelons près de l'école" });
  await supabaseUpdate(env, 'alertes', { created_at: jours(-10), reponse_le: jours(-7) }, { commune_id: `eq.${commune_id}`, titre: "eq.Éclairage public défaillant place de l'Église" });

  // Coups de main : [titre, décalage création (jours), décalage expiration (jours)]
  const coupsDeMain: Array<[string, number, number]> = [
    ['Je prête ma perceuse et mon établi', -4, 85],
    ["Besoin d'aide pour tailler une haie", -2, 20],
    ['Disponible pour du babysitting occasionnel', -6, 60],
    ['Covoiturage recherché pour le marché de Noël', -1, 25],
  ];
  for (const [titre, creation, expiration] of coupsDeMain) {
    await supabaseUpdate(env, 'coups_de_main', { created_at: jours(creation), expires_at: jours(expiration) }, { commune_id: `eq.${commune_id}`, titre: `eq.${titre}` });
  }

  // Agenda — contenu "evergreen" : toujours à N jours d'aujourd'hui, heure ronde fixe (Paris).
  // [titre, décalage création (jours), décalage début (jours), heure début, minute début, durée (h)]
  const agendaRelatif: Array<[string, number, number, number, number, number]> = [
    ['Marché hebdomadaire', -2, 4, 8, 0, 5],
    ['Conseil municipal ouvert au public', -3, 9, 18, 30, 2],
    ['Atelier compostage', -5, 6, 10, 0, 2],
    ['Repas des aînés', -4, 22, 12, 0, 3],
  ];
  for (const [titre, creation, debutJours, heureDebut, minuteDebut, dureeHeures] of agendaRelatif) {
    const dateDebut = dansJoursA(debutJours, heureDebut, minuteDebut);
    const dateFin = new Date(dateDebut.getTime() + dureeHeures * 3600 * 1000);
    await supabaseUpdate(env, 'events', {
      created_at: dansJoursA(creation, 9, 0).toISOString(),
      date_debut: dateDebut.toISOString(), date_fin: dateFin.toISOString(),
    }, { commune_id: `eq.${commune_id}`, titre: `eq.${titre}` });
  }

  // Agenda — ancré sur une vraie date calendaire récurrente (jamais de décalage relatif ici,
  // voir prochaineOccurrence). [titre, mois, jour, heure début, minute début, durée (h),
  // décalage de création avant l'événement (jours)]
  const agendaAncre: Array<[string, number, number, number, number, number, number]> = [
    ['Halloween des enfants', 10, 31, 18, 0, 2, 4],
    ['Commémoration du 11 Novembre', 11, 11, 11, 0, 1, 6],
  ];
  for (const [titre, mois, jourDuMois, heureDebut, minuteDebut, dureeHeures, creationAvant] of agendaAncre) {
    const dateDebut = prochaineOccurrence(mois, jourDuMois, heureDebut, minuteDebut);
    const dateFin = new Date(dateDebut.getTime() + dureeHeures * 3600 * 1000);
    const dateCreation = new Date(dateDebut.getTime() - creationAvant * 24 * 3600 * 1000);
    await supabaseUpdate(env, 'events', {
      created_at: dateCreation.toISOString(),
      date_debut: dateDebut.toISOString(), date_fin: dateFin.toISOString(),
    }, { commune_id: `eq.${commune_id}`, titre: `eq.${titre}` });
  }
}


// Purge quotidienne des échecs de connexion de plus de 24 h (table tentatives_connexion, migration
// 083) : le verrou ne regarde que les 15 dernières minutes, le reste ne sert plus à rien.
export async function purgerTentativesConnexion(env: any) {
  await supabaseDelete(env, 'tentatives_connexion', { created_at: `lt.${new Date(Date.now() - 24 * 3600 * 1000).toISOString()}` });
}

// Journal des actions de l'éditeur (journal_activite, migration 043 : qui a fait quoi dans le
// backoffice, alertes d'inscription, bascules automatiques) : conservé 12 mois, durée annoncée dans
// la politique de confidentialité et le registre (2026-11-25). Les preuves qui doivent durer plus
// longtemps ont leur propre table : acceptations des CGU (5 ans après la fin du service), signatures
// de conventions, factures (10 ans).
export const DUREE_CONSERVATION_JOURNAL_MS = 365 * 24 * 3600 * 1000;
export async function purgerJournalActivite(env: any) {
  await supabaseDelete(env, 'journal_activite', { created_at: `lt.${new Date(Date.now() - DUREE_CONSERVATION_JOURNAL_MS).toISOString()}` });
}

// Échanges de prospection avec les mairies : conservés 3 ans (recommandation CNIL pour la
// prospection entre professionnels), durée annoncée dans la politique de confidentialité
// (section « Demandes envoyées depuis le site », 2026-11-06). Réponses reçues (emails_recus) et
// suivi des envois (envois_prospection) au-delà de 3 ans : supprimés. emails_rejetes n'est
// volontairement PAS purgée : c'est la liste d'opposition (adresses qui ont rejeté un email ou
// l'ont signalé comme indésirable), à garder pour ne plus jamais leur écrire.
// Mensuelle (le 1er à 3 h) : 2 requêtes, largement suffisant pour une durée de 3 ans.
export const DUREE_CONSERVATION_PROSPECTION_MS = 3 * 365.25 * 24 * 3600 * 1000;

export async function purgerEchangesProspection(env: any) {
  const limite = new Date(Date.now() - DUREE_CONSERVATION_PROSPECTION_MS).toISOString();
  await supabaseDelete(env, 'emails_recus', { created_at: `lt.${limite}` });
  await supabaseDelete(env, 'envois_prospection', { envoye_le: `lt.${limite}` });
}

// Décisions de modération des mairies (migration 122) : gardées 3 ans pour justifier un retrait ou
// une suspension contestés, durée annoncée dans la charte de publication et la politique de
// confidentialité. Même tâche mensuelle que la prospection.
export async function purgerDecisionsModeration(env: any) {
  await supabaseDelete(env, 'moderation_decisions', { created_at: `lt.${new Date(Date.now() - DUREE_CONSERVATION_PROSPECTION_MS).toISOString()}` });
}

// Espace Explorateurs (migration 098) : un compte de passage n'a pas vocation à durer. Anonymisé
// après 12 mois sans connexion — durée annoncée dans la politique de confidentialité (Léandre Sallé,
// entrepreneur individuel, en est responsable de traitement, pas une mairie). Même effacement que « Supprimer
// mon compte » (anonymiserComptes) : les réussites restent dans les classements, sans identité.
// Depuis le 2026-11-06, aussi : un compte qui n'a JAMAIS rien réussi (ni étape, ni énigme, ni
// parcours) 30 jours après sa création — profil typique d'un compte robot, et moins de données gardées.
// Lancée chaque heure, 10 comptes au plus par passage : 16 requêtes maximum, loin de la limite
// de 50 sous-requêtes par exécution (voir docs/journal-correctifs.md, export du 2026-10-26).
export async function purgerExplorateursInactifs(env: any) {
  const [espace] = await supabaseSelect(env, 'communes', { select: 'id', slug: `eq.${SLUG_EXPLORATEURS}`, niveau_national: 'eq.true' });
  if (!espace) return;
  const seuil = new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString();
  const seuil30 = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const inactifs = await supabaseSelect(env, 'users', {
    select: 'id',
    commune_id: `eq.${espace.id}`,
    compte_supprime_le: 'is.null',
    or: `(derniere_connexion_streak.lt.${seuil.slice(0, 10)},and(derniere_connexion_streak.is.null,created_at.lt.${seuil}),and(created_at.lt.${seuil30},etapes_chasse_validees.eq.0,enigmes_trouvees.eq.0,chasses_terminees.eq.0))`,
    limit: '10',
  });
  await anonymiserComptes(env, espace.id, inactifs.map((u: any) => u.id));
}
