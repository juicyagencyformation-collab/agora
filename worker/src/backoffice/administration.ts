// worker/src/backoffice/administration.ts
// Administration/suivi des communes clientes (Phase 1 du backoffice). Toutes les routes sont
// derrière backofficeMiddleware : accès staff transverse, pas de commune_id dans le jeton.
// On lit directement les tables existantes (communes, users, avis_application) et on calcule
// le stockage R2 réellement consommé par commune via le préfixe de clé `${commune_id}/`.
import { Hono } from 'hono';
import { z } from 'zod';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import { setCookie } from 'hono/cookie';
import { supabaseSelect, supabaseSelectTout, supabaseUpdate, supabaseInsert, supabaseDelete, supabaseCount, supabaseUpsert, journaliser } from '../db';
import { backofficeMiddleware, exigerAdmin, roleStaff } from '../middleware/backoffice';
import { hasherMotDePasse } from '../lib/password';
import { OPTIONS_COOKIE } from '../lib/securite';
import {
  envoyerEmailBienvenue, genererMotDePasseTemporaire,
  envoyerPresentation, contextePresentation, chargerModelePresentation,
  envoyerBienvenueInscription, envoyerRelanceInactivite, envoyerModeleGenerique,
  MODELE_PRESENTATION_DEFAUT, MODELE_BIENVENUE_INSCRIPTION_DEFAUT, MODELE_RELANCE_INACTIVITE_DEFAUT,
  MODELE_ONBOARDING_RELANCE_J3_DEFAUT, MODELE_ONBOARDING_CHECKIN_J7_DEFAUT,
  MODELE_ONBOARDING_ENCOURAGEMENT_J7_DEFAUT, MODELE_ONBOARDING_UPSELL_DEFAUT,
  genererLienConnexionDirecte, envoyerLienConnexionUtilisateur,
} from './email-commune';
import { uploaderFichier, deleteObject, urlLogoVersionnee } from '../storage';
import { versCsv } from '../lib/csv';
import { SLUGS_COMMUNES_TEST } from '../lib/communes-test';
import { chargerBareme, CLES_OFFRES_TEXTE, chargerOffresTexte, enregistrerOffreTexte } from './tarification';
import { avecAvoirs } from './avoirs';
import { CLES_CONTENU_TEXTE, chargerContenuTexte, enregistrerContenuTexte } from './contenu-texte';
import { detacherFichesAssociations } from '../lib/associations';
import { VERSION_CGU } from '../lib/cgu';
import { noterQuotaResend } from '../lib/email';

const STATUTS_CLIENT = ['active', 'suspendue', 'resiliee'] as const;

// Doit rester synchronisé avec ONGLETS_VALIDES dans worker/src/routes/moderation.ts (moins
// 'profil', qui n'est pas un module désactivable — c'est le compte du citoyen lui-même).
export const TOUS_LES_ONGLETS = [
  'actualites', 'alertes', 'thermometre', 'mur', 'agenda', 'coups_de_main', 'chasse_tresor',
  'conseil', 'annuaire', 'bulletin', 'photo_du_jour', 'enigmes', 'lois', 'memoire',
] as const;
// Palier gratuit : périmètre pilotable depuis le backoffice, stocké en base (table
// onglets_gratuits, migration 036) au lieu d'être figé ici — voir chargerOngletsGratuits et
// PUT /onglets-gratuits plus bas. Un changement de ce périmètre est GLOBAL et RÉTROACTIF :
// il s'applique immédiatement à toutes les communes actuellement sur forfait = 'Gratuit'.
export async function chargerOngletsGratuits(env: any): Promise<string[]> {
  const rows = await supabaseSelect(env, 'onglets_gratuits', { select: 'cle' });
  return rows.map((r: any) => r.cle);
}

// Écrit les 14 onglets d'une commune à partir de la liste des clés à activer, en UNE seule
// requête (upsert sur UNIQUE(commune_id, cle)) : crée les lignes manquantes, met à jour les
// autres. Avant le 2026-11-03 : une lecture puis une requête par onglet (~15) quand la commune
// avait déjà ses lignes, et une coupure en route laissait une moitié des onglets modifiée.
// Exportée : réutilisée par prospection.ts, onboarding.ts et routes/decouverte.ts.
// Efface aussi toute date « offert jusqu'au » (migration 119) : après un préréglage ou l'activation
// d'un abonnement, plus aucun onglet ne doit se fermer tout seul (voir conventions.ts, mettre-en-service).
export async function appliquerOngletsSurCommune(env: any, communeId: string, ongletsActifs: string[]): Promise<void> {
  await supabaseUpsert(env, 'onglets_config', TOUS_LES_ONGLETS.map((cle) => ({
    commune_id: communeId, cle, actif: ongletsActifs.includes(cle), offert_jusqu_au: null,
  })), 'commune_id,cle');
}

// Rôles gérables depuis le backoffice. 'superadmin' n'y figure JAMAIS — règle absolue du
// projet : ce rôle ne s'attribue qu'en base directement, jamais via une interface.
const ROLES_GERABLES = ['citoyen', 'admin', 'elu', 'maire'] as const;

const app = new Hono();
app.use('*', backofficeMiddleware);

// Somme des octets stockés dans R2 sous le préfixe d'une commune. Toutes les clés d'upload du
// projet sont préfixées `${commune_id}/...` (voir storage.ts et les routes d'upload), donc un
// simple list préfixé donne la consommation exacte. On boucle sur le curseur car list() est
// paginé (1000 objets max par page).
async function calculerStockageR2(env: any, commune_id: string): Promise<{ octets: number; nb_fichiers: number }> {
  if (!env.BUCKET_R2) return { octets: 0, nb_fichiers: 0 };
  let octets = 0;
  let nb_fichiers = 0;
  let cursor: string | undefined;
  do {
    const page = await env.BUCKET_R2.list({ prefix: `${commune_id}/`, cursor });
    for (const objet of page.objects) {
      octets += objet.size;
      nb_fichiers += 1;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return { octets, nb_fichiers };
}

// Communes « suivies » du backoffice (état des lieux du 2026-12-02) : celles qui ont de vrais
// utilisateurs (citoyen/admin/élu, hors comptes provisionnés et anonymisés) ou un forfait payant /
// Fondateur — jamais les ~35 000 espaces ouverts depuis le 2026-11-06 et restés vides. On lit d'abord
// les comptes (pour savoir quelles communes en ont), puis SEULEMENT ces communes, par paquets d'id
// (une URL avec des milliers d'id serait trop longue). La commune nationale reste exclue.
// `technique` = démo (acces_libre) ou commune de test (SLUGS_COMMUNES_TEST) : visible et ouvrable dans
// la liste, mais exclue de tous les chiffres (aperçu, Activité). Partagée par GET /communes et
// GET /activite : une seule définition de « commune suivie ».
const ROLES_CITOYENS = ['citoyen', 'admin', 'elu'];
const TAILLE_PAQUET_IDS = 150;
export async function chargerCommunesSuivies(env: any) {
  // compte_supprime_le: is.null — un compte anonymisé garde son ancien rôle mais ne doit plus être
  // compté ; compte_provisionne: neq.true — le compte générique auto-créé à l'activation (migration
  // 073) n'est pas une vraie personne. Admin et élu comptent comme citoyens (vraies personnes,
  // demandé par Léandre le 2026-08-19) ; superadmin non.
  const users = await supabaseSelectTout(env, 'users', { select: 'commune_id,role', compte_supprime_le: 'is.null', compte_provisionne: 'neq.true' });
  const nbCitoyens = new Map<string, number>();
  const nbAdmin = new Map<string, number>();
  const nbElu = new Map<string, number>();
  for (const u of users) {
    if (ROLES_CITOYENS.includes(u.role)) nbCitoyens.set(u.commune_id, (nbCitoyens.get(u.commune_id) ?? 0) + 1);
    if (u.role === 'admin') nbAdmin.set(u.commune_id, (nbAdmin.get(u.commune_id) ?? 0) + 1);
    else if (u.role === 'elu') nbElu.set(u.commune_id, (nbElu.get(u.commune_id) ?? 0) + 1);
  }

  const select = 'id,slug,nom,population,logo_url,contact_email,forfait,quota_go,statut_client,prochaine_echeance,prix_annuel_ttc,duree_engagement_mois,email_invalide,created_at,acces_libre,espace_officiel';
  const ids = [...nbCitoyens.keys()].filter(Boolean);
  const paquets: string[][] = [];
  for (let k = 0; k < ids.length; k += TAILLE_PAQUET_IDS) paquets.push(ids.slice(k, k + TAILLE_PAQUET_IDS));
  const [payantes, ...avecUtilisateurs] = await Promise.all([
    // forfait NOT IN (Gratuit) écarte aussi les forfaits vides (NULL) : mêmes communes qu'avant côté page.
    supabaseSelectTout(env, 'communes', { select, forfait: 'not.in.(Gratuit)', niveau_national: 'not.is.true' }),
    ...paquets.map((paquet) => supabaseSelect(env, 'communes', { select, id: `in.(${paquet.join(',')})`, niveau_national: 'not.is.true' })),
  ]);
  const parId = new Map<string, any>();
  for (const commune of [...payantes, ...avecUtilisateurs.flat()]) parId.set(commune.id, commune);

  const avis = await supabaseSelectTout(env, 'avis_application', { select: 'commune_id,note' }).catch(() => []);
  const cumulAvis = new Map<string, { total: number; n: number }>();
  for (const a of avis) {
    const e = cumulAvis.get(a.commune_id) ?? { total: 0, n: 0 };
    e.total += a.note; e.n += 1;
    cumulAvis.set(a.commune_id, e);
  }

  return [...parId.values()]
    .sort((a, b) => String(a.nom).localeCompare(String(b.nom), 'fr'))
    .map((commune: any) => {
      const av = cumulAvis.get(commune.id);
      const { acces_libre, ...reste } = commune;
      return {
        ...reste,
        technique: !!acces_libre || SLUGS_COMMUNES_TEST.includes(commune.slug),
        nb_citoyens: nbCitoyens.get(commune.id) ?? 0,
        nb_admin: nbAdmin.get(commune.id) ?? 0,
        nb_elu: nbElu.get(commune.id) ?? 0,
        note_moyenne: av ? Math.round((av.total / av.n) * 10) / 10 : null,
        nb_avis: av ? av.n : 0,
        somme_notes: av ? av.total : 0,
      };
    });
}

// Chiffres d'en-tête de « Communes clientes », calculés sur les communes suivies hors démo/test.
export function apercuCommunes(liste: any[]) {
  const reelles = liste.filter((c) => !c.technique);
  const nbAvis = reelles.reduce((s, c) => s + c.nb_avis, 0);
  const sommeNotes = reelles.reduce((s, c) => s + c.somme_notes, 0);
  return {
    nb_communes: reelles.length,
    nb_citoyens: reelles.reduce((s, c) => s + c.nb_citoyens, 0),
    note_moyenne: nbAvis ? Math.round((sommeNotes / nbAvis) * 10) / 10 : null,
    nb_avis: nbAvis,
  };
}

// GET /communes — communes suivies (voir chargerCommunesSuivies) + chiffres d'aperçu, en un seul
// chargement (l'ancien GET /apercu, qui comptait TOUTES les communes de France, est retiré).
app.get('/communes', async (c) => {
  const communes = await chargerCommunesSuivies(c.env);
  return c.json({ communes, apercu: apercuCommunes(communes) });
});

// GET /communes-export.csv — export brut, pour sauvegarde/analyse externe (aucun export natif
// n'existait jusqu'ici en dehors d'une requête directe sur Supabase).
app.get('/communes-export.csv', async (c) => {
  // Mêmes communes que l'écran « Communes clientes » (communes suivies, état des lieux du 2026-12-02),
  // pas les ~35 000 espaces ouverts et vides ; démo et communes de test signalées dans une colonne.
  const communes = (await chargerCommunesSuivies(c.env)).map((x: any) => ({ ...x, technique: x.technique ? 'oui' : '' }));
  const csv = versCsv(communes, [
    { cle: 'nom', titre: 'Commune' }, { cle: 'slug', titre: 'Slug' },
    { cle: 'statut_client', titre: 'Statut' }, { cle: 'population', titre: 'Population' },
    { cle: 'forfait', titre: 'Forfait' }, { cle: 'prix_annuel_ttc', titre: 'Prix annuel TTC' },
    { cle: 'duree_engagement_mois', titre: 'Engagement (mois)' },
    { cle: 'prochaine_echeance', titre: 'Prochaine échéance' },
    { cle: 'contact_email', titre: 'Contact' }, { cle: 'created_at', titre: 'Cliente depuis' },
    { cle: 'nb_citoyens', titre: 'Citoyens inscrits' }, { cle: 'technique', titre: 'Démo / test' },
  ]);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="communes-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});

// GET /communes/:id — fiche détaillée d'une commune cliente.
app.get('/communes/:id', async (c) => {
  const id = c.req.param('id');

  const [commune] = await supabaseSelect(c.env, 'communes', {
    select: 'id,slug,nom,population,logo_url,contact_email,telephone_mairie,email_mairie,horaires_ouverture,permanences,couleur_theme,couleur_accent,lat,lng,departement,forfait,quota_go,statut_client,prix_annuel_ttc,duree_engagement_mois,prochaine_echeance,formule,etoiles,espace_officiel,created_at,'
      + 'referent_nom,referent_fonction,referent_email,referent_telephone',
    id: `eq.${id}`,
  });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  const [membres, avis, stockage, acceptationsCgu, demandesAccordMaire] = await Promise.all([
    // compte_supprime_le: is.null — un compte anonymisé (RGPD) garde son ancien rôle en base
    // mais ne doit plus compter nulle part : sinon "Répartition des rôles" et le total Équipe
    // restent gonflés d'un fantôme après suppression, en désaccord avec "Gérer les utilisateurs"
    // qui l'exclut déjà (constaté le 2026-08-19 sur Eaucourt : élu=5 affiché ici pour 4 réels).
    // compte_provisionne: neq.true — voir migration 073, même raison que sur GET /communes.
    supabaseSelect(c.env, 'users', { select: 'role', commune_id: `eq.${id}`, compte_supprime_le: 'is.null', compte_provisionne: 'neq.true' }),
    supabaseSelect(c.env, 'avis_application', {
      select: 'note,commentaire,created_at', commune_id: `eq.${id}`, order: 'created_at.desc',
    }),
    calculerStockageR2(c.env, id),
    // Dernière acceptation des CGU / accord de sous-traitance (migration 108) : état affiché dans
    // l'onglet Dossier, le détail complet est dans l'attestation (preuves-cgu.ts).
    supabaseSelect(c.env, 'acceptations_cgu', {
      select: 'version,nom_affiche,role,created_at', commune_id: `eq.${id}`, order: 'created_at.desc',
    }).catch(() => []),
    // Dernier lien d'accord envoyé au maire (migration 109), pour ne pas le renvoyer en double.
    supabaseSelect(c.env, 'demandes_accord_maire', {
      select: 'envoye_a,created_at,utilise_le', commune_id: `eq.${id}`, order: 'created_at.desc', limit: '1',
    }).catch(() => []),
  ]);

  const parRole: Record<string, number> = {};
  for (const m of membres) parRole[m.role] = (parRole[m.role] ?? 0) + 1;

  const note_moyenne = avis.length
    ? Math.round((avis.reduce((s: number, a: any) => s + a.note, 0) / avis.length) * 10) / 10
    : null;

  return c.json({
    commune,
    // total = citoyen + admin + elu, pas membres.length : un maire (une vraie personne, après
    // conversion) n'est volontairement pas compté dans "Citoyens inscrits", juste affiché dans
    // par_role — le compte générique auto-provisionné à l'activation (voir compte_provisionne,
    // migration 073) est lui exclu bien plus tôt, au niveau de la requête ci-dessus. admin/elu
    // comptent comme citoyens (une vraie personne, souvent un citoyen promu) depuis le
    // 2026-08-19. par_role garde le détail complet (maire/elu/admin inclus) pour qui veut la vue
    // d'ensemble par rôle.
    citoyens: { total: (parRole.citoyen ?? 0) + (parRole.admin ?? 0) + (parRole.elu ?? 0), par_role: parRole },
    avis: { note_moyenne, nb: avis.length, liste: avis },
    stockage,
    // par_elu : la version en vigueur a-t-elle été acceptée par le maire ou un élu ? Sinon (agent ou
    // compte générique seulement), le pouvoir d'engager la commune est discutable : à faire confirmer.
    acceptation_cgu: {
      derniere: acceptationsCgu[0] ?? null,
      version_en_vigueur: VERSION_CGU,
      par_elu: acceptationsCgu.some((a: any) => a.version === VERSION_CGU && ['maire', 'elu'].includes(a.role)),
      // par_maire (2026-11-25) : seul le maire représente la commune. Un élu peut avoir accepté
      // (ex. Léandre, élu d'Eaucourt, éditeur du service : conflit d'intérêts) — le lien d'accord du
      // maire reste alors proposé tant que le maire lui-même n'a pas accepté.
      par_maire: acceptationsCgu.some((a: any) => a.version === VERSION_CGU && a.role === 'maire'),
      derniere_demande_maire: demandesAccordMaire[0] ?? null,
    },
    // Adresses de la mairie désinscrites des emails de suivi (lib/desinscription.ts) : affiché sur
    // la fiche pour que personne ne les relance à la main.
    emails_suivi_refuses: await adressesDesinscritesCommune(c.env, commune),
  });
});

async function adressesDesinscritesCommune(env: any, commune: any): Promise<string[]> {
  const adresses = [...new Set([commune.contact_email, commune.email_mairie].filter(Boolean).map((e: string) => e.trim().toLowerCase()))];
  if (!adresses.length) return [];
  const lignes = await supabaseSelect(env, 'desinscriptions_email', {
    select: 'email', email: `in.(${adresses.map((e) => `"${e}"`).join(',')})`,
  }).catch(() => []);
  return lignes.map((l: any) => l.email);
}

// PATCH /communes/:id/forfait — définit le forfait (nom libre) et le quota de stockage (Go).
// Chaîne/valeur vide → efface le champ (null).
// Valeurs lues partout (chiffre d'affaires, anomalies, « Communes », santé) : 'Gratuit', 'Fondateur',
// tout le reste compte comme payant. Un champ libre laissait passer « fondateur » ou « gratuit » en
// minuscules, comptés comme payants (2026-12-03) : seules ces valeurs, ou celle déjà enregistrée.
export const FORFAITS = ['Gratuit', 'Version complète', 'Fondateur'] as const;
const forfaitSchema = z.object({
  forfait: z.string().max(60).optional().nullable(),
  quota_go: z.number().min(0).max(10000).optional().nullable(),
});

app.patch('/communes/:id/forfait', async (c) => {
  const id = c.req.param('id');
  const body = forfaitSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const patch: Record<string, unknown> = {};
  if (body.data.forfait !== undefined) {
    const forfait = body.data.forfait?.trim() || null;
    if (forfait && !(FORFAITS as readonly string[]).includes(forfait)) {
      const [actuelle] = await supabaseSelect(c.env, 'communes', { select: 'forfait', id: `eq.${id}` });
      if (actuelle?.forfait !== forfait) return c.json({ erreur: `Forfait inconnu : choisir ${FORFAITS.join(', ')}.` }, 400);
    }
    patch.forfait = forfait;
  }
  if (body.data.quota_go !== undefined) patch.quota_go = body.data.quota_go ?? null;
  if (Object.keys(patch).length === 0) return c.json({ erreur: 'Aucun champ à mettre à jour' }, 400);

  await supabaseUpdate(c.env, 'communes', patch, { id: `eq.${id}` });
  return c.json({ ok: true, ...patch });
});

// POST /communes/:id/coordonnees — (re)renseigne lat/lng d'une commune depuis geo.api.gouv.fr.
// La table communes ne stocke pas le code INSEE : on le retrouve via le prospect lié (fiable),
// avec repli sur une recherche par nom. Utile pour les communes créées avant l'auto-remplissage
// des coordonnées à l'onboarding (sinon la météo retombe sur une position par défaut erronée).
app.post('/communes/:id/coordonnees', async (c) => {
  const id = c.req.param('id');
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'id,nom', id: `eq.${id}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  let centre: any = null;
  let departement: string | null = null;
  const [prospect] = await supabaseSelect(c.env, 'prospects', { select: 'code_insee', commune_id: `eq.${id}` });
  if (prospect?.code_insee) {
    const res = await fetch(`https://geo.api.gouv.fr/communes/${prospect.code_insee}?fields=centre,departement&format=json`);
    if (res.ok) {
      const data: any = await res.json();
      centre = data?.centre;
      departement = data?.departement?.code ?? null;
    }
  }
  if (!centre) {
    // Repli : recherche par nom, on prend la commune la plus peuplée qui correspond.
    const res = await fetch(`https://geo.api.gouv.fr/communes?nom=${encodeURIComponent(commune.nom)}&fields=centre,departement&boost=population&limit=1`);
    if (res.ok) {
      const data: any = (await res.json())?.[0];
      centre = data?.centre;
      departement = data?.departement?.code ?? null;
    }
  }

  const coords = centre?.coordinates; // [lng, lat]
  if (!Array.isArray(coords) || coords.length !== 2) {
    return c.json({ erreur: 'Coordonnées introuvables pour cette commune.' }, 404);
  }
  const [lng, lat] = coords;
  // departement : utile pour cibler le bon bulletin de vigilance météo (lib/vigilance-meteofrance.ts).
  await supabaseUpdate(c.env, 'communes', { lat, lng, ...(departement ? { departement } : {}) }, { id: `eq.${id}` });
  return c.json({ ok: true, lat, lng, departement });
});

// POST /communes/:id/renvoyer-acces — régénère un mot de passe temporaire pour le compte
// principal de la commune (le plus ancien créé — secrétariat/admin avant conversion, maire après,
// voir activerCommuneGratuite) et lui renvoie l'email de bienvenue avec ses identifiants. Utile
// si l'accès initial a été perdu (le mot de passe d'origine n'est jamais stocké en clair, on en
// régénère un).
app.post('/communes/:id/renvoyer-acces', async (c) => {
  const id = c.req.param('id');
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'id,nom,slug', id: `eq.${id}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  const [compte] = await supabaseSelect(c.env, 'users', {
    select: 'id,email', commune_id: `eq.${id}`, role: 'in.(admin,elu,maire,superadmin)', order: 'created_at.asc', limit: '1',
  });
  if (!compte) return c.json({ erreur: 'Aucun compte sur cette commune.' }, 404);

  const motDePasse = genererMotDePasseTemporaire();
  await supabaseUpdate(c.env, 'users', { password_hash: await hasherMotDePasse(motDePasse) }, { id: `eq.${compte.id}` });

  await envoyerEmailBienvenue(c.env, {
    nomCommune: commune.nom, slug: commune.slug, maireEmail: compte.email, motDePasse,
    frontendUrl: c.env.FRONTEND_URL, communeId: id, userId: compte.id,
  });
  // Renvoyé aussi au staff (pas seulement par email) : utile pour se connecter soi-même
  // configurer la commune sans attendre un retour de la mairie. Affiché une seule fois côté
  // backoffice, jamais stocké en clair ailleurs que dans cette réponse.
  return c.json({ ok: true, email: compte.email, mot_de_passe: motDePasse });
});

async function hasherTokenSession(token: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// POST /communes/:id/se-connecter-en-tant-que — ouvre une session côté app citoyenne pour le
// compte principal de la commune (mêmes cookies agora_access/agora_refresh que worker/src/auth.ts,
// coexistent avec les cookies backoffice agora_bo/agora_bo_refresh, noms distincts). Contrairement
// à /renvoyer-acces, ne touche JAMAIS au mot de passe de ce compte : réutilisable à volonté sans
// risquer d'invalider ses vrais accès s'il s'est déjà connecté depuis. Journalisé.
app.post('/communes/:id/se-connecter-en-tant-que', async (c) => {
  const id = c.req.param('id');
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'id,nom,slug', id: `eq.${id}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  const [compte] = await supabaseSelect(c.env, 'users', {
    select: 'id,email,role', commune_id: `eq.${id}`, role: 'in.(admin,elu,maire,superadmin)', order: 'created_at.asc', limit: '1',
  });
  if (!compte) return c.json({ erreur: 'Aucun compte sur cette commune.' }, 404);

  const accessToken = await sign(
    { user_id: compte.id, commune_id: id, role: compte.role, exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );
  const refreshToken = crypto.randomUUID() + crypto.randomUUID();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id: id, user_id: compte.id,
    token_hash: await hasherTokenSession(refreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });

  setCookie(c, 'agora_access', accessToken, { ...OPTIONS_COOKIE, maxAge: 900 });
  setCookie(c, 'agora_refresh', refreshToken, { ...OPTIONS_COOKIE, maxAge: 30 * 24 * 3600 });

  await journaliser(c.env, c.get('staff_id'), 'connexion_en_tant_que_maire', `${commune.nom} (${id}) — compte ${compte.email}`);
  return c.json({ ok: true, slug: commune.slug, email: compte.email });
});

// POST /communes/:id/lien-connexion — génère à la demande un lien de connexion directe pour le
// compte principal de la commune (valable 30 jours, réutilisable pendant cette durée), à coller
// dans un email. Utile en dépannage ciblé — le même mécanisme est aussi intégré automatiquement
// aux emails de bienvenue/présentation (voir email-commune.ts). Contrairement à /renvoyer-acces,
// ne touche jamais au mot de passe existant.
app.post('/communes/:id/lien-connexion', async (c) => {
  const id = c.req.param('id');
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'id,nom,slug', id: `eq.${id}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  const [compte] = await supabaseSelect(c.env, 'users', {
    select: 'id,email', commune_id: `eq.${id}`, role: 'in.(admin,elu,maire,superadmin)', order: 'created_at.asc', limit: '1',
  });
  if (!compte) return c.json({ erreur: 'Aucun compte sur cette commune.' }, 404);

  const lien = await genererLienConnexionDirecte(c.env, c.env.FRONTEND_URL, commune.slug, id, compte.id);
  return c.json({ ok: true, lien, email: compte.email });
});

// POST /email-test — diagnostic d'envoi. Appelle Resend EN DIRECT (pas via envoyerEmail, qui
// échoue silencieusement) pour remonter la vraie cause d'un échec : clé absente, domaine non
// vérifié, etc. Envoie à l'adresse fournie, ou par défaut à l'email du staff connecté.
app.post('/email-test', async (c) => {
  const staff_id = c.get('staff_id');
  const body: any = await c.req.json().catch(() => ({}));
  let destinataire = (body?.destinataire || '').trim();
  if (!destinataire) {
    const [staff] = await supabaseSelect(c.env, 'staff_backoffice', { select: 'email', id: `eq.${staff_id}` });
    destinataire = staff?.email || '';
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destinataire)) return c.json({ erreur: 'Adresse email invalide.' }, 400);

  if (!c.env.RESEND_API_KEY) {
    return c.json({ erreur: 'RESEND_API_KEY absente : la clé n\'est pas configurée côté Worker (Cloudflare).' }, 400);
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: c.env.EMAIL_FROM || 'Plateforme-Agora <onboarding@resend.dev>',
      to: destinataire,
      subject: 'Test d\'envoi — Backoffice Plateforme-Agora',
      html: '<p>Cet email confirme que l\'envoi d\'emails via Resend fonctionne. 🎉</p><p>— Backoffice Plateforme-Agora</p>',
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  // Relevé du quota Resend (lib/email.ts, migration 113), y compris si le quota bloque ce test.
  await noterQuotaResend(c.env, res, { forcer: true, refus: res.status === 429 && /quota_exceeded/.test(String(data?.name)) ? data.name : null });
  if (!res.ok) {
    return c.json({ erreur: `Resend a refusé l'envoi (${res.status}) : ${data?.message || data?.name || 'erreur inconnue'}` }, 502);
  }
  return c.json({ ok: true, destinataire, from: c.env.EMAIL_FROM || 'onboarding@resend.dev' });
});

// POST /email-test-presentation — envoie un email de test avec le VRAI modèle de présentation,
// pour vérifier le rendu ET le suivi (ouverture/clic, voir migrations 040/041) sans créer de
// commune ni toucher un prospect réel. Marqué est_test=true : exclu de l'entonnoir par variante
// (GET /prospection/stats-variantes). variante_id (optionnel) : teste CETTE variante précise
// (celle ouverte dans l'éditeur), pas forcément l'active — sinon retombe sur l'active.
app.post('/email-test-presentation', async (c) => {
  const staff_id = c.get('staff_id');
  const body: any = await c.req.json().catch(() => ({}));
  let destinataire = (body?.destinataire || '').trim();
  const varianteId = typeof body?.variante_id === 'string' && body.variante_id ? body.variante_id : undefined;
  if (!destinataire) {
    const [staff] = await supabaseSelect(c.env, 'staff_backoffice', { select: 'email', id: `eq.${staff_id}` });
    destinataire = staff?.email || '';
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destinataire)) return c.json({ erreur: 'Adresse email invalide.' }, 400);

  const ctx = contextePresentation(c.env.FRONTEND_URL, 'Votre Commune (aperçu de test)', 'decouverte-gratuite');
  const { variante, resendEmailId } = await envoyerPresentation(c.env, destinataire, ctx, {
    maireEmail: destinataire, motDePasse: '(exemple — ceci est un test, pas un vrai compte)',
  }, varianteId);

  if (resendEmailId) {
    await supabaseInsert(c.env, 'envois_prospection', {
      prospect_id: null, resend_email_id: resendEmailId, email: destinataire, variante, est_test: true,
    });
  }
  return c.json({ ok: true, destinataire, variante });
});

// POST /email-test-generique/:cle — même principe que /email-test-presentation, mais pour les
// modèles génériques (bienvenue_inscription, relance_inactivite). Pas de suivi ouverture/clic
// ici : ces emails transactionnels ne passent pas par envois_prospection (table dédiée à la
// campagne de prospection), donc pas d'entonnoir à alimenter — un simple test de rendu/envoi.
app.post('/email-test-generique/:cle', async (c) => {
  const cle = c.req.param('cle');
  if (!(CLES_MODELES_GENERIQUES as readonly string[]).includes(cle)) return c.json({ erreur: 'Type de modèle inconnu' }, 400);
  const staff_id = c.get('staff_id');
  const body: any = await c.req.json().catch(() => ({}));
  let destinataire = (body?.destinataire || '').trim();
  const varianteId = typeof body?.variante_id === 'string' && body.variante_id ? body.variante_id : undefined;
  if (!destinataire) {
    const [staff] = await supabaseSelect(c.env, 'staff_backoffice', { select: 'email', id: `eq.${staff_id}` });
    destinataire = staff?.email || '';
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(destinataire)) return c.json({ erreur: 'Adresse email invalide.' }, 400);

  const ctx = contextePresentation(c.env.FRONTEND_URL, 'Commune Test', 'decouverte-gratuite');
  let variante: string | null;
  if (cle === 'bienvenue_inscription') {
    ({ variante } = await envoyerBienvenueInscription(c.env, destinataire, ctx, varianteId));
  } else if (cle === 'relance_inactivite') {
    ({ variante } = await envoyerRelanceInactivite(c.env, destinataire, ctx, varianteId));
  } else {
    ({ variante } = await envoyerModeleGenerique(c.env, cle, DEFAUTS_MODELES_GENERIQUES[cle], destinataire, ctx, varianteId));
  }
  return c.json({ ok: true, destinataire, variante });
});

// (POST /onboarding-drip/executer et GET /onboarding-drip/a-traiter retirés le 2026-12-02 : la séquence
// d'onboarding est coupée depuis le 2026-11-05 — plus aucun bouton ne doit pouvoir la relancer. Les
// fonctions restent dans onboarding-drip.ts, testées, pour une éventuelle réactivation.)

// GET /onboarding-drip/communes/:id — état d'une commune face à la séquence (lecture seule) :
// historique affiché sur la fiche, onglet Échanges.
app.get('/onboarding-drip/communes/:id', async (c) => {
  const id = c.req.param('id');
  const [commune] = await supabaseSelect(c.env, 'communes', {
    select: 'id,nom,forfait,statut_client,created_at', id: `eq.${id}`,
  });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);
  const [evenements, emailsEnvoyes] = await Promise.all([
    supabaseSelect(c.env, 'activation_events', { select: 'event_type,created_at', commune_id: `eq.${id}`, order: 'created_at.asc' }),
    supabaseSelect(c.env, 'sequence_emails_sent', { select: 'email_type,sent_at', commune_id: `eq.${id}` }),
  ]);
  const joursDepuisCreation = Math.floor((Date.now() - new Date(commune.created_at).getTime()) / 86400000);
  return c.json({ commune, jours_depuis_creation: joursDepuisCreation, evenements, emails_envoyes: emailsEnvoyes });
});

// PATCH /communes/:id/statut — statut du cycle de vie client (active | suspendue | resiliee).
// PATCH /communes/:id/etoiles — favori d'une commune SANS fiche prospect (migration 099 ; une
// commune qui a une fiche prospect garde ses étoiles côté prospect). Champ interne au backoffice,
// jamais lu par l'application des habitants : ouvert à tout le staff, comme les étoiles prospect.
// PATCH /communes/:id/espace-officiel — espace adopté par la mairie (officiel) ou ouvert par les
// habitants (citoyen), migration 100. Change le responsable du traitement affiché et le bandeau de
// l'app : réservé aux administrateurs du staff, et tracé dans le journal.
app.patch('/communes/:id/espace-officiel', exigerAdmin, async (c) => {
  const body = z.object({ espace_officiel: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ erreur: 'Valeur invalide.' }, 400);
  const maj = await supabaseUpdate(c.env, 'communes', { espace_officiel: body.data.espace_officiel }, { id: `eq.${c.req.param('id')}` });
  if (!maj.length) return c.json({ erreur: 'Commune introuvable' }, 404);
  await journaliser(c.env, c.get('staff_id'), 'espace_officiel', `${maj[0].nom} : ${body.data.espace_officiel ? 'officiel' : 'citoyen'}`);
  return c.json({ ok: true });
});

app.patch('/communes/:id/etoiles', async (c) => {
  const body = z.object({ etoiles: z.number().int().min(0).max(5) }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ erreur: 'Nombre d’étoiles invalide (0 à 5).' }, 400);
  const maj = await supabaseUpdate(c.env, 'communes', { etoiles: body.data.etoiles }, { id: `eq.${c.req.param('id')}` });
  if (!maj.length) return c.json({ erreur: 'Commune introuvable' }, 404);
  return c.json({ ok: true });
});

app.patch('/communes/:id/statut', async (c) => {
  const id = c.req.param('id');
  const body = z.object({ statut_client: z.enum(STATUTS_CLIENT) }).safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: 'Statut invalide' }, 400);

  // Churn (migration 048) : une résiliation ne compte que si la commune payait réellement —
  // résilier une commune déjà gratuite (ex. la démo decouverte-gratuite) n'est pas une perte de
  // revenu, donc pas un churn.
  if (body.data.statut_client === 'resiliee') {
    const [avant] = await supabaseSelect(c.env, 'communes', {
      select: 'forfait,prix_annuel_ttc,duree_engagement_mois', id: `eq.${id}`,
    });
    if (avant && avant.forfait && avant.forfait !== 'Gratuit' && avant.prix_annuel_ttc) {
      await supabaseInsert(c.env, 'churn_events', {
        commune_id: id, type: 'resiliation', ancien_forfait: avant.forfait,
        prix_annuel_perdu: avant.prix_annuel_ttc, duree_engagement_mois: avant.duree_engagement_mois,
      });
    }
  }

  await supabaseUpdate(c.env, 'communes', { statut_client: body.data.statut_client }, { id: `eq.${id}` });
  await journaliser(c.env, c.get('staff_id'), 'statut_commune_modifie', `Commune ${id} → ${body.data.statut_client}`);
  return c.json({ ok: true, statut_client: body.data.statut_client });
});

// (POST /communes/:id/envoyer-presentation retiré le 2026-12-03 : il envoyait l'email commercial de
// présentation par Resend, depuis le domaine. Depuis le 2026-11-25, les emails aux mairies se
// préparent en brouillon Outlook (fiche → Échanges → « 📝 Préparer dans Outlook ») — mémoire
// « Brouillon Outlook », domaine sorti de la liste Spamhaus le 2026-11-05.)

// GET /modele-email — variante ACTIVE de l'email de présentation (enregistrée, ou défaut de
// secours). Conservé pour l'aperçu / l'envoi de test, qui n'ont besoin que du modèle courant.
app.get('/modele-email', async (c) => {
  const modele = await chargerModelePresentation(c.env);
  return c.json({ modele });
});

// — Variantes de l'email de présentation (A/B testing, voir migration 037) — une seule
//   actif=true à la fois par cle='presentation' ; c'est elle qui part dans tous les envois.

// GET /modeles-presentation — liste toutes les variantes (sans le corps HTML, pour un
// sélecteur léger côté backoffice). Si aucune n'a jamais été enregistrée, on amorce avec le
// défaut de secours (celui réellement utilisé pour l'envoi tant qu'aucune ligne n'existe, voir
// chargerModelePresentation) : sans ça, l'éditeur apparaît vide alors que ce texte part déjà
// dans les emails.
app.get('/modeles-presentation', async (c) => {
  let variantes = await supabaseSelect(c.env, 'modeles_email', {
    select: 'id,nom,actif,objet,preview_text,angle_teste,updated_at', cle: 'eq.presentation', order: 'created_at.asc',
  });
  if (!variantes.length) {
    const [creee] = await supabaseInsert(c.env, 'modeles_email', {
      cle: 'presentation', nom: 'Variante A', actif: true,
      objet: MODELE_PRESENTATION_DEFAUT.objet, corps_html: MODELE_PRESENTATION_DEFAUT.corps_html,
    });
    if (creee) variantes = [creee];
  }
  return c.json({ variantes });
});

// GET /modeles-presentation/:id — contenu complet d'une variante, pour la charger dans l'éditeur.
app.get('/modeles-presentation/:id', async (c) => {
  const [variante] = await supabaseSelect(c.env, 'modeles_email', {
    select: 'id,nom,actif,objet,corps_html,preview_text,angle_teste,signature_image_url,logo_image_url',
    cle: 'eq.presentation', id: `eq.${c.req.param('id')}`,
  });
  if (!variante) return c.json({ erreur: 'Variante introuvable' }, 404);
  return c.json({ variante });
});

const varianteSchema = z.object({
  nom: z.string().min(1).max(80),
  objet: z.string().min(1).max(200),
  corps_html: z.string().min(1).max(20000),
  preview_text: z.string().max(300).optional().nullable(),
  angle_teste: z.string().max(200).optional().nullable(),
});

// POST /modeles-presentation — crée une nouvelle variante (inactive par défaut : on ne bascule
// jamais l'envoi automatiquement, l'activation est un choix explicite). Reprend la photo/logo
// de la variante active courante, partagés entre toutes les variantes.
app.post('/modeles-presentation', async (c) => {
  const body = varianteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [active] = await supabaseSelect(c.env, 'modeles_email', {
    select: 'signature_image_url,logo_image_url', cle: 'eq.presentation', actif: 'eq.true',
  });
  const [variante] = await supabaseInsert(c.env, 'modeles_email', {
    cle: 'presentation', actif: false, ...body.data,
    signature_image_url: active?.signature_image_url ?? null,
    logo_image_url: active?.logo_image_url ?? null,
  });
  return c.json({ ok: true, variante });
});

// PUT /modeles-presentation/:id — modifie le contenu d'une variante (ne touche pas actif).
app.put('/modeles-presentation/:id', async (c) => {
  const body = varianteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const donnees = { ...body.data, updated_at: new Date().toISOString() };
  const maj = await supabaseUpdate(c.env, 'modeles_email', donnees, {
    id: `eq.${c.req.param('id')}`, cle: 'eq.presentation',
  });
  if (!maj.length) return c.json({ erreur: 'Variante introuvable' }, 404);
  return c.json({ ok: true });
});

// POST /modeles-presentation/:id/activer — bascule la variante active. Désactive d'abord toutes
// les autres (l'index unique idx_modeles_email_cle_actif interdit deux actives à la fois pour
// le même cle), puis active la cible.
app.post('/modeles-presentation/:id/activer', exigerAdmin, async (c) => {
  const id = c.req.param('id');
  const [cible] = await supabaseSelect(c.env, 'modeles_email', {
    select: 'id,nom', cle: 'eq.presentation', id: `eq.${id}`,
  });
  if (!cible) return c.json({ erreur: 'Variante introuvable' }, 404);

  await supabaseUpdate(c.env, 'modeles_email', { actif: false }, { cle: 'eq.presentation', actif: 'eq.true' });
  await supabaseUpdate(c.env, 'modeles_email', { actif: true }, { id: `eq.${id}` });
  return c.json({ ok: true, nom: cible.nom });
});

// DELETE /modeles-presentation/:id — refuse de supprimer la variante active (bascule-en une
// autre d'abord) ou la dernière restante (il en faut toujours au moins une).
app.delete('/modeles-presentation/:id', async (c) => {
  const id = c.req.param('id');
  const toutes = await supabaseSelect(c.env, 'modeles_email', { select: 'id,actif', cle: 'eq.presentation' });
  const cible = toutes.find((v: any) => v.id === id);
  if (!cible) return c.json({ erreur: 'Variante introuvable' }, 404);
  if (cible.actif) return c.json({ erreur: 'Impossible de supprimer la variante active : bascule sur une autre d\'abord.' }, 400);
  if (toutes.length <= 1) return c.json({ erreur: 'Il doit toujours rester au moins une variante.' }, 400);

  await supabaseDelete(c.env, 'modeles_email', { id: `eq.${id}` });
  return c.json({ ok: true });
});

// — Modèles d'email génériques (bienvenue à l'inscription, relance douce en cas d'inactivité —
//   voir onboarding.ts) : même mécanisme A/B que /modeles-presentation ci-dessus (table
//   modeles_email, une variante active par cle), mais routes paramétrées par :cle plutôt que
//   dupliquées, pour ne pas réécrire 5 fois le même CRUD. Volontairement plus simples (pas de
//   logo/photo de signature configurables) : ce sont des messages courts et personnels, pas le
//   pitch commercial. Whitelist stricte : jamais 'presentation'/'fiche', qui restent gérés par
//   leurs routes dédiées ci-dessus. —
const CLES_MODELES_GENERIQUES = [
  'bienvenue_inscription', 'relance_inactivite',
  // Séquence d'onboarding/upsell des communes gratuites (voir backoffice/onboarding-drip.ts) :
  // 4 messages ancrés sur communes.created_at ou sur activation_events, jamais sur les deux à
  // la fois pour email_5 (règle dure : pas d'upsell sur un critère de date seul).
  'onboarding_relance_j3', 'onboarding_checkin_j7', 'onboarding_encouragement_j7', 'onboarding_upsell',
] as const;
const DEFAUTS_MODELES_GENERIQUES: Record<string, { objet: string; corps_html: string }> = {
  bienvenue_inscription: MODELE_BIENVENUE_INSCRIPTION_DEFAUT,
  relance_inactivite: MODELE_RELANCE_INACTIVITE_DEFAUT,
  onboarding_relance_j3: MODELE_ONBOARDING_RELANCE_J3_DEFAUT,
  onboarding_checkin_j7: MODELE_ONBOARDING_CHECKIN_J7_DEFAUT,
  onboarding_encouragement_j7: MODELE_ONBOARDING_ENCOURAGEMENT_J7_DEFAUT,
  onboarding_upsell: MODELE_ONBOARDING_UPSELL_DEFAUT,
};

app.get('/modeles-email/:cle', async (c) => {
  const cle = c.req.param('cle');
  if (!(CLES_MODELES_GENERIQUES as readonly string[]).includes(cle)) return c.json({ erreur: 'Type de modèle inconnu' }, 400);

  let variantes = await supabaseSelect(c.env, 'modeles_email', {
    select: 'id,nom,actif,objet,preview_text,angle_teste,updated_at', cle: `eq.${cle}`, order: 'created_at.asc',
  });
  if (!variantes.length) {
    const defaut = DEFAUTS_MODELES_GENERIQUES[cle];
    const [creee] = await supabaseInsert(c.env, 'modeles_email', {
      cle, nom: 'Variante A', actif: true, objet: defaut.objet, corps_html: defaut.corps_html,
    });
    if (creee) variantes = [creee];
  }
  return c.json({ variantes });
});

app.get('/modeles-email/:cle/:id', async (c) => {
  const cle = c.req.param('cle');
  if (!(CLES_MODELES_GENERIQUES as readonly string[]).includes(cle)) return c.json({ erreur: 'Type de modèle inconnu' }, 400);
  const [variante] = await supabaseSelect(c.env, 'modeles_email', {
    select: 'id,nom,actif,objet,corps_html,preview_text,angle_teste', cle: `eq.${cle}`, id: `eq.${c.req.param('id')}`,
  });
  if (!variante) return c.json({ erreur: 'Variante introuvable' }, 404);
  return c.json({ variante });
});

app.post('/modeles-email/:cle', async (c) => {
  const cle = c.req.param('cle');
  if (!(CLES_MODELES_GENERIQUES as readonly string[]).includes(cle)) return c.json({ erreur: 'Type de modèle inconnu' }, 400);
  const body = varianteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const [variante] = await supabaseInsert(c.env, 'modeles_email', { cle, actif: false, ...body.data });
  return c.json({ ok: true, variante });
});

app.put('/modeles-email/:cle/:id', async (c) => {
  const cle = c.req.param('cle');
  if (!(CLES_MODELES_GENERIQUES as readonly string[]).includes(cle)) return c.json({ erreur: 'Type de modèle inconnu' }, 400);
  const body = varianteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const donnees = { ...body.data, updated_at: new Date().toISOString() };
  const maj = await supabaseUpdate(c.env, 'modeles_email', donnees, { id: `eq.${c.req.param('id')}`, cle: `eq.${cle}` });
  if (!maj.length) return c.json({ erreur: 'Variante introuvable' }, 404);
  return c.json({ ok: true });
});

app.post('/modeles-email/:cle/:id/activer', exigerAdmin, async (c) => {
  const cle = c.req.param('cle');
  if (!(CLES_MODELES_GENERIQUES as readonly string[]).includes(cle)) return c.json({ erreur: 'Type de modèle inconnu' }, 400);
  const id = c.req.param('id');
  const [cible] = await supabaseSelect(c.env, 'modeles_email', { select: 'id,nom', cle: `eq.${cle}`, id: `eq.${id}` });
  if (!cible) return c.json({ erreur: 'Variante introuvable' }, 404);
  await supabaseUpdate(c.env, 'modeles_email', { actif: false }, { cle: `eq.${cle}`, actif: 'eq.true' });
  await supabaseUpdate(c.env, 'modeles_email', { actif: true }, { id: `eq.${id}` });
  return c.json({ ok: true, nom: cible.nom });
});

app.delete('/modeles-email/:cle/:id', async (c) => {
  const cle = c.req.param('cle');
  if (!(CLES_MODELES_GENERIQUES as readonly string[]).includes(cle)) return c.json({ erreur: 'Type de modèle inconnu' }, 400);
  const id = c.req.param('id');
  const toutes = await supabaseSelect(c.env, 'modeles_email', { select: 'id,actif', cle: `eq.${cle}` });
  const cible = toutes.find((v: any) => v.id === id);
  if (!cible) return c.json({ erreur: 'Variante introuvable' }, 404);
  if (cible.actif) return c.json({ erreur: 'Impossible de supprimer la variante active : bascule sur une autre d\'abord.' }, 400);
  if (toutes.length <= 1) return c.json({ erreur: 'Il doit toujours rester au moins une variante.' }, 400);
  await supabaseDelete(c.env, 'modeles_email', { id: `eq.${id}` });
  return c.json({ ok: true });
});

// Upload d'une image du modèle d'email (signature ou logo) dans R2. Partagée entre TOUTES les
// variantes de cle='presentation' (même photo partout, seul le texte se teste en A/B) : le
// update ci-dessous filtre uniquement sur cle, donc touche toutes les lignes d'un coup.
async function uploaderImageModele(c: any, colonne: 'signature_image_url' | 'logo_image_url', prefixe: string) {
  const contentType = c.req.header('Content-Type') || '';
  if (!/^image\/(jpeg|png)$/.test(contentType)) {
    return c.json({ erreur: 'Format non autorisé (JPEG ou PNG uniquement)' }, 400);
  }
  const donnees = await c.req.arrayBuffer();
  if (donnees.byteLength > 2 * 1024 * 1024) return c.json({ erreur: 'Image trop lourde (max 2 Mo)' }, 400);

  // Supprime l'ancienne image si présente (évite l'accumulation dans R2).
  const [modele] = await supabaseSelect(c.env, 'modeles_email', { select: colonne, cle: 'eq.presentation', limit: '1' });
  const ancienneUrl = modele?.[colonne];
  if (ancienneUrl && c.env.R2_PUBLIC_BASE) {
    const ancienneCle = ancienneUrl.replace(`${c.env.R2_PUBLIC_BASE}/`, '');
    if (ancienneCle && ancienneCle !== ancienneUrl) await deleteObject(c.env, ancienneCle);
  }

  const extension = contentType.split('/')[1];
  const cle = `backoffice/${prefixe}-${crypto.randomUUID()}.${extension}`;
  const url = await uploaderFichier(c.env, cle, donnees, contentType);

  // Upsert : crée la première variante avec les valeurs par défaut si aucune n'existe encore.
  const patch = { [colonne]: url, updated_at: new Date().toISOString() };
  if (modele) await supabaseUpdate(c.env, 'modeles_email', patch, { cle: 'eq.presentation' });
  else await supabaseInsert(c.env, 'modeles_email', { cle: 'presentation', nom: 'Variante A', actif: true, ...MODELE_PRESENTATION_DEFAUT, ...patch });

  return c.json({ ok: true, url });
}

// POST /signature — photo de signature ; POST /logo-email — logo d'en-tête. Image brute en corps.
app.post('/signature', (c) => uploaderImageModele(c, 'signature_image_url', 'signature'));
app.post('/logo-email', (c) => uploaderImageModele(c, 'logo_image_url', 'logo'));

// PUT /modele-fiche — contenu HTML de la fiche de présentation (upsert sur cle='fiche').
app.put('/modele-fiche', async (c) => {
  const body = z.object({ contenu_html: z.string().min(1).max(40000) }).safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const donnees = { objet: 'Fiche de présentation', corps_html: body.data.contenu_html, updated_at: new Date().toISOString() };
  const [existant] = await supabaseSelect(c.env, 'modeles_email', { select: 'cle', cle: 'eq.fiche' });
  if (existant) await supabaseUpdate(c.env, 'modeles_email', donnees, { cle: 'eq.fiche' });
  else await supabaseInsert(c.env, 'modeles_email', { cle: 'fiche', nom: 'Défaut', ...donnees });
  return c.json({ ok: true });
});

// GET/PUT /contenu-texte — popup « module verrouillé » + checklist de démarrage (voir
// contenu-texte.ts). Le schéma n'accepte QUE les cles connues (CLES_CONTENU_TEXTE) : ce ne sont
// pas des clés arbitraires, on ne veut pas pouvoir écrire ailleurs dans modeles_email par erreur.
app.get('/contenu-texte', async (c) => {
  return c.json(await chargerContenuTexte(c.env));
});

const contenuTexteSchema = z.object(
  Object.fromEntries(CLES_CONTENU_TEXTE.map((cle) => [cle, z.string().min(1).max(4000).optional()])),
);

app.put('/contenu-texte', async (c) => {
  const body = contenuTexteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  for (const cle of CLES_CONTENU_TEXTE) {
    const valeur = (body.data as Record<string, string | undefined>)[cle];
    if (valeur !== undefined) await enregistrerContenuTexte(c.env, cle, valeur);
  }
  return c.json({ ok: true });
});

// GET /verifier-liens-templates — diagnostic ponctuel (2026-08-27) suite au bug de insererLien()
// (voir frontend/backoffice/js/espaces/modeles-email.js) qui corrompait un lien tapé comme "{{url}}" : le navigateur
// le résolvait comme un chemin relatif à la page backoffice ET pourcent-encodait les accolades,
// donnant un href du type ".../backoffice/%7B%7Burl%7D%7D" — jamais substitué à l'envoi puisque la
// sous-chaîne "{{url}}" n'existe plus telle quelle. Un "%7B" dans un href est TOUJOURS le signe de
// ce bug (jamais légitime dans un lien correctement formé) : passe en revue tous les modeles_email
// existants pour repérer ceux qui restent à corriger à la main dans l'éditeur.
app.get('/verifier-liens-templates', async (c) => {
  const lignes = await supabaseSelectTout(c.env, 'modeles_email', {
    select: 'id,cle,nom,actif,corps_html',
  });
  const suspects = lignes
    .map((l: any) => ({
      id: l.id, cle: l.cle, nom: l.nom, actif: l.actif,
      hrefs_suspects: [...String(l.corps_html || '').matchAll(/href="([^"]*%7B[^"]*)"/gi)].map((m) => m[1]),
    }))
    .filter((l: any) => l.hrefs_suspects.length > 0);
  return c.json({ total_modeles: lignes.length, suspects });
});

// POST /reparer-liens-templates — corrige automatiquement les liens repérés par le diagnostic
// ci-dessus. La corruption est purement mécanique (voir insererLien(), commit du 2026-08-27) donc
// réversible sans ambiguïté : "https://plateforme-agora.fr/backoffice/%7B%7Bxxx%7D%7D" redevient
// "{{xxx}}". Idempotent — un modèle déjà propre n'est pas modifié. POST (pas GET) car ça écrit :
// à déclencher depuis la console du navigateur, connecté au backoffice :
//   fetch('/api/backoffice/administration/reparer-liens-templates', { method: 'POST', credentials: 'include' }).then(r => r.json()).then(console.log)
app.post('/reparer-liens-templates', async (c) => {
  const lignes = await supabaseSelectTout(c.env, 'modeles_email', { select: 'id,cle,nom,corps_html' });
  const repares: { id: string; cle: string; nom: string; corrections: number }[] = [];
  for (const l of lignes) {
    const corps = String(l.corps_html || '');
    const trouves = corps.match(/https:\/\/plateforme-agora\.fr\/backoffice\/%7B%7B[a-zA-Z_]+%7D%7D/g);
    if (!trouves) continue;
    const corrige = corps.replace(/https:\/\/plateforme-agora\.fr\/backoffice\/%7B%7B([a-zA-Z_]+)%7D%7D/g, (_m: string, v: string) => `{{${v}}}`);
    await supabaseUpdate(c.env, 'modeles_email', { corps_html: corrige, updated_at: new Date().toISOString() }, { id: `eq.${l.id}` });
    repares.push({ id: l.id, cle: l.cle, nom: l.nom, corrections: trouves.length });
  }
  return c.json({ repares });
});

// POST /reparer-images-r2 — bascule les URLs déjà enregistrées (logo_image_url,
// signature_image_url, et toute image embarquée dans corps_html) de l'ancienne URL R2 brute vers
// R2_PUBLIC_BASE (voir wrangler.toml, changé le 2026-08-27 suite à l'avertissement Gmail/Resend
// sur un domaine .r2.dev anonyme dans les emails de prospection). Même objet R2 des deux côtés
// (vérifié par curl avant ce commit) : aucun fichier à re-uploader, une simple substitution de
// préfixe suffit. Idempotent — ne modifie que les lignes qui référencent encore l'ancienne URL.
const ANCIENNE_BASE_R2 = 'https://pub-5c0f5a71b091421086656f471ed44251.r2.dev';

app.post('/reparer-images-r2', async (c) => {
  const nouvelleBase = c.env.R2_PUBLIC_BASE;
  const lignes = await supabaseSelectTout(c.env, 'modeles_email', {
    select: 'id,cle,nom,corps_html,logo_image_url,signature_image_url',
  });
  const repares: { id: string; cle: string; nom: string; champs: string[] }[] = [];
  for (const l of lignes as any[]) {
    const patch: Record<string, string> = {};
    const champs: string[] = [];
    for (const champ of ['corps_html', 'logo_image_url', 'signature_image_url']) {
      const valeur = l[champ];
      if (typeof valeur === 'string' && valeur.includes(ANCIENNE_BASE_R2)) {
        patch[champ] = valeur.split(ANCIENNE_BASE_R2).join(nouvelleBase);
        champs.push(champ);
      }
    }
    if (!champs.length) continue;
    await supabaseUpdate(c.env, 'modeles_email', { ...patch, updated_at: new Date().toISOString() }, { id: `eq.${l.id}` });
    repares.push({ id: l.id, cle: l.cle, nom: l.nom, champs });
  }
  return c.json({ repares });
});

// POST /reparer-anciennes-urls-r2 — même bascule que /reparer-images-r2 ci-dessus, mais pour
// toutes les tables de contenu citoyen qui enregistrent une URL d'image/audio R2 en dur (voir
// storage.ts : l'URL est construite une fois à l'upload à partir de R2_PUBLIC_BASE, jamais
// recalculée à la lecture). Celles-ci n'avaient jamais été couvertes par la bascule du
// 2026-08-27 (qui n'avait réparé que modeles_email) : toute photo envoyée entre le 30 juillet
// et le 27 août 2026 y pointe donc encore vers l'ancienne URL .r2.dev. Nécessaire avant de
// supprimer l'ancien bucket R2, sous peine d'images cassées de façon permanente.
// idColonneCommune : nom de la colonne servant de commune_id dans le rapport — 'commune_id'
// partout, SAUF sur la table communes elle-même, qui n'a pas cette colonne (elle EST la
// commune, voir id). Liste complétée le 2026-10-12 après un signalement réel (bannière/photo
// de profil cassées pour un élu) : events/article_images/.../conseil_membres avaient déjà été
// couverts le 10/10, mais users (photo_profil_url, banniere_url — profil.ts), communes
// (logo_url — commune.ts) et badges_citoyens (visuel_url — moderation.ts) avaient été oubliés,
// car ces 3 routes passent par uploaderFichier() sans jamais écrire littéralement
// "R2_PUBLIC_BASE" dans le fichier (ce qui avait servi de repère la première fois).
const TABLES_URLS_R2: { table: string; colonnes: string[]; idColonneCommune?: string }[] = [
  { table: 'events', colonnes: ['photo_url'] },
  { table: 'article_images', colonnes: ['url'] },
  { table: 'annuaire', colonnes: ['logo_url'] },
  { table: 'annuaire_documents', colonnes: ['url'] },
  { table: 'alerte_images', colonnes: ['url'] },
  { table: 'etapes_chasse', colonnes: ['photo_url'] },
  { table: 'photos_enigmes', colonnes: ['url'] },
  { table: 'souvenirs', colonnes: ['audio_url'] },
  { table: 'souvenir_images', colonnes: ['url'] },
  { table: 'photos_du_jour', colonnes: ['url'] },
  { table: 'conseil_membres', colonnes: ['photo_url'] },
  { table: 'users', colonnes: ['photo_profil_url', 'banniere_url'] },
  { table: 'communes', colonnes: ['logo_url'], idColonneCommune: 'id' },
  { table: 'badges_citoyens', colonnes: ['visuel_url'] },
  // Ajouté le 2026-11-14 : comptes rendus du conseil (PDF/image, actus.ts) oubliés jusque-là,
  // signalés en 401 sur l'ancienne URL .r2.dev désactivée.
  { table: 'articles', colonnes: ['fichier_pv_url'] },
];

// Détecte, sans rien modifier, les lignes qui référencent encore l'ancienne URL — sert au
// comptage GET ci-dessous comme à la mise à jour POST plus bas. Renvoie aussi la valeur
// actuelle des champs concernés pour éviter une deuxième lecture lors de la réparation.
async function detecterAnciennesUrls(env: any) {
  const trouvees: { table: string; id: string; commune_id: string | null; valeurs: Record<string, string> }[] = [];
  for (const { table, colonnes, idColonneCommune = 'commune_id' } of TABLES_URLS_R2) {
    const lignes = await supabaseSelectTout(env, table, {
      select: [...new Set(['id', idColonneCommune, ...colonnes])].join(','),
    });
    for (const l of lignes as any[]) {
      const valeurs: Record<string, string> = {};
      for (const champ of colonnes) {
        if (typeof l[champ] === 'string' && l[champ].includes(ANCIENNE_BASE_R2)) valeurs[champ] = l[champ];
      }
      if (Object.keys(valeurs).length) trouvees.push({ table, id: l.id, commune_id: l[idColonneCommune] ?? null, valeurs });
    }
  }
  return trouvees;
}

// GET /compter-anciennes-urls-r2 — comptage en lecture seule, à appeler avant ET après la
// réparation POST ci-dessous (doit tomber à 0 après coup).
app.get('/compter-anciennes-urls-r2', async (c) => {
  const trouvees = await detecterAnciennesUrls(c.env);
  const par_table: Record<string, number> = {};
  for (const t of trouvees) par_table[t.table] = (par_table[t.table] ?? 0) + 1;
  return c.json({ total: trouvees.length, par_table });
});

app.post('/reparer-anciennes-urls-r2', async (c) => {
  const nouvelleBase = c.env.R2_PUBLIC_BASE;
  const aTraiter = await detecterAnciennesUrls(c.env);
  const resultats: { table: string; id: string; commune_id: string | null; champs: string[] }[] = [];

  for (const { table, id, commune_id, valeurs } of aTraiter) {
    const patch: Record<string, string> = {};
    for (const [champ, valeur] of Object.entries(valeurs)) {
      patch[champ] = valeur.split(ANCIENNE_BASE_R2).join(nouvelleBase);
    }
    await supabaseUpdate(c.env, table, patch, { id: `eq.${id}` });
    resultats.push({ table, id, commune_id, champs: Object.keys(valeurs) });
  }
  return c.json({ total_repares: resultats.length, repares: resultats });
});

// GET /emails-rejetes — bounces/plaintes captés via le webhook Resend (les plus récents).
app.get('/emails-rejetes', async (c) => {
  const emails = await supabaseSelect(c.env, 'emails_rejetes', {
    select: 'email,commune_nom,type,raison,created_at', order: 'created_at.desc', limit: '200',
  });
  return c.json({ emails });
});

// GET /communes/:id/frequentation — même logique que /moderation/stats-connexions côté citoyen,
// mais pour une commune donnée (pas de commune_id dans le JWT staff). Actifs jour/7j/30j (via
// users.derniere_connexion_streak), % population, et série des connexions par jour (30 jours).
app.get('/communes/:id/frequentation', async (c) => {
  const id = c.req.param('id');
  const jourISO = (decalage: number) => {
    const d = new Date();
    d.setDate(d.getDate() - decalage);
    return d.toISOString().slice(0, 10);
  };
  const aujourdhui = jourISO(0);
  const il7 = jourISO(6);
  const il30 = jourISO(29);

  // role: in.(citoyen,admin,elu) — même raison que "Citoyens inscrits" plus haut sur la fiche :
  // sans ce filtre, le compte générique provisionné automatiquement (compte_provisionne, voir
  // ci-dessous) compterait comme "inscrit" et peut fausser les taux d'activité d'une commune.
  // admin/elu comptent comme citoyens (2026-08-19). compte_provisionne: neq.true — exclut
  // précisément ce compte générique (migration 073), indépendamment du rôle désormais 'admin'.
  // compte_supprime_le: is.null — un compte anonymisé garde sa derniere_connexion_streak d'avant
  // suppression, il ne doit plus compter comme "actif" (même raison que partout ailleurs).
  const [commune, users, connexions] = await Promise.all([
    supabaseSelect(c.env, 'communes', { select: 'population', id: `eq.${id}` }),
    supabaseSelect(c.env, 'users', { select: 'derniere_connexion_streak', commune_id: `eq.${id}`, role: 'in.(citoyen,admin,elu)', compte_supprime_le: 'is.null', compte_provisionne: 'neq.true' }),
    supabaseSelect(c.env, 'connexions_journalieres', {
      select: 'jour', commune_id: `eq.${id}`, jour: `gte.${il30}`, limit: '5000',
    }),
  ]);

  const actifsDepuis = (seuil: string) =>
    users.filter((u: any) => u.derniere_connexion_streak && u.derniere_connexion_streak >= seuil).length;

  const parJour: Record<string, number> = {};
  for (const row of connexions) parJour[row.jour] = (parJour[row.jour] ?? 0) + 1;
  const serie: { jour: string; count: number }[] = [];
  for (let i = 29; i >= 0; i--) {
    const jour = jourISO(i);
    serie.push({ jour, count: parJour[jour] ?? 0 });
  }

  return c.json({
    population: commune[0]?.population ?? null,
    inscrits: users.length,
    actifs_aujourdhui: users.filter((u: any) => u.derniere_connexion_streak === aujourdhui).length,
    actifs_semaine: actifsDepuis(il7),
    actifs_mois: actifsDepuis(il30),
    serie,
  });
});

// GET /communes/:id/rapport?debut=YYYY-MM-DD&fin=YYYY-MM-DD — rapport d'activité complet pour
// une commune, sur une période donnée (30 derniers jours par défaut). Prototype interne
// backoffice (2026-10-16, suite à discussion avec Léandre sur les statistiques exploitables
// comme argument de vente "Accompagné" — voir aussi lib/bilan-mensuel.ts, bien plus minimal,
// pensé pour un email court). Certains compteurs sont volontairement des totaux actuels plutôt
// que bornés à la période quand aucun horodatage fiable n'existe pour le faire proprement
// (coups_de_main.pourvu, event_attendees.actif, enigme_reussites — cette dernière créée hors
// migration, voir memoire "Tables Énigme photo non migrées", prudence sur ses colonnes) :
// précisé dans le libellé de chaque champ ci-dessous, jamais présenté comme "sur la période"
// si ce n'est pas le cas.
app.get('/communes/:id/rapport', async (c) => {
  const id = c.req.param('id');
  const finParam = c.req.query('fin');
  const debutParam = c.req.query('debut');
  const fin = finParam ? new Date(`${finParam}T23:59:59Z`) : new Date();
  const debut = debutParam ? new Date(`${debutParam}T00:00:00Z`) : new Date(fin.getTime() - 30 * 24 * 3600 * 1000);
  const periode = { and: `(created_at.gte.${debut.toISOString()},created_at.lt.${fin.toISOString()})` };
  // progressions_chasse n'a pas de created_at — sa date est validee_at (voir migration
  // 001_schema_initial.sql). Bug trouvé le 2026-10-16 : la requête groupée entière plantait
  // (500) à cause de cette seule colonne inexistante.
  const periodeValideeAt = { and: `(validee_at.gte.${debut.toISOString()},validee_at.lt.${fin.toISOString()})` };
  const FILTRE_VRAIS_UTILISATEURS = { role: 'in.(citoyen,admin,elu)', compte_supprime_le: 'is.null', compte_provisionne: 'neq.true' };
  // "Actifs" en fenêtre fixe de 30 jours, JAMAIS indexée sur la période choisie pour le reste du
  // rapport (bug de conception trouvé le 2026-10-16 sur Eaucourt : avec une période de 5 mois,
  // "actif" ne voulait quasiment plus rien dire — il suffit de s'être connecté une seule fois en
  // 5 mois. Une fenêtre large élargit le rapport, mais ne doit jamais diluer ce que "actif" veut
  // dire — même logique que /frequentation juste au-dessus.
  const il30Jours = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  const [
    commune, citoyensTotal, usersPourActifs, nouveauxCitoyens, ongletsConfig,
    signalementsCrees, signalementsAvecReponse,
    sondagesCrees, votesTotal,
    murPosts, murCommentaires, murReactions,
    coupsDeMainCrees, coupsDeMainPourvus,
    agendaEvenementsCrees, agendaInscriptionsActuelles,
    progressionsChasse, annuaireFiches,
    photosDuJour, enigmesTrouvees, memoireTemoignages,
    actusPubliees, actusLectures,
  ] = await Promise.all([
    supabaseSelect(c.env, 'communes', { select: 'nom,population', id: `eq.${id}` }),
    supabaseCount(c.env, 'users', { commune_id: `eq.${id}`, ...FILTRE_VRAIS_UTILISATEURS }),
    supabaseSelect(c.env, 'users', { select: 'derniere_connexion_streak', commune_id: `eq.${id}`, ...FILTRE_VRAIS_UTILISATEURS }),
    supabaseCount(c.env, 'users', { commune_id: `eq.${id}`, ...FILTRE_VRAIS_UTILISATEURS, ...periode }),
    supabaseSelect(c.env, 'onglets_config', { select: 'cle,actif', commune_id: `eq.${id}` }),
    supabaseCount(c.env, 'alertes', { commune_id: `eq.${id}`, ...periode }),
    supabaseSelect(c.env, 'alertes', { select: 'created_at,reponse_le', commune_id: `eq.${id}`, reponse_le: 'not.is.null', ...periode }),
    supabaseCount(c.env, 'sondages', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'votes', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'posts', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'comments', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'reactions', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'coups_de_main', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'coups_de_main', { commune_id: `eq.${id}`, pourvu: 'eq.true' }),
    supabaseCount(c.env, 'events', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'event_attendees', { commune_id: `eq.${id}`, actif: 'eq.true' }),
    supabaseSelect(c.env, 'progressions_chasse', { select: 'user_id', commune_id: `eq.${id}`, ...periodeValideeAt }),
    supabaseCount(c.env, 'annuaire', { commune_id: `eq.${id}` }),
    supabaseCount(c.env, 'photos_du_jour', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'enigme_reussites', { commune_id: `eq.${id}` }),
    supabaseCount(c.env, 'souvenirs', { commune_id: `eq.${id}`, ...periode }),
    supabaseCount(c.env, 'articles', { commune_id: `eq.${id}`, section: 'eq.actualites', ...periode }),
    // Lectures enregistrées PENDANT la période (articles_lus_par_utilisateur, 1 ligne par
    // habitant et par article) — pas forcément des articles publiés sur cette même période,
    // mesure l'activité de lecture de la période plutôt que le succès des seuls nouveaux
    // articles (sinon il faudrait d'abord récupérer les ids des articles publiés, 2 requêtes
    // séquentielles pour un gain de précision marginal sur un prototype).
    supabaseCount(c.env, 'articles_lus_par_utilisateur', { commune_id: `eq.${id}`, ...periode }),
  ]);

  // actif=true par défaut si l'onglet n'a jamais de ligne en base pour cette commune (ancien
  // compte créé avant l'introduction d'un module) : un module manquant n'est pas forcément
  // désactivé, voir appliquerOngletsSurCommune plus haut dans ce fichier.
  const estActif = (cle: string) => {
    const ligne = ongletsConfig.find((o: any) => o.cle === cle);
    return ligne ? ligne.actif !== false : true;
  };

  const actifs30j = usersPourActifs.filter((u: any) =>
    u.derniere_connexion_streak && u.derniere_connexion_streak >= il30Jours).length;

  const delaisReponseHeures = signalementsAvecReponse.map((a: any) =>
    (new Date(a.reponse_le).getTime() - new Date(a.created_at).getTime()) / 3600000);
  const delaiMoyenReponseHeures = delaisReponseHeures.length
    ? Math.round(delaisReponseHeures.reduce((s: number, h: number) => s + h, 0) / delaisReponseHeures.length)
    : null;
  const delaisTries = [...delaisReponseHeures].sort((a, b) => a - b);
  const milieu = Math.floor(delaisTries.length / 2);
  const delaiMedianReponseHeures = delaisTries.length
    ? Math.round(delaisTries.length % 2 ? delaisTries[milieu] : (delaisTries[milieu - 1] + delaisTries[milieu]) / 2)
    : null;

  // Arrondi à 1 décimale, null si le dénominateur est nul (jamais de division par zéro ni de
  // "0 en moyenne" trompeur quand il n'y a tout simplement rien à moyenner).
  const ratio = (numerateur: number, denominateur: number) =>
    denominateur > 0 ? Math.round((numerateur / denominateur) * 10) / 10 : null;

  const participantsChasse = new Set(progressionsChasse.map((p: any) => p.user_id)).size;

  return c.json({
    commune: { nom: commune[0]?.nom ?? null, population: commune[0]?.population ?? null },
    periode: { debut: debut.toISOString().slice(0, 10), fin: fin.toISOString().slice(0, 10) },
    couverture: {
      citoyens_total: citoyensTotal,
      nouveaux_citoyens_periode: nouveauxCitoyens,
      actifs_30_jours: actifs30j,
    },
    reactivite_mairie: {
      signalements_crees_periode: signalementsCrees,
      signalements_avec_reponse_periode: signalementsAvecReponse.length,
      delai_moyen_premiere_reponse_heures: delaiMoyenReponseHeures,
      delai_median_premiere_reponse_heures: delaiMedianReponseHeures,
      sondages: {
        actif: estActif('thermometre'), crees_periode: sondagesCrees, votes_periode: votesTotal,
        votes_moyens_par_sondage: ratio(votesTotal, sondagesCrees),
      },
    },
    vie_citoyenne: {
      mur: {
        actif: estActif('mur'), posts_periode: murPosts, commentaires_periode: murCommentaires, reactions_periode: murReactions,
        commentaires_moyens_par_message: ratio(murCommentaires, murPosts),
        reactions_moyennes_par_message: ratio(murReactions, murPosts),
      },
      coups_de_main: {
        actif: estActif('coups_de_main'), crees_periode: coupsDeMainCrees, pourvus_actuellement: coupsDeMainPourvus,
        // Mélange un total actuel (pourvus_actuellement) et un compteur de période (crees_periode) :
        // directionnel seulement, pas rigoureusement comparable d'une période à l'autre — voir
        // discussion du 2026-10-16 avec Léandre, annoté explicitement côté frontend pour ça.
        taux_pourvoi_approximatif: ratio(coupsDeMainPourvus, coupsDeMainCrees),
      },
      agenda: {
        actif: estActif('agenda'), evenements_crees_periode: agendaEvenementsCrees, inscriptions_actuellement: agendaInscriptionsActuelles,
        // Même nuance que taux_pourvoi_approximatif ci-dessus : inscriptions_actuellement est un
        // total actuel, pas borné à la période.
        inscriptions_moyennes_par_evenement_approximatif: ratio(agendaInscriptionsActuelles, agendaEvenementsCrees),
      },
      chasse_tresor: {
        actif: estActif('chasse_tresor'), participants_periode: participantsChasse, etapes_validees_periode: progressionsChasse.length,
        etapes_moyennes_par_participant: ratio(progressionsChasse.length, participantsChasse),
      },
      annuaire: { actif: estActif('annuaire'), fiches_actuellement: annuaireFiches },
      photo_du_jour: { actif: estActif('photo_du_jour'), publications_periode: photosDuJour },
      enigmes: { actif: estActif('enigmes'), trouvees_au_total: enigmesTrouvees },
      memoire: { actif: estActif('memoire'), temoignages_periode: memoireTemoignages },
    },
    travail_mairie: {
      actus_publiees_periode: actusPubliees,
      actus_lectures_periode: actusLectures,
      actus_lectures_moyennes_par_article: ratio(actusLectures, actusPubliees),
    },
  });
});

// GET /communes/:id/historique-prospection — retrace le parcours commercial : le prospect qui a
// donné naissance à cette commune (prospects.commune_id -> communes.id, posé à l'activation ou
// à la conversion manuelle) et sa timeline d'échanges (prospect_interactions), autrement
// invisible une fois la conversion faite. Lecture seule ; l'ajout d'échanges reste sur la fiche
// prospect tant qu'il en existe une.
app.get('/communes/:id/historique-prospection', async (c) => {
  const id = c.req.param('id');
  const [prospect] = await supabaseSelect(c.env, 'prospects', {
    select: 'id,nom,statut', commune_id: `eq.${id}`,
  });
  if (!prospect) return c.json({ prospect: null, interactions: [] });

  const interactions = await supabaseSelect(c.env, 'prospect_interactions', {
    select: 'type,contenu,created_at', prospect_id: `eq.${prospect.id}`, order: 'created_at.desc',
  });
  return c.json({ prospect, interactions });
});

// GET /communes/:id/doublons — comptes partageant le même nom + prénom (normalisés), groupes
// de 2+. Purement INDICATIF (homonymes possibles, pas une preuve de multi-compte) et en lecture
// seule. Exclut les comptes anonymisés (RGPD).
app.get('/communes/:id/doublons', async (c) => {
  const id = c.req.param('id');
  const users = await supabaseSelect(c.env, 'users', {
    select: 'nom,prenom,email,role,created_at,compte_supprime_le', commune_id: `eq.${id}`,
  });

  const normaliser = (s: string) =>
    (s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ');

  const groupes: Record<string, { nom: string; prenom: string; comptes: any[] }> = {};
  for (const u of users) {
    if (u.compte_supprime_le) continue; // comptes anonymisés exclus
    const cle = `${normaliser(u.prenom)}|${normaliser(u.nom)}`;
    if (!cle.replace('|', '').trim()) continue;
    (groupes[cle] ??= { nom: u.nom, prenom: u.prenom, comptes: [] }).comptes.push({
      email: u.email, role: u.role, created_at: u.created_at,
    });
  }

  const doublons = Object.values(groupes)
    .filter((g) => g.comptes.length >= 2)
    .sort((a, b) => b.comptes.length - a.comptes.length);
  return c.json({ doublons });
});

// GET /communes/:id/rgpd — stats de suivi RGPD : combien de citoyens exportent leurs données
// (droit à la portabilité, journalisé depuis GET /auth/mes-donnees) et combien suppriment leur
// compte (déjà journalisé via users.compte_supprime_le, aucune table dédiée nécessaire).
app.get('/communes/:id/rgpd', async (c) => {
  const id = c.req.param('id');
  const [exports, tousUsers] = await Promise.all([
    supabaseSelect(c.env, 'exports_rgpd_donnees', {
      select: 'user_id,created_at', commune_id: `eq.${id}`, order: 'created_at.desc', limit: '500',
    }),
    supabaseSelect(c.env, 'users', {
      select: 'id,nom,prenom,email,compte_supprime_le,created_at', commune_id: `eq.${id}`, limit: '20000',
    }),
  ]);

  const parUser = new Map(tousUsers.map((u: any) => [u.id, u]));
  const suppressions = tousUsers
    .filter((u: any) => u.compte_supprime_le)
    .sort((a: any, b: any) => (a.compte_supprime_le < b.compte_supprime_le ? 1 : -1));

  const detailExports = exports.slice(0, 50).map((e: any) => {
    const u = parUser.get(e.user_id);
    return {
      created_at: e.created_at,
      nom: !u ? 'Compte introuvable' : u.compte_supprime_le ? 'Compte supprimé' : `${u.prenom} ${u.nom}`,
      email: u && !u.compte_supprime_le ? u.email : null,
    };
  });

  return c.json({
    nb_citoyens: tousUsers.length,
    nb_exports: exports.length,
    nb_suppressions: suppressions.length,
    exports: detailExports,
    suppressions: suppressions.slice(0, 50).map((u: any) => ({
      compte_supprime_le: u.compte_supprime_le, inscrit_le: u.created_at,
    })),
  });
});

// GET /communes/:id/utilisateurs — liste paginée (100/page) des citoyens d'une commune.
// Recherche nom/prénom/email, filtre par rôle. Les comptes déjà anonymisés (RGPD) sont exclus.
const TAILLE_PAGE_UTILISATEURS = 100;

// Texte de recherche inséré dans un filtre PostgREST `or=(...)` : on retire les caractères qui
// en changent la structure (virgule, parenthèses, guillemets, antislash, joker *, deux-points)
// — sinon une simple saisie comme "Dupont, Jean" casse la requête, voire ajoute un filtre.
export function nettoyerRecherche(brut: string | undefined): string {
  return (brut ?? '').replace(/[,()"'\\*:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}
const filtreRecherche = (r: string) => `(nom.ilike.*${r}*,prenom.ilike.*${r}*,email.ilike.*${r}*)`;

// Charge un compte d'une commune pour une action du staff, avec les refus communs : introuvable,
// superadmin (jamais modifiable depuis une interface, cf. CLAUDE.md) ou déjà anonymisé.
async function chargerCompteGerable(c: any, communeId: string, userId: string): Promise<{ u?: any; erreur?: Response }> {
  const [u] = await supabaseSelect(c.env, 'users', {
    select: 'id,role,email,prenom,bloque_le,compte_supprime_le', id: `eq.${userId}`, commune_id: `eq.${communeId}`,
  });
  if (!u) return { erreur: c.json({ erreur: 'Compte introuvable' }, 404) };
  if (u.role === 'superadmin') return { erreur: c.json({ erreur: 'Action non autorisée sur un compte superadmin.' }, 403) };
  if (u.compte_supprime_le) return { erreur: c.json({ erreur: 'Ce compte a été anonymisé.' }, 409) };
  return { u };
}

app.get('/communes/:id/utilisateurs', async (c) => {
  const id = c.req.param('id');
  const where: Record<string, string> = { commune_id: `eq.${id}`, compte_supprime_le: 'is.null' };

  const role = c.req.query('role');
  if (role && (ROLES_GERABLES as readonly string[]).includes(role)) where.role = `eq.${role}`;
  const recherche = nettoyerRecherche(c.req.query('recherche'));
  if (recherche) where.or = filtreRecherche(recherche);

  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1);
  const offset = (page - 1) * TAILLE_PAGE_UTILISATEURS;

  const [utilisateurs, total] = await Promise.all([
    supabaseSelect(c.env, 'users', {
      ...where,
      select: 'id,nom,prenom,email,role,xp,niveau,created_at,derniere_connexion_streak,bloque_le,bloque_motif',
      order: 'created_at.desc',
      limit: String(TAILLE_PAGE_UTILISATEURS),
      offset: String(offset),
    }),
    supabaseCount(c.env, 'users', where),
  ]);

  return c.json({ utilisateurs, page, taille: TAILLE_PAGE_UTILISATEURS, total });
});

// POST /communes/:id/utilisateurs — création manuelle d'un compte (mot de passe temporaire
// saisi par le staff, comme à l'onboarding du maire). Rôle limité à ROLES_GERABLES.
const creerUtilisateurSchema = z.object({
  nom: z.string().min(1).max(100),
  prenom: z.string().min(1).max(100),
  email: z.string().email(),
  role: z.enum(ROLES_GERABLES),
  password: z.string().min(6).max(200),
});

app.post('/communes/:id/utilisateurs', async (c) => {
  const id = c.req.param('id');
  const body = creerUtilisateurSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const data = body.data;

  const email = data.email.trim().toLowerCase();
  const [existant] = await supabaseSelect(c.env, 'users', {
    select: 'id', commune_id: `eq.${id}`, email: `ilike.${email}`,
  });
  if (existant) return c.json({ erreur: 'Un compte existe déjà avec cet email dans cette commune.' }, 409);

  const password_hash = await hasherMotDePasse(data.password);
  const [utilisateur] = await supabaseInsert(c.env, 'users', {
    commune_id: id, nom: data.nom, prenom: data.prenom, email, role: data.role,
    password_hash, consentement_rgpd_le: new Date().toISOString(),
  });
  return c.json({ ok: true, utilisateur }, 201);
});

// PATCH /communes/:id/utilisateurs/:userId — modifie identité/rôle. Jamais 'superadmin'
// (le schéma Zod l'exclut structurellement, cf. ROLES_GERABLES).
const modifierUtilisateurSchema = z.object({
  nom: z.string().min(1).max(100).optional(),
  prenom: z.string().min(1).max(100).optional(),
  email: z.string().email().optional(),
  role: z.enum(ROLES_GERABLES).optional(),
});

app.patch('/communes/:id/utilisateurs/:userId', async (c) => {
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const body = modifierUtilisateurSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  if (Object.keys(body.data).length === 0) return c.json({ erreur: 'Aucun champ à mettre à jour' }, 400);
  const { erreur } = await chargerCompteGerable(c, id, userId);
  if (erreur) return erreur;

  if (body.data.email) {
    body.data.email = body.data.email.trim().toLowerCase();
    const [existant] = await supabaseSelect(c.env, 'users', {
      select: 'id', commune_id: `eq.${id}`, email: `ilike.${body.data.email}`,
    });
    if (existant && existant.id !== userId) return c.json({ erreur: 'Cet email est déjà utilisé par un autre compte de cette commune.' }, 409);
  }

  await supabaseUpdate(c.env, 'users', body.data, { id: `eq.${userId}`, commune_id: `eq.${id}` });
  return c.json({ ok: true });
});

// POST /communes/:id/utilisateurs/:userId/reinitialiser-mdp — régénère un mot de passe
// temporaire, renvoyé UNE FOIS en clair pour que le staff le communique (pas d'email auto,
// pour ne pas surprendre un citoyen qui n'a rien demandé).
app.post('/communes/:id/utilisateurs/:userId/reinitialiser-mdp', async (c) => {
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const { u, erreur } = await chargerCompteGerable(c, id, userId);
  if (erreur) return erreur;

  const motDePasse = genererMotDePasseTemporaire();
  await supabaseUpdate(c.env, 'users', { password_hash: await hasherMotDePasse(motDePasse) }, { id: `eq.${userId}` });
  return c.json({ ok: true, email: u.email, mot_de_passe: motDePasse });
});

// POST /communes/:id/utilisateurs/:userId/lier — relie ce compte au compte du même email sur
// une autre commune, comme appartenant à la même personne réelle (ex. une secrétaire
// mutualisée qui administre plusieurs petites communes) : une fois lié, un sélecteur côté app
// citoyenne permet de basculer instantanément entre les deux, sans ressaisir de mot de passe
// (voir worker/src/auth.ts, POST /auth/basculer/:id). L'email n'est jamais redemandé : on
// réutilise celui du compte d'origine (même personne = même adresse, par hypothèse).
//
// Si aucun compte n'existe encore avec cet email sur l'autre commune, il est créé à la volée
// (identité copiée depuis le compte d'origine, mot de passe aléatoire jamais communiqué —
// elle n'en a pas besoin, la bascule ne le demande jamais). Aucune preuve de mot de passe
// requise ici : le staff backoffice peut déjà créer des comptes et réinitialiser n'importe
// quel mot de passe (routes ci-dessus), relier/créer un compte n'ouvre donc aucun pouvoir
// nouveau.
const lierCompteSchema = z.object({
  autre_commune_id: z.string().uuid(),
  // Plus de valeur par défaut (était 'admin') : le rôle d'un compte créé doit toujours être un
  // choix explicite — incident du 2026-10-12, 3 comptes admin créés par erreur pour une habitante.
  autre_role: z.enum(ROLES_GERABLES),
});

app.post('/communes/:id/utilisateurs/:userId/lier', async (c) => {
  const userId = c.req.param('userId');
  const body = lierCompteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const { autre_commune_id: autreCommuneId, autre_role: autreRole } = body.data;

  const [a] = await supabaseSelect(c.env, 'users', { select: 'id,personne_id,email,commune_id,nom,prenom', id: `eq.${userId}` });
  if (!a) return c.json({ erreur: 'Compte introuvable' }, 404);
  const { erreur } = await chargerCompteGerable(c, a.commune_id, a.id);
  if (erreur) return erreur;
  if (a.commune_id === autreCommuneId) return c.json({ erreur: 'Choisis une commune différente de celle-ci' }, 400);
  const autreEmail = a.email;

  let [b] = await supabaseSelect(c.env, 'users', {
    select: 'id,personne_id,email,commune_id', commune_id: `eq.${autreCommuneId}`, email: `ilike.${autreEmail}`,
  });
  let compteCree = false;
  if (!b) {
    const motDePasseAleatoire = crypto.randomUUID() + crypto.randomUUID();
    const [nouveau] = await supabaseInsert(c.env, 'users', {
      commune_id: autreCommuneId, nom: a.nom, prenom: a.prenom, email: autreEmail, role: autreRole,
      password_hash: await hasherMotDePasse(motDePasseAleatoire), consentement_rgpd_le: new Date().toISOString(),
    });
    b = nouveau;
    compteCree = true;
  }

  if (a.personne_id && b.personne_id && a.personne_id !== b.personne_id) {
    return c.json({ erreur: 'Ces deux comptes appartiennent déjà à des groupes différents — déliez-en un d\'abord.' }, 409);
  }

  const personneId = a.personne_id || b.personne_id || crypto.randomUUID();
  if (!a.personne_id) await supabaseUpdate(c.env, 'users', { personne_id: personneId }, { id: `eq.${a.id}` });
  if (!b.personne_id) await supabaseUpdate(c.env, 'users', { personne_id: personneId }, { id: `eq.${b.id}` });

  await journaliser(c.env, c.get('staff_id'), 'comptes_lies', `${a.email} (commune ${a.commune_id}) <-> ${autreEmail} (commune ${autreCommuneId})${compteCree ? ' [compte créé]' : ''}`);
  return c.json({ ok: true, compte_cree: compteCree });
});

// GET /communes/:id/utilisateurs/:userId/lies — comptes déjà liés à celui-ci, avec le nom de
// leur commune, pour l'afficher dans l'écran de gestion avant/après avoir créé un lien.
app.get('/communes/:id/utilisateurs/:userId/lies', async (c) => {
  const userId = c.req.param('userId');
  const [moi] = await supabaseSelect(c.env, 'users', { select: 'personne_id', id: `eq.${userId}` });
  if (!moi?.personne_id) return c.json({ comptes: [] });

  const autres = await supabaseSelect(c.env, 'users', {
    select: 'id,commune_id,email,role', personne_id: `eq.${moi.personne_id}`, id: `neq.${userId}`, compte_supprime_le: 'is.null',
  });
  if (!autres.length) return c.json({ comptes: [] });

  const communes = await supabaseSelect(c.env, 'communes', {
    select: 'id,nom', id: `in.(${autres.map((u: any) => u.commune_id).join(',')})`,
  });
  const comptes = autres.map((u: any) => ({
    user_id: u.id, commune_id: u.commune_id, email: u.email, role: u.role,
    commune_nom: communes.find((cm: any) => cm.id === u.commune_id)?.nom ?? '?',
  }));
  return c.json({ comptes });
});

// DELETE /communes/:id/utilisateurs/:userId/lier — retire CE compte de son groupe (les
// autres comptes déjà liés entre eux le restent).
app.delete('/communes/:id/utilisateurs/:userId/lier', async (c) => {
  const userId = c.req.param('userId');
  await supabaseUpdate(c.env, 'users', { personne_id: null }, { id: `eq.${userId}` });
  await journaliser(c.env, c.get('staff_id'), 'compte_delie', userId);
  return c.json({ ok: true });
});

// DELETE /communes/:id/utilisateurs/:userId — anonymisation RGPD (même mécanisme que
// DELETE /auth/moi, en libre-service côté citoyen) : jamais de suppression physique de la
// ligne, pour ne pas casser le contenu communautaire déjà publié par la personne.
app.delete('/communes/:id/utilisateurs/:userId', async (c) => {
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const [u] = await supabaseSelect(c.env, 'users', { select: 'id,role', id: `eq.${userId}`, commune_id: `eq.${id}` });
  if (!u) return c.json({ erreur: 'Compte introuvable' }, 404);
  if (u.role === 'superadmin') return c.json({ erreur: 'Action non autorisée sur un compte superadmin.' }, 403);

  await supabaseDelete(c.env, 'push_subscriptions', { user_id: `eq.${userId}` });
  await supabaseDelete(c.env, 'refresh_tokens', { user_id: `eq.${userId}` });
  await detacherFichesAssociations(c.env, id, [userId]);
  await supabaseDelete(c.env, 'annuaire', { user_id: `eq.${userId}`, commune_id: `eq.${id}` });
  await supabaseUpdate(c.env, 'event_attendees', { contact_telephone: null, contact_email: null }, {
    user_id: `eq.${userId}`, commune_id: `eq.${id}`,
  });
  await supabaseUpdate(c.env, 'users', {
    email: `supprime-${userId}@anonyme.local`,
    password_hash: crypto.randomUUID(),
    nom: 'Compte',
    prenom: 'supprimé',
    compte_supprime_le: new Date().toISOString(),
  }, { id: `eq.${userId}`, commune_id: `eq.${id}` });

  await journaliser(c.env, c.get('staff_id'), 'utilisateur_anonymise', `Utilisateur ${userId} (rôle ${u.role}), commune ${id}`);
  return c.json({ ok: true });
});

// — Onglet « Utilisateurs » : vue globale, toutes communes confondues —
// Lecture seule ici : chaque action (modifier, mot de passe, comptes liés, anonymiser, bloquer,
// lien de connexion) passe par les routes /communes/:id/utilisateurs/:userId/*, qui revérifient
// que le compte appartient bien à la commune indiquée (chargerCompteGerable).
const ROLES_FILTRABLES = [...ROLES_GERABLES, 'superadmin'] as const;
const filtresUtilisateursSchema = z.object({
  recherche: z.string().max(200).optional(),
  commune_id: z.string().uuid().optional(),
  role: z.enum(ROLES_FILTRABLES).optional(),
  statut: z.enum(['comptes', 'bloques', 'anonymises']).default('comptes'),
  tri: z.enum(['nom', 'email', 'commune', 'role', 'inscription', 'connexion']).default('inscription'),
  sens: z.enum(['asc', 'desc']).default('desc'),
  techniques: z.enum(['0', '1']).default('0'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});

app.get('/utilisateurs', async (c) => {
  const brut = Object.fromEntries(Object.entries(c.req.query()).filter(([, v]) => v !== ''));
  const parse = filtresUtilisateursSchema.safeParse(brut);
  if (!parse.success) return c.json({ erreur: 'Filtres invalides' }, 400);
  const f = parse.data;

  const where: Record<string, string> = {};
  where.compte_supprime_le = f.statut === 'anonymises' ? 'not.is.null' : 'is.null';
  if (f.statut === 'bloques') where.bloque_le = 'not.is.null';
  // Comptes techniques (compte générique créé à l'activation, visiteurs de la démo) masqués par défaut.
  if (f.techniques === '0') { where.compte_provisionne = 'eq.false'; where.compte_visiteur_demo = 'eq.false'; }
  if (f.role) where.role = `eq.${f.role}`;
  if (f.commune_id) where.commune_id = `eq.${f.commune_id}`;
  const recherche = nettoyerRecherche(f.recherche);
  if (recherche) where.or = filtreRecherche(recherche);

  const offset = (f.page - 1) * TAILLE_PAGE_UTILISATEURS;
  // Tri côté serveur (liste paginée). Commune : tri sur la table liée (embed communes(nom)).
  // created_at en second critère pour un ordre stable d'une page à l'autre.
  const colonnesTri: Record<typeof f.tri, string> = {
    nom: `nom.${f.sens},prenom.${f.sens}`,
    email: `email.${f.sens}`,
    commune: `communes(nom).${f.sens}`,
    role: `role.${f.sens}`,
    inscription: `created_at.${f.sens}`,
    connexion: `derniere_connexion_streak.${f.sens}.nullslast`,
  };
  const order = f.tri === 'inscription' ? colonnesTri.inscription : `${colonnesTri[f.tri]},created_at.desc`;
  const ilYA = (jours: number) => new Date(Date.now() - jours * 24 * 3600 * 1000).toISOString();
  const reels = { compte_supprime_le: 'is.null', compte_provisionne: 'eq.false', compte_visiteur_demo: 'eq.false' };

  const [utilisateurs, total, totalComptes, nouveaux7j, actifs30j] = await Promise.all([
    supabaseSelect(c.env, 'users', {
      ...where,
      select: 'id,nom,prenom,email,role,commune_id,created_at,derniere_connexion_streak,bloque_le,bloque_motif,compte_supprime_le,communes(nom)',
      order,
      limit: String(TAILLE_PAGE_UTILISATEURS),
      offset: String(offset),
    }),
    supabaseCount(c.env, 'users', where),
    supabaseCount(c.env, 'users', reels),
    supabaseCount(c.env, 'users', { ...reels, created_at: `gte.${ilYA(7)}` }),
    supabaseCount(c.env, 'users', { ...reels, derniere_connexion_streak: `gte.${ilYA(30).slice(0, 10)}` }),
  ]);

  return c.json({
    utilisateurs: utilisateurs.map(({ communes, ...u }: any) => ({ ...u, commune_nom: communes?.nom ?? '?' })),
    page: f.page, taille: TAILLE_PAGE_UTILISATEURS, total,
    stats: { total: totalComptes, nouveaux_7j: nouveaux7j, actifs_30j: actifs30j },
  });
});

// POST /communes/:id/utilisateurs/:userId/bloquer — empêche toute nouvelle session sans
// anonymiser (réversible). Coupe aussi l'existant : sessions longues révoquées et liens de
// connexion encore valides supprimés. Le jeton d'accès déjà émis (15 min max) expire seul.
// Contrôles côté connexion : auth.ts (/login, /lien-connexion/:token/confirmer, /refresh,
// /basculer/:id).
const blocageSchema = z.object({ motif: z.string().trim().max(300).optional() });

app.post('/communes/:id/utilisateurs/:userId/bloquer', async (c) => {
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const body = blocageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const { u, erreur } = await chargerCompteGerable(c, id, userId);
  if (erreur) return erreur;
  if (u.bloque_le) return c.json({ erreur: 'Ce compte est déjà bloqué.' }, 409);

  await supabaseUpdate(c.env, 'users', { bloque_le: new Date().toISOString(), bloque_motif: body.data.motif || null }, {
    id: `eq.${userId}`, commune_id: `eq.${id}`,
  });
  await supabaseUpdate(c.env, 'refresh_tokens', { revoked: true }, { user_id: `eq.${userId}` });
  await supabaseDelete(c.env, 'login_tokens', { user_id: `eq.${userId}` });

  await journaliser(c.env, c.get('staff_id'), 'utilisateur_bloque', `${u.email} (rôle ${u.role}), commune ${id}${body.data.motif ? ' — ' + body.data.motif : ''}`);
  return c.json({ ok: true });
});

app.post('/communes/:id/utilisateurs/:userId/debloquer', async (c) => {
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const { u, erreur } = await chargerCompteGerable(c, id, userId);
  if (erreur) return erreur;
  if (!u.bloque_le) return c.json({ erreur: 'Ce compte n\'est pas bloqué.' }, 409);

  await supabaseUpdate(c.env, 'users', { bloque_le: null, bloque_motif: null }, { id: `eq.${userId}`, commune_id: `eq.${id}` });
  await journaliser(c.env, c.get('staff_id'), 'utilisateur_debloque', `${u.email}, commune ${id}`);
  return c.json({ ok: true });
});

// POST /communes/:id/utilisateurs/:userId/envoyer-lien-connexion — dépannage : envoie un lien
// de connexion (24 h) à l'adresse du compte. Le lien n'est JAMAIS renvoyé au staff (voir
// envoyerLienConnexionUtilisateur) : impossible de s'en servir pour se connecter à sa place.
app.post('/communes/:id/utilisateurs/:userId/envoyer-lien-connexion', async (c) => {
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const { u, erreur } = await chargerCompteGerable(c, id, userId);
  if (erreur) return erreur;
  if (u.bloque_le) return c.json({ erreur: 'Ce compte est bloqué : débloque-le d\'abord.' }, 409);

  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'nom,slug', id: `eq.${id}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  const envoye = await envoyerLienConnexionUtilisateur(c.env, {
    email: u.email, prenom: u.prenom, nomCommune: commune.nom, slug: commune.slug, communeId: id, userId,
  });
  if (!envoye) return c.json({ erreur: 'L\'email n\'a pas pu être envoyé (Réglages → test d\'envoi pour le diagnostic).' }, 502);

  await journaliser(c.env, c.get('staff_id'), 'lien_connexion_envoye', `${u.email}, commune ${id}`);
  return c.json({ ok: true, email: u.email });
});

// — Onglet « Avis » : avis déposés depuis l'application (Mon profil), toutes communes —
// Lecture seule : un avis appartient à l'habitant (il le modifie depuis son profil), le staff ne
// le retouche jamais. Auteur joint pour pouvoir le recontacter (clic → fiche utilisateur).
const filtresAvisSchema = z.object({
  commune_id: z.string().uuid().optional(),
  note: z.coerce.number().int().min(1).max(5).optional(),
  commentaire: z.enum(['0', '1']).default('0'),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
const TAILLE_PAGE_AVIS = 100;

app.get('/avis', async (c) => {
  const brut = Object.fromEntries(Object.entries(c.req.query()).filter(([, v]) => v !== ''));
  const parse = filtresAvisSchema.safeParse(brut);
  if (!parse.success) return c.json({ erreur: 'Filtres invalides' }, 400);
  const f = parse.data;

  const where: Record<string, string> = {};
  if (f.commune_id) where.commune_id = `eq.${f.commune_id}`;
  if (f.note) where.note = `eq.${f.note}`;
  if (f.commentaire === '1') where.commentaire = 'not.is.null';

  const [avis, total, notes] = await Promise.all([
    supabaseSelect(c.env, 'avis_application', {
      ...where,
      select: 'id,note,commentaire,created_at,updated_at,commune_id,'
        + 'users(id,prenom,nom,email,role,created_at,derniere_connexion_streak,bloque_le,bloque_motif,compte_supprime_le),communes(nom)',
      order: 'updated_at.desc',
      limit: String(TAILLE_PAGE_AVIS),
      offset: String((f.page - 1) * TAILLE_PAGE_AVIS),
    }),
    supabaseCount(c.env, 'avis_application', where),
    supabaseSelectTout(c.env, 'avis_application', { select: 'note' }),
  ]);

  // Statistiques globales (tous avis confondus, indépendantes des filtres).
  const repartition: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const a of notes) repartition[a.note] = (repartition[a.note] ?? 0) + 1;
  const moyenne = notes.length ? Math.round((notes.reduce((s: number, a: any) => s + a.note, 0) / notes.length) * 10) / 10 : null;

  return c.json({
    avis: avis.map(({ users, communes, ...a }: any) => ({
      ...a, commune_nom: communes?.nom ?? '?', auteur: users ?? null,
    })),
    page: f.page, taille: TAILLE_PAGE_AVIS, total,
    stats: { total: notes.length, moyenne, repartition },
  });
});

// — Configurer la commune depuis le backoffice (fiche commune) —
// Mêmes réglages que l'onglet « Ma commune » de l'application (routes/commune.ts), pour que le
// staff puisse configurer une commune cliente sans se connecter à son compte. Mêmes validations.
// Chaîne vide = efface le champ (comme PATCH /commune/infos-mairie).
const configurationCommuneSchema = z.object({
  couleur_theme: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  couleur_accent: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  horaires_ouverture: z.string().max(2000).nullable().optional(),
  permanences: z.string().max(2000).nullable().optional(),
  telephone_mairie: z.string().max(500).nullable().optional(),
  email_mairie: z.string().max(200).nullable().optional(),
  // Référent·e de la commune (migration 142) : backoffice seulement, jamais renvoyé par l'application.
  referent_nom: z.string().max(150, 'Nom du référent : 150 caractères au plus.').nullable().optional(),
  referent_fonction: z.string().max(100, 'Fonction du référent : 100 caractères au plus.').nullable().optional(),
  referent_email: z.string().trim().max(200).refine((v) => v === '' || z.string().email().safeParse(v).success, 'Email du référent invalide.').nullable().optional(),
  referent_telephone: z.string().max(30, 'Téléphone du référent : 30 caractères au plus.').nullable().optional(),
});

app.patch('/communes/:id/configuration', async (c) => {
  const id = c.req.param('id');
  const body = configurationCommuneSchema.safeParse(await c.req.json().catch(() => null));
  // Message lisible (et non l'objet d'erreurs de Zod, qui s'affichait « [object Object] »).
  if (!body.success) return c.json({ erreur: body.error.issues[0]?.message ?? 'Données invalides' }, 400);
  const patch: Record<string, unknown> = {};
  for (const [cle, valeur] of Object.entries(body.data)) {
    patch[cle] = typeof valeur === 'string' ? (valeur.trim() || null) : valeur;
  }
  if (!Object.keys(patch).length) return c.json({ erreur: 'Aucun champ à mettre à jour' }, 400);

  const [commune] = await supabaseUpdate(c.env, 'communes', patch, { id: `eq.${id}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);
  await journaliser(c.env, c.get('staff_id'), 'configuration_commune', `${commune.nom} : ${Object.keys(patch).join(', ')}`);
  return c.json({ ok: true });
});

// POST /communes/:id/logo — même règles que POST /commune/logo côté app (JPEG/PNG, 4 Mo max,
// clé fixe qui remplace l'ancien logo), voir urlLogoVersionnee pour le cache.
app.post('/communes/:id/logo', async (c) => {
  const id = c.req.param('id');
  const contentType = c.req.header('Content-Type') || '';
  if (!/^image\/(jpeg|png)$/.test(contentType)) return c.json({ erreur: 'Format non autorisé (JPEG ou PNG uniquement)' }, 400);
  const donnees = await c.req.arrayBuffer();
  if (donnees.byteLength > 4 * 1024 * 1024) return c.json({ erreur: 'Image trop lourde (max 4 Mo)' }, 400);

  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'id,nom', id: `eq.${id}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);
  const url = urlLogoVersionnee(await uploaderFichier(c.env, `${id}/logo.${contentType.split('/')[1]}`, donnees, contentType));
  await supabaseUpdate(c.env, 'communes', { logo_url: url }, { id: `eq.${id}` });
  await journaliser(c.env, c.get('staff_id'), 'logo_commune', commune.nom);
  return c.json({ ok: true, logo_url: url });
});

// GET /grille-tarifaire — les 6 tranches de population + le nombre de mois offerts pour un
// engagement 3 ans. Rien n'est codé en dur : tout est éditable depuis le backoffice.
app.get('/grille-tarifaire', async (c) => {
  const [tranches, parametres] = await Promise.all([
    supabaseSelect(c.env, 'grille_tarifaire', {
      select: 'id,population_min,population_max,prix_annuel_ttc,ordre', order: 'ordre.asc',
    }),
    supabaseSelect(c.env, 'parametres_facturation', { select: 'cle,valeur', cle: 'eq.mois_offerts_3ans' }),
  ]);
  const moisOfferts3ans = parametres[0] ? parseInt(parametres[0].valeur, 10) : 0;
  return c.json({ tranches, mois_offerts_3ans: moisOfferts3ans });
});

// PUT /grille-tarifaire — met à jour les prix des 6 tranches + les mois offerts.
const grilleTarifaireSchema = z.object({
  tranches: z.array(z.object({ id: z.string().uuid(), prix_annuel_ttc: z.number().min(0) })),
  mois_offerts_3ans: z.number().int().min(0).max(36),
});

app.put('/grille-tarifaire', exigerAdmin, async (c) => {
  const body = grilleTarifaireSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  await Promise.all(body.data.tranches.map((t) =>
    supabaseUpdate(c.env, 'grille_tarifaire', {
      prix_annuel_ttc: t.prix_annuel_ttc, updated_at: new Date().toISOString(),
    }, { id: `eq.${t.id}` }),
  ));
  await supabaseUpdate(c.env, 'parametres_facturation', { valeur: String(body.data.mois_offerts_3ans) }, { cle: 'eq.mois_offerts_3ans' });
  await journaliser(c.env, c.get('staff_id'), 'grille_tarifaire_modifiee');
  return c.json({ ok: true });
});

// GET /bareme-tarifaire — le nouveau barème au nombre d'habitants (Autonomie/Accompagné/Premium),
// voir tarification.ts et la migration 050_bareme_habitant.sql. Coexiste avec la grille par
// tranches ci-dessus, qui reste utilisée pour les devis de communes déjà clientes.
app.get('/bareme-tarifaire', async (c) => {
  return c.json(await chargerBareme(c.env));
});

// PUT /bareme-tarifaire — met à jour les 8 paramètres du barème.
const baremeTarifaireSchema = z.object({
  taux_base: z.number().min(0),
  seuil_degressif: z.number().min(0),
  taux_degressif: z.number().min(0),
  prix_plancher: z.number().min(0),
  supplement_accompagne: z.number().min(0),
  prix_patrimoine_premium: z.number().min(0),
  seuil_devis: z.number().int().min(1),
  seuil_gratuite: z.number().int().min(0).default(100),
});

app.put('/bareme-tarifaire', exigerAdmin, async (c) => {
  const body = baremeTarifaireSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const parCle: Record<string, number> = {
    bareme_taux_base: body.data.taux_base,
    bareme_seuil_degressif: body.data.seuil_degressif,
    bareme_taux_degressif: body.data.taux_degressif,
    bareme_prix_plancher: body.data.prix_plancher,
    bareme_supplement_accompagne: body.data.supplement_accompagne,
    bareme_prix_patrimoine_premium: body.data.prix_patrimoine_premium,
    bareme_seuil_devis: body.data.seuil_devis,
    bareme_seuil_gratuite: body.data.seuil_gratuite,
  };
  await Promise.all(Object.entries(parCle).map(async ([cle, valeur]) => {
    const maj = await supabaseUpdate(c.env, 'parametres_facturation', { valeur: String(valeur) }, { cle: `eq.${cle}` });
    if (maj.length === 0) await supabaseInsert(c.env, 'parametres_facturation', { cle, valeur: String(valeur) });
  }));
  await journaliser(c.env, c.get('staff_id'), 'bareme_tarifaire_modifie');
  return c.json({ ok: true });
});

// GET/PUT /offres-tarifaires-texte — labels/accroches/badge/fonctionnalités des 3 offres
// affichées sur la landing (voir tarification.ts et accueil.html #tarifs). Même mécanisme que
// /contenu-texte plus haut (clé/valeur dans modeles_email) : whitelist stricte sur CLES_OFFRES_TEXTE,
// jamais de clé arbitraire acceptée.
app.get('/offres-tarifaires-texte', async (c) => {
  return c.json(await chargerOffresTexte(c.env));
});

const offresTarifairesTexteSchema = z.object(
  Object.fromEntries(CLES_OFFRES_TEXTE.map((cle) => [cle, z.string().min(1).max(2000).optional()])),
);

app.put('/offres-tarifaires-texte', exigerAdmin, async (c) => {
  const body = offresTarifairesTexteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  for (const cle of CLES_OFFRES_TEXTE) {
    const valeur = (body.data as Record<string, string | undefined>)[cle];
    if (valeur !== undefined) await enregistrerOffreTexte(c.env, cle, valeur);
  }
  await journaliser(c.env, c.get('staff_id'), 'offres_tarifaires_texte_modifiees');
  return c.json({ ok: true });
});

// PATCH /communes/:id/abonnement — prix retenu, durée d'engagement (12 ou 36 mois), échéance,
// formule tarifaire. formule est purement déclaratif (mémorise le choix pour l'afficher/le
// reproposer ensuite) : le prix effectivement facturé reste prix_annuel_ttc, toujours modifiable
// à la main — voir calculerPrixFormule côté frontend (backoffice/js/espaces/tarifs.js) pour le calcul suggéré. Pas de
// valeur 'personnalise' dans l'enum : NULL représente déjà sans ambiguïté "pas de formule/prix
// négocié à la main", pas la peine d'une 4e valeur qui voudrait dire la même chose.
const abonnementSchema = z.object({
  prix_annuel_ttc: z.number().min(0).nullable().optional(),
  duree_engagement_mois: z.union([z.literal(12), z.literal(36)]).optional(),
  prochaine_echeance: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // 'gratuit' : fondatrice en formule gratuite (convention, migration 120) — ni bilan ni modération IA.
  formule: z.enum(['gratuit', 'autonomie', 'accompagne', 'premium']).nullable().optional(),
});

app.patch('/communes/:id/abonnement', async (c) => {
  const id = c.req.param('id');
  const body = abonnementSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  if (Object.keys(body.data).length === 0) return c.json({ erreur: 'Aucun champ à mettre à jour' }, 400);

  await supabaseUpdate(c.env, 'communes', body.data, { id: `eq.${id}` });
  if (body.data.formule && body.data.formule !== 'gratuit') await clorerDemandesFormule(c.env, id);
  return c.json({ ok: true });
});

// Demande de changement de formule faite depuis l'app (volet « Votre formule », migration 105) :
// close dès que la formule ou le palier de la commune change ici — elle quitte alors la page
// Aujourd'hui et la mairie retrouve son bouton. Jamais bloquant (table absente = rien à clore).
export async function clorerDemandesFormule(env: any, commune_id: string) {
  await supabaseUpdate(env, 'demandes_formule', { statut: 'traitee', traitee_le: new Date().toISOString() }, {
    commune_id: `eq.${commune_id}`, statut: 'eq.en_attente',
  }).catch(() => {});
}

// POST /communes/:id/abonnement/marquer-paye — encaisse l'échéance en cours : avance la
// prochaine échéance de la durée d'engagement, et réarme le rappel automatique pour le
// prochain cycle (derniere_relance_echeance_le remise à zéro).
app.post('/communes/:id/abonnement/marquer-paye', async (c) => {
  const id = c.req.param('id');
  const [commune] = await supabaseSelect(c.env, 'communes', {
    select: 'prochaine_echeance,duree_engagement_mois', id: `eq.${id}`,
  });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  const base = commune.prochaine_echeance ? new Date(commune.prochaine_echeance) : new Date();
  base.setMonth(base.getMonth() + (commune.duree_engagement_mois || 12));
  const nouvelleEcheance = base.toISOString().slice(0, 10);

  await supabaseUpdate(c.env, 'communes', {
    prochaine_echeance: nouvelleEcheance, derniere_relance_echeance_le: null,
  }, { id: `eq.${id}` });
  return c.json({ ok: true, prochaine_echeance: nouvelleEcheance });
});

// GET /echeances — communes dont l'abonnement arrive à échéance dans les 60 jours (ou déjà
// dépassée), pour la vue d'ensemble du backoffice.
app.get('/echeances', async (c) => {
  const dans60Jours = new Date(Date.now() + 60 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const communes = await supabaseSelect(c.env, 'communes', {
    select: 'id,nom,slug,prix_annuel_ttc,duree_engagement_mois,prochaine_echeance',
    niveau_national: 'not.is.true',
    prochaine_echeance: `lte.${dans60Jours}`,
    order: 'prochaine_echeance.asc',
  });
  // Factures non soldées, quel que soit leur statut (émise ou déposée sur Chorus Pro) — même
  // logique d'alerte que les échéances d'abonnement ci-dessus, pour une seule vue "ce qui a
  // besoin d'attention" plutôt que deux écrans séparés. nom_destinataire est dénormalisé sur la
  // facture (capturé à sa création), pas besoin de jointure vers communes.
  // Une facture annulée par avoir n'attend plus rien ; un avoir partiel réduit ce qui reste dû.
  const factures = await avecAvoirs(c.env, await supabaseSelect(c.env, 'factures', {
    select: 'id,numero,commune_id,nom_destinataire,montant_ttc,date_echeance,statut',
    statut: 'not.in.(payee,annulee)', order: 'date_echeance.asc', limit: '500',
  }));
  return c.json({ communes, factures });
});

// GET /chiffre-affaires — page "Chiffre d'affaires" : distingue explicitement le RÉEL (factures
// encaissées, statut=payee — la seule donnée qui représente de l'argent vraiment reçu) de la
// PROJECTION (abonnements payants actifs, prix_annuel_ttc — théorique, seulement si tout
// renouvelle). Ne jamais additionner les deux dans un même total : ce sont deux natures de
// chiffre différentes. Le churn (migration 048) n'a d'historique qu'à partir du 2026-08-19 —
// avant, seul l'état actuel de la commune était stocké, aucune transition passée n'existe.
// communes.prix_annuel_ttc n'est un vrai prix ANNUEL que pour un engagement 12 mois. Pour 36
// mois, appliquerTarifSuggere() (frontend) y stocke le total du contrat 3 ans (déjà réduit des
// mois offerts) — donc /3 pour ramener à un run-rate annuel comparable. Sans cette conversion,
// toute commune en engagement 3 ans fausserait la projection et le churn (~3x trop haut).
function montantAnnualise(prix: number | null | undefined, dureeEngagementMois: number | null | undefined): number {
  if (!prix) return 0;
  return dureeEngagementMois === 36 ? prix / 3 : prix;
}

app.get('/chiffre-affaires', async (c) => {
  // Avoirs (migration 118) : une facture payée puis annulée garde payee_le (statut « annulee ») :
  // son encaissement compte, et son avoir est retranché au mois où il a été émis. En attente :
  // seules les factures émises ou déposées, nettes de leurs avoirs partiels.
  const [facturesPayees, facturesEnAttente, avoirs] = await Promise.all([
    supabaseSelectTout(c.env, 'factures', { select: 'id,montant_ht,payee_le,commune_id', payee_le: 'not.is.null' }),
    supabaseSelectTout(c.env, 'factures', { select: 'id,montant_ht,statut', statut: 'in.(emise,deposee_chorus)' }),
    supabaseSelectTout(c.env, 'avoirs', { select: 'facture_id,montant_ht,date_emission' }),
  ]);
  const idsPayees = new Set(facturesPayees.map((f: any) => f.id));
  const avoirsSurPayees = avoirs.filter((a: any) => idsPayees.has(a.facture_id));
  const avoirsParFacture = new Map<string, number>();
  for (const a of avoirs) avoirsParFacture.set(a.facture_id, (avoirsParFacture.get(a.facture_id) ?? 0) + Number(a.montant_ht));

  const caReelTotal = facturesPayees.reduce((s: number, f: any) => s + Number(f.montant_ht), 0)
    - avoirsSurPayees.reduce((s: number, a: any) => s + Number(a.montant_ht), 0);
  const enAttenteTotal = facturesEnAttente.reduce((s: number, f: any) => s + Number(f.montant_ht) - (avoirsParFacture.get(f.id) ?? 0), 0);

  const parMois = new Map<string, number>();
  const parAnnee = new Map<string, number>();
  const ajouter = (date: string, montant: number) => {
    parMois.set(date.slice(0, 7), (parMois.get(date.slice(0, 7)) ?? 0) + montant);
    parAnnee.set(date.slice(0, 4), (parAnnee.get(date.slice(0, 4)) ?? 0) + montant);
  };
  for (const f of facturesPayees) if (f.payee_le) ajouter(f.payee_le, Number(f.montant_ht));
  for (const a of avoirsSurPayees) if (a.date_emission) ajouter(a.date_emission, -Number(a.montant_ht));
  const serieMois: { mois: string; montant: number }[] = [];
  const maintenant = new Date();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(maintenant.getFullYear(), maintenant.getMonth() - i, 1);
    const cle = d.toISOString().slice(0, 7);
    serieMois.push({ mois: cle, montant: Math.round((parMois.get(cle) ?? 0) * 100) / 100 });
  }
  const serieAnnees = [...parAnnee.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([annee, montant]) => ({ annee, montant: Math.round(montant * 100) / 100 }));

  // Projection : ni Gratuit ni Fondateur ne sont des forfaits payants (Fondateur = accès complet
  // offert) — ce filtre exclut aussi NULL en SQL (une commune sans forfait défini n'est pas
  // comptée comme payante), donc pas besoin d'un filtre "is not null" séparé.
  const communesPayantes = await supabaseSelectTout(c.env, 'communes', {
    select: 'id,nom,prix_annuel_ttc,forfait,duree_engagement_mois',
    niveau_national: 'not.is.true', statut_client: 'eq.active', forfait: 'not.in.(Gratuit,Fondateur)',
  });
  const projectionTotal = communesPayantes.reduce(
    (s: number, cm: any) => s + montantAnnualise(cm.prix_annuel_ttc, cm.duree_engagement_mois), 0,
  );
  const incoherences = communesPayantes
    .filter((cm: any) => !cm.prix_annuel_ttc)
    .map((cm: any) => ({ id: cm.id, nom: cm.nom, forfait: cm.forfait }));

  const churnEvents = await supabaseSelectTout(c.env, 'churn_events', {
    select: 'commune_id,type,ancien_forfait,prix_annuel_perdu,duree_engagement_mois,created_at', order: 'created_at.desc',
  });
  const idsChurn = [...new Set(churnEvents.map((e: any) => e.commune_id))];
  const communesChurn = idsChurn.length
    ? await supabaseSelect(c.env, 'communes', { select: 'id,nom', id: `in.(${idsChurn.join(',')})` })
    : [];
  const nomParCommune = new Map(communesChurn.map((cm: any) => [cm.id, cm.nom]));
  const churnEnrichi = churnEvents.map((e: any) => ({
    ...e, commune_nom: nomParCommune.get(e.commune_id) || '—',
    prix_annuel_perdu_annualise: Math.round(montantAnnualise(e.prix_annuel_perdu, e.duree_engagement_mois) * 100) / 100,
  }));
  const churnPerduTotal = churnEvents.reduce(
    (s: number, e: any) => s + montantAnnualise(e.prix_annuel_perdu, e.duree_engagement_mois), 0,
  );

  return c.json({
    ca_reel: {
      total: Math.round(caReelTotal * 100) / 100, nb_factures: facturesPayees.length,
      par_mois: serieMois, par_annee: serieAnnees,
    },
    en_attente: { total: Math.round(enAttenteTotal * 100) / 100, nb_factures: facturesEnAttente.length },
    projection: { total: Math.round(projectionTotal * 100) / 100, nb_communes: communesPayantes.length, incoherences },
    churn: { evenements: churnEnrichi, prix_annuel_perdu_total: Math.round(churnPerduTotal * 100) / 100, nb: churnEvents.length },
  });
});

// POST /communes/:id/onglets/preset — applique en un clic le palier « gratuit » (périmètre
// courant de la table onglets_gratuits), « complet » (tout actif, payant) ou « fondateur »
// (tout actif comme complet, mais gratuit comme gratuit — communes à qui l'accès complet est
// offert, ex. premières communes pilotes). Met aussi à jour le libellé forfait affiché.
const presetSchema = z.object({ preset: z.enum(['gratuit', 'complet', 'fondateur']) });
const LIBELLES_FORFAIT_PRESET: Record<string, string> = {
  gratuit: 'Gratuit', complet: 'Version complète', fondateur: 'Fondateur',
};

app.post('/communes/:id/onglets/preset', async (c) => {
  const id = c.req.param('id');
  const body = presetSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: 'Préréglage invalide' }, 400);
  const { preset } = body.data;

  const ongletsActifs = preset === 'gratuit' ? await chargerOngletsGratuits(c.env) : [...TOUS_LES_ONGLETS];
  await appliquerOngletsSurCommune(c.env, id, ongletsActifs);
  if (preset !== 'gratuit') await clorerDemandesFormule(c.env, id);

  const forfait = LIBELLES_FORFAIT_PRESET[preset];
  const donnees: Record<string, unknown> = { forfait };
  // Gratuit et Fondateur ne doivent jamais traîner de prix/échéance — sinon ça ressort en
  // 🔴/🟡 (santé) et dans "Facturation à traiter" alors que la commune ne doit rien.
  if (preset === 'gratuit' || preset === 'fondateur') {
    // Churn (migration 048) : uniquement si la commune payait réellement avant ce geste — sinon
    // une commune déjà gratuite/fondateur qu'on repasse sur ce palier par erreur/habitude
    // compterait comme un churn fantôme. Capturé AVANT le nettoyage ci-dessous.
    const [avant] = await supabaseSelect(c.env, 'communes', {
      select: 'forfait,prix_annuel_ttc,duree_engagement_mois', id: `eq.${id}`,
    });
    if (avant && avant.forfait && avant.forfait !== 'Gratuit' && avant.forfait !== 'Fondateur') {
      await supabaseInsert(c.env, 'churn_events', {
        commune_id: id, type: 'passage_gratuit', ancien_forfait: avant.forfait,
        prix_annuel_perdu: avant.prix_annuel_ttc, duree_engagement_mois: avant.duree_engagement_mois,
      });
    }
    donnees.prix_annuel_ttc = null;
    donnees.prochaine_echeance = null;
  }
  await supabaseUpdate(c.env, 'communes', donnees, { id: `eq.${id}` });
  return c.json({ ok: true, forfait });
});

// GET /communes/:id/onglets — état actif/inactif des 14 modules pour cette commune (complète
// avec actif=true les modules qui n'ont pas encore de ligne, ex. module ajouté après la
// création de la commune — même logique que GET /:slug/moderation/onglets côté citoyen).
app.get('/communes/:id/onglets', async (c) => {
  const id = c.req.param('id');
  const onglets = await supabaseSelect(c.env, 'onglets_config', { select: 'cle,actif,offert_jusqu_au', commune_id: `eq.${id}` });
  const clesExistantes = new Set(onglets.map((o: any) => o.cle));
  const completes = [
    ...onglets,
    ...TOUS_LES_ONGLETS.filter((cle) => !clesExistantes.has(cle)).map((cle) => ({ cle, actif: true })),
  ];
  return c.json({ onglets: completes });
});

// PATCH /communes/:id/onglets/:cle — bascule un seul module. Équivalent backoffice de
// PATCH /:slug/moderation/onglets/:cle (réservé au superadmin côté citoyen, donc à un compte
// existant DANS cette commune) : le staff backoffice est déjà l'équivalent superadmin
// transverse, pas besoin de compte superadmin par commune pour ce geste courant.
app.patch('/communes/:id/onglets/:cle', async (c) => {
  const id = c.req.param('id');
  const cle = c.req.param('cle');
  if (!(TOUS_LES_ONGLETS as readonly string[]).includes(cle)) return c.json({ erreur: 'Onglet invalide' }, 400);
  const body = z.object({ actif: z.boolean() }).safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: 'Corps invalide' }, 400);

  const [existant] = await supabaseSelect(c.env, 'onglets_config', { select: 'id', commune_id: `eq.${id}`, cle: `eq.${cle}` });
  if (existant) {
    await supabaseUpdate(c.env, 'onglets_config', { actif: body.data.actif }, { commune_id: `eq.${id}`, cle: `eq.${cle}` });
  } else {
    await supabaseInsert(c.env, 'onglets_config', { commune_id: id, cle, actif: body.data.actif });
  }
  return c.json({ ok: true });
});

// GET /onglets-gratuits — périmètre actuel du palier gratuit + liste complète des modules
// disponibles (pour construire les cases à cocher côté backoffice).
app.get('/onglets-gratuits', async (c) => {
  const onglets = await chargerOngletsGratuits(c.env);
  return c.json({ onglets, tous: TOUS_LES_ONGLETS });
});

// PUT /onglets-gratuits — redéfinit le périmètre du palier gratuit et l'applique aux communes
// gratuites existantes selon la règle décidée avec Léandre le 2026-11-03 (celle des migrations
// 091/092) : on ne retire jamais un acquis.
// - module AJOUTÉ  → activé pour toutes les communes gratuites ;
// - module RETIRÉ  → désactivé seulement pour les communes gratuites jamais utilisées (aucun
//   vrai compte) ; une commune déjà utilisée le garde ;
// - module inchangé → rien n'est touché (réenregistrer sans changement est sans effet).
// En écritures groupées (upsert par lots) : l'ancienne version mettait à jour commune par
// commune (~14 requêtes × 14 000 communes) et ne pouvait pas aller au bout.
const ongletsGratuitsSchema = z.object({ onglets: z.array(z.enum(TOUS_LES_ONGLETS)) });
const TAILLE_LOT_ONGLETS = 2000;

app.put('/onglets-gratuits', exigerAdmin, async (c) => {
  const body = ongletsGratuitsSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: 'Sélection de modules invalide' }, 400);

  const actuels = (await supabaseSelect(c.env, 'onglets_gratuits', { select: 'cle' })).map((o: any) => o.cle);
  const { ajoutes, retires } = differencePalier(actuels, body.data.onglets);

  for (const cle of retires) await supabaseDelete(c.env, 'onglets_gratuits', { cle: `eq.${cle}` });
  if (ajoutes.length) await supabaseInsert(c.env, 'onglets_gratuits', ajoutes.map((cle) => ({ cle })));

  let plan = { lignes: [] as LigneOnglet[], nbConservees: 0 };
  let nbCommunesGratuites = 0;
  if (ajoutes.length || retires.length) {
    // Pagination complète : plus de 1000 communes gratuites (activation à l'envoi de la présentation).
    const communesGratuites = (await supabaseSelectTout(c.env, 'communes', {
      select: 'id', forfait: 'eq.Gratuit', niveau_national: 'not.is.true',
    })).map((cm: any) => cm.id);
    nbCommunesGratuites = communesGratuites.length;
    // « Utilisée » = au moins un vrai compte : ni provisionné, ni supprimé, ni visiteur démo, ni
    // superadmin — même définition que la migration 091. Inutile à lire si rien n'est retiré.
    const utilisees = retires.length ? new Set<string>((await supabaseSelectTout(c.env, 'users', {
      select: 'commune_id', compte_provisionne: 'not.is.true', compte_supprime_le: 'is.null',
      compte_visiteur_demo: 'not.is.true', role: 'neq.superadmin',
    })).map((u: any) => u.commune_id)) : new Set<string>();
    plan = planifierPalierGratuit(ajoutes, retires, communesGratuites, utilisees);
    for (let i = 0; i < plan.lignes.length; i += TAILLE_LOT_ONGLETS) {
      await supabaseUpsert(c.env, 'onglets_config', plan.lignes.slice(i, i + TAILLE_LOT_ONGLETS), 'commune_id,cle');
    }
  }

  const nbRetraits = retires.length ? nbCommunesGratuites - plan.nbConservees : 0;
  await journaliser(c.env, c.get('staff_id'), 'palier_gratuit_modifie',
    `Nouveau périmètre : ${body.data.onglets.join(', ')} — ajoutés : ${ajoutes.join(', ') || 'aucun'} (${ajoutes.length ? nbCommunesGratuites : 0} commune(s)) ; retirés : ${retires.join(', ') || 'aucun'} (${nbRetraits} commune(s), ${plan.nbConservees} déjà utilisée(s) les gardent)`);
  return c.json({
    ok: true, onglets: body.data.onglets, ajoutes, retires,
    nb_communes_gratuites: nbCommunesGratuites, nb_communes_conservees: plan.nbConservees,
  });
});

type LigneOnglet = { commune_id: string; cle: string; actif: boolean };

export function differencePalier(actuels: string[], nouveaux: string[]): { ajoutes: string[]; retires: string[] } {
  return {
    ajoutes: nouveaux.filter((cle) => !actuels.includes(cle)),
    retires: actuels.filter((cle) => !nouveaux.includes(cle)),
  };
}

// Lignes onglets_config à écrire (voir PUT /onglets-gratuits) : un module ajouté s'active partout,
// un module retiré ne se désactive que là où la commune n'a jamais été utilisée.
export function planifierPalierGratuit(ajoutes: string[], retires: string[], communesGratuites: string[], utilisees: Set<string>): { lignes: LigneOnglet[]; nbConservees: number } {
  const lignes: LigneOnglet[] = [];
  let nbConservees = 0;
  for (const commune_id of communesGratuites) {
    for (const cle of ajoutes) lignes.push({ commune_id, cle, actif: true });
    if (!retires.length) continue;
    if (utilisees.has(commune_id)) { nbConservees++; continue; }
    for (const cle of retires) lignes.push({ commune_id, cle, actif: false });
  }
  return { lignes, nbConservees };
}

// GET /activite — flux d'activité citoyenne cross-communes façon CRM (inscriptions +
// publications), pour repérer d'un coup d'œil qui est actif. Distinct de journal_activite
// (qui trace uniquement MES actions de staff, pas celles des citoyens). Agrégation à la
// LECTURE plutôt qu'une nouvelle table alimentée à l'écriture partout dans le code citoyen :
// zéro changement, donc zéro risque, sur les routes existantes (auth, actus, mur, agenda...) —
// le coût est plusieurs requêtes ici, largement acceptable pour un tableau de bord interne
// consulté occasionnellement, pas un flux temps réel à fort trafic.
// Complété le 2026-12-02 (état des lieux, point 4c) : perdu/trouvé (alertes de nature perdu/trouve,
// migration 128), énigmes photo, chasses au trésor, fiches d'annuaire, parrainages (le parrain, jamais
// le proche), rituels du jour (question + quiz, regroupés par commune et par jour). Les délibérations
// sont déjà là : actus de la section « conseil » (badge).
export const TYPES_ACTIVITE = ['compte', 'article', 'alerte', 'perdu', 'mur', 'agenda', 'entraide', 'memoire', 'photo', 'sondage',
  'enigme', 'chasse', 'annuaire', 'parrainage', 'rituel'] as const;
// Ni des publications ni des contenus : exclus des compteurs « Publications » et « Auteurs distincts ».
const TYPES_HORS_PUBLICATION = ['compte', 'parrainage', 'rituel'];
// Fenêtre de temps déjà bornée (depuis/jours) : une limite par source, pas une pagination
// complète, suffit largement pour de petites communes — ce n'est pas un export exhaustif.
const LIMITE_PAR_SOURCE = '300';
// Rituels : une ligne par réponse, regroupées ensuite par commune et par jour — plafond plus haut.
const LIMITE_RITUELS = '3000';

// Réponses à la question du jour et parties de quiz → une ligne par commune et par jour, pour ne pas
// noyer le fil sous des centaines de réponses individuelles (et ne nommer personne).
export function regrouperRituels(reponses: any[], parties: any[]) {
  const groupes = new Map<string, { commune_id: string; jour: string; questions: number; quiz: number; created_at: string }>();
  const ajouter = (l: any, champ: 'questions' | 'quiz') => {
    const cle = `${l.commune_id}|${l.jour}`;
    const g = groupes.get(cle) ?? { commune_id: l.commune_id, jour: l.jour, questions: 0, quiz: 0, created_at: l.created_at };
    g[champ] += 1;
    if (l.created_at > g.created_at) g.created_at = l.created_at;
    groupes.set(cle, g);
  };
  reponses.forEach((l) => ajouter(l, 'questions'));
  parties.forEach((l) => ajouter(l, 'quiz'));
  return [...groupes.values()].map((g) => ({
    commune_id: g.commune_id, created_at: g.created_at,
    titre: [g.questions ? `${g.questions} réponse(s) à la question du jour` : '', g.quiz ? `${g.quiz} partie(s) de quiz` : ''].filter(Boolean).join(' · '),
  }));
}

app.get('/activite', async (c) => {
  const communeId = c.req.query('commune_id');
  const typesDemandes = c.req.query('types')?.split(',').filter((t) => (TYPES_ACTIVITE as readonly string[]).includes(t));
  const types = typesDemandes?.length ? typesDemandes : [...TYPES_ACTIVITE];
  const jours = Math.min(365, Math.max(1, parseInt(c.req.query('depuis') || '30', 10) || 30));
  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1);
  const taille = 50;

  const depuisISO = new Date(Date.now() - jours * 24 * 3600 * 1000).toISOString();
  const filtreBase: Record<string, string> = { created_at: `gte.${depuisISO}`, limit: LIMITE_PAR_SOURCE, order: 'created_at.desc' };
  if (communeId) filtreBase.commune_id = `eq.${communeId}`;

  const requetes: Record<string, Promise<any[]>> = {};
  // compte_provisionne: neq.true — un compte générique est provisionné automatiquement à
  // l'activation d'une commune (prospection, voir migration 073), ce n'est pas une inscription
  // citoyenne : sans ce filtre, le flux (des milliers de comptes) noie les vraies
  // inscriptions/publications sous du bruit.
  if (types.includes('compte')) requetes.compte = supabaseSelect(c.env, 'users', { ...filtreBase, select: 'id,commune_id,prenom,nom,role,created_at', compte_provisionne: 'neq.true' });
  if (types.includes('article')) requetes.article = supabaseSelect(c.env, 'articles', { ...filtreBase, select: 'id,commune_id,auteur_id,titre,section,created_at' });
  // Alertes : signalements (type alerte) et avis perdu/trouvé (type perdu) viennent de la même table.
  const alertes = types.includes('alerte') || types.includes('perdu')
    ? supabaseSelect(c.env, 'alertes', { ...filtreBase, select: 'id,commune_id,user_id,titre,urgent,nature,created_at' })
    : Promise.resolve([] as any[]);
  if (types.includes('alerte')) requetes.alerte = alertes.then((l) => l.filter((a: any) => !a.nature || a.nature === 'signalement'));
  if (types.includes('perdu')) requetes.perdu = alertes.then((l) => l.filter((a: any) => a.nature === 'perdu' || a.nature === 'trouve'));
  if (types.includes('mur')) requetes.mur = supabaseSelect(c.env, 'posts', { ...filtreBase, select: 'id,commune_id,user_id,contenu,created_at' });
  if (types.includes('agenda')) requetes.agenda = supabaseSelect(c.env, 'events', { ...filtreBase, select: 'id,commune_id,user_id,titre,created_at' });
  if (types.includes('entraide')) requetes.entraide = supabaseSelect(c.env, 'coups_de_main', { ...filtreBase, select: 'id,commune_id,user_id,titre,type,created_at' });
  if (types.includes('memoire')) requetes.memoire = supabaseSelect(c.env, 'souvenirs', { ...filtreBase, select: 'id,commune_id,user_id,titre,created_at' }).catch(() => []);
  if (types.includes('photo')) requetes.photo = supabaseSelect(c.env, 'photos_du_jour', { ...filtreBase, select: 'id,commune_id,user_id,created_at' });
  if (types.includes('sondage')) requetes.sondage = supabaseSelect(c.env, 'sondages', { ...filtreBase, select: 'id,commune_id,user_id,question,created_at' });
  // photos_enigmes et annuaire : tables créées hors migrations — une source qui échoue ne vide pas le fil.
  if (types.includes('enigme')) requetes.enigme = supabaseSelect(c.env, 'photos_enigmes', { ...filtreBase, select: 'id,commune_id,user_id,indice,created_at' }).catch(() => []);
  if (types.includes('chasse')) requetes.chasse = supabaseSelect(c.env, 'chasses_tresor', { ...filtreBase, select: 'id,commune_id,user_id,titre,brouillon,created_at' }).catch(() => []);
  if (types.includes('annuaire')) requetes.annuaire = supabaseSelect(c.env, 'annuaire', { ...filtreBase, select: 'id,commune_id,user_id,nom,categorie,created_at' }).catch(() => []);
  // Parrainages : commune et nom du PARRAIN seulement (jamais le proche, règle 2 / migration 126).
  if (types.includes('parrainage')) requetes.parrainage = supabaseSelect(c.env, 'parrainages', { ...filtreBase, select: 'commune_id,parrain_id,meme_commune,statut,created_at' }).catch(() => []);
  if (types.includes('rituel')) {
    const filtreRituels = { ...filtreBase, select: 'commune_id,jour,created_at', limit: LIMITE_RITUELS };
    requetes.rituel = Promise.all([
      supabaseSelect(c.env, 'reponses_question_jour', filtreRituels).catch(() => []),
      supabaseSelect(c.env, 'quiz_parties', filtreRituels).catch(() => []),
    ]).then(([reponses, parties]) => regrouperRituels(reponses, parties));
  }

  const cles = Object.keys(requetes);
  const resultats = await Promise.all(Object.values(requetes));

  const evenements: any[] = [];
  cles.forEach((type, i) => {
    for (const ligne of resultats[i]) {
      evenements.push({
        type,
        commune_id: ligne.commune_id,
        auteur_id: type === 'compte' ? null : (ligne.user_id ?? ligne.auteur_id ?? ligne.parrain_id ?? null),
        auteur_nom_direct: type === 'compte' ? `${ligne.prenom} ${ligne.nom}` : null,
        titre: type === 'compte' ? null
          : type === 'parrainage' ? (ligne.statut === 'valide' ? 'Parrainage validé (3e jour de connexion du proche)' : ligne.statut === 'annule' ? 'Parrainage annulé' : 'Un proche a rejoint l’appli (en attente du 3e jour)')
          : type === 'enigme' ? (ligne.indice ? `Indice : ${String(ligne.indice).slice(0, 80)}` : 'Nouvelle énigme photo')
          : type === 'annuaire' ? ligne.nom
          : (ligne.titre ?? ligne.question ?? (type === 'mur' ? (ligne.contenu || '').slice(0, 80) : null)),
        badge: type === 'compte' ? ligne.role
          : type === 'article' ? (ligne.section === 'conseil' ? 'conseil' : 'actualité')
          : type === 'alerte' ? (ligne.urgent ? 'urgent' : null)
          : type === 'perdu' ? (ligne.nature === 'trouve' ? 'trouvé' : 'perdu')
          : type === 'entraide' ? ligne.type
          : type === 'chasse' ? (ligne.brouillon ? 'brouillon' : null)
          : type === 'annuaire' ? ligne.categorie
          : type === 'parrainage' ? (ligne.meme_commune ? 'même commune' : 'autre commune')
          : null,
        created_at: ligne.created_at,
      });
    }
  });
  evenements.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  // Compteurs pour les cartes de résumé, dérivés des mêmes données (pas de requête en plus).
  const il7 = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const estPublication = (e: any) => !TYPES_HORS_PUBLICATION.includes(e.type);
  const comptesPeriode = evenements.filter((e) => e.type === 'compte').length;
  const publicationsPeriode = evenements.filter(estPublication).length;
  // Deux signaux qu'un simple total ne montre pas : la BASE (combien de communes différentes
  // contribuent, pas juste une ou deux qui gonflent le chiffre) et la PROFONDEUR (combien de
  // personnes différentes publient, vs un seul auteur très actif) — un total élevé peut cacher
  // une activité très concentrée, ce qui change complètement l'interprétation.
  const communesActives = new Set(evenements.map((e) => e.commune_id).filter(Boolean)).size;
  const auteursDistincts = new Set(evenements.filter(estPublication).map((e) => e.auteur_id).filter(Boolean)).size;
  // Total = communes suivies hors démo/test (même définition que « Communes clientes »), pas les ~35 000 espaces.
  const totalCommunesClientes = communeId ? null : (await chargerCommunesSuivies(c.env)).filter((x: any) => !x.technique).length;
  const resume = {
    comptes_7j: evenements.filter((e) => e.type === 'compte' && e.created_at >= il7).length,
    comptes_30j: comptesPeriode,
    publications_7j: evenements.filter((e) => estPublication(e) && e.created_at >= il7).length,
    publications_30j: publicationsPeriode,
    communes_actives: communesActives,
    total_communes_clientes: totalCommunesClientes,
    auteurs_distincts: auteursDistincts,
    publications_par_nouveau_compte: comptesPeriode > 0 ? Math.round((publicationsPeriode / comptesPeriode) * 10) / 10 : null,
    comptes_par_jour: Math.round((comptesPeriode / jours) * 10) / 10,
  };

  const total = evenements.length;
  const debut = (page - 1) * taille;
  const pageEvenements = evenements.slice(debut, debut + taille);

  // Enrichissement (noms de commune/utilisateur) uniquement pour ce qui est affiché.
  const idsCommunes = [...new Set(pageEvenements.map((e) => e.commune_id).filter(Boolean))];
  const idsUtilisateurs = [...new Set(pageEvenements.map((e) => e.auteur_id).filter(Boolean))];
  const [communes, utilisateurs] = await Promise.all([
    idsCommunes.length ? supabaseSelect(c.env, 'communes', { select: 'id,nom,slug', id: `in.(${idsCommunes.join(',')})` }) : [],
    idsUtilisateurs.length ? supabaseSelect(c.env, 'users', { select: 'id,prenom,nom', id: `in.(${idsUtilisateurs.join(',')})` }) : [],
  ]);
  const communeParId = new Map(communes.map((cm: any) => [cm.id, cm]));
  const nomParUtilisateur = new Map(utilisateurs.map((u: any) => [u.id, `${u.prenom} ${u.nom}`]));

  const enrichis = pageEvenements.map((e) => {
    const commune = communeParId.get(e.commune_id) as any;
    return {
      type: e.type, titre: e.titre, badge: e.badge, created_at: e.created_at,
      commune_id: e.commune_id, commune_nom: commune?.nom ?? null, commune_slug: commune?.slug ?? null,
      auteur_nom: e.auteur_nom_direct ?? nomParUtilisateur.get(e.auteur_id) ?? null,
    };
  });

  return c.json({ evenements: enrichis, page, taille, total, resume });
});

// — Comptes staff (Léandre & co) — AUCUN endpoint de création ici, volontairement : les comptes
// staff se créent uniquement en base directement (voir migration 023, même principe que le rôle
// superadmin — jamais attribuable via une interface). On expose seulement la liste, la
// désactivation/réactivation, et une réinitialisation de mot de passe (montré une seule fois,
// jamais stocké en clair, jamais envoyé par email automatiquement — à communiquer soi-même).

app.get('/staff', async (c) => {
  const colonnes = 'id,email,nom,actif,derniere_connexion_at,created_at';
  // role : colonne de la migration 094 — lue seulement si elle existe déjà.
  const staff = await supabaseSelect(c.env, 'staff_backoffice', { select: colonnes + ',role', order: 'nom.asc' })
    .catch(() => supabaseSelect(c.env, 'staff_backoffice', { select: colonnes, order: 'nom.asc' }));
  return c.json({ staff });
});

const staffPatchSchema = z.object({
  nom: z.string().min(1).max(100).optional(), actif: z.boolean().optional(),
  role: z.enum(['admin', 'assistant']).optional(),
});

app.patch('/staff/:id', exigerAdmin, async (c) => {
  const body = staffPatchSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  if (Object.keys(body.data).length === 0) return c.json({ erreur: 'Aucun champ à mettre à jour' }, 400);
  // Jamais se retirer soi-même le rôle admin : sinon plus personne ne pourrait le rendre.
  if (body.data.role === 'assistant' && c.req.param('id') === c.get('staff_id')) {
    return c.json({ erreur: 'Impossible de te retirer à toi-même le rôle administrateur.' }, 400);
  }
  const maj = await supabaseUpdate(c.env, 'staff_backoffice', body.data, { id: `eq.${c.req.param('id')}` });
  if (!maj.length) return c.json({ erreur: 'Compte introuvable' }, 404);
  if (body.data.actif !== undefined) {
    await journaliser(c.env, c.get('staff_id'), 'compte_staff_modifie', `${maj[0].email} → ${body.data.actif ? 'actif' : 'désactivé'}`);
  }
  if (body.data.role) {
    await journaliser(c.env, c.get('staff_id'), 'compte_staff_role', `${maj[0].email} → ${body.data.role}`);
  }
  return c.json({ ok: true });
});

// POST /staff/:id/reinitialiser-mdp — génère un nouveau mot de passe provisoire, renvoyé UNE
// FOIS dans la réponse (jamais loggé, jamais emailé automatiquement) : à communiquer soi-même
// à la personne concernée par un canal de son choix.
app.post('/staff/:id/reinitialiser-mdp', exigerAdmin, async (c) => {
  const id = c.req.param('id');
  const [staff] = await supabaseSelect(c.env, 'staff_backoffice', { select: 'id,email', id: `eq.${id}` });
  if (!staff) return c.json({ erreur: 'Compte introuvable' }, 404);

  const motDePasse = genererMotDePasseTemporaire();
  await supabaseUpdate(c.env, 'staff_backoffice', { password_hash: await hasherMotDePasse(motDePasse) }, { id: `eq.${id}` });
  await journaliser(c.env, c.get('staff_id'), 'compte_staff_mdp_reinitialise', staff.email);
  return c.json({ ok: true, email: staff.email, mot_de_passe: motDePasse });
});

// GET /journal-activite — les 100 dernières actions à fort impact (voir journaliser() dans
// ../db.ts et migration 043). Résout le nom du staff pour l'affichage (petit volume, pas besoin
// d'un join PostgREST).
app.get('/journal-activite', async (c) => {
  const entrees = await supabaseSelect(c.env, 'journal_activite', {
    select: 'id,staff_id,action,details,created_at', order: 'created_at.desc', limit: '100',
  });
  const staffIds = [...new Set(entrees.map((e: any) => e.staff_id).filter(Boolean))];
  const noms = new Map<string, string>();
  if (staffIds.length) {
    const staff = await supabaseSelect(c.env, 'staff_backoffice', { select: 'id,nom', id: `in.(${staffIds.join(',')})` });
    for (const s of staff) noms.set(s.id, s.nom);
  }
  return c.json({
    entrees: entrees.map((e: any) => ({ ...e, staff_nom: e.staff_id ? (noms.get(e.staff_id) || '—') : 'système' })),
  });
});

export default app;
