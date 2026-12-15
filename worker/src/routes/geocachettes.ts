// worker/src/routes/geocachettes.ts
// Géocachettes dans SA commune (lot 1, migration 138) : la carte, la fiche et son registre, trouver,
// signaler, créer (validée par la mairie, ou par Plateforme-Agora en espace citoyen), l'étiquette à
// imprimer, et la gestion par la mairie. Brouillons (migration 140) : préparés au chaud, position
// relevée sur place, envoyés de n'importe où ; visibles de leur seul auteur. Monté derrière l'onglet « Explorer » (chasse_tresor) ; le
// commune_id vient TOUJOURS du jeton. Les autres communes et les Explorateurs passent par
// routes/jeux_ailleurs.ts ; la logique commune est dans lib/geocachettes.ts.
import { Hono } from 'hono';
import { jwtMiddleware } from '../middleware/jwt';
import { z } from 'zod';
import { supabaseSelect, supabaseInsert, supabaseCount, supabaseUpdate, supabaseDelete } from '../db';
import { uploaderFichier, deleteObject } from '../storage';
import { estGestionnaire } from '../lib/permissions';
import { photoSuspecte } from '../lib/moderation-image';
import { distanceMetres } from '../lib/geo';
import { envoyerNotificationAUtilisateurs, utilisateursAbonnesA } from '../lib/push';
import { genererQrSvgUrl } from '../lib/qr-url';
import { badgePremierDuVillage } from '../lib/eveil-village';
import { nomPublic, COLONNES_NOM_PUBLIC } from '../lib/nom-public';
import {
  COLONNES_JOUEUR, COLONNES_GESTION, MOTIFS_REFUS_GEOCACHETTE, DISTANCE_MIN_ENTRE_CACHETTES_M, MAX_EN_ATTENTE_PAR_PERSONNE,
  MAX_CREATIONS_PAR_SEMAINE, MAX_BROUILLONS_PAR_PERSONNE, COLONNES_BROUILLON, RAYON_GEOCACHETTE_M, creationSchema, brouillonSchema, epingleTropLoin, decisionSchema, etatSchema, signalementSchema, trouverSchema,
  genererCodeCachette, etatTrouvailles, projeterCachette, ficheCachette, trouverCachette, signalerCachette,
  deciderCachette, changerEtatCachette, collectionGeocachettes, statsCachette, statsCommuneGeocachettes,
} from '../lib/geocachettes';
import {
  COLONNES_OBJET, COLONNES_OBJET_GESTION, MAX_SIGNALEMENTS_OBJETS_JOUR, JOURS_AVANT_PERDU,
  creationObjetSchema, prendreObjetSchema, deposerObjetSchema, etatObjetSchema,
  creerObjet, prendreObjet, deposerObjet, signalerObjet, changerEtatObjet, ficheObjet, sacEtObjets, objetsDansCachettes, objetsARevoir,
  peutSupprimerObjet, supprimerObjet,
} from '../lib/geocachettes-objets';

const app = new Hono();
app.use('*', jwtMiddleware);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function lireCachette(env: any, commune_id: string, id: string, colonnes = COLONNES_GESTION) {
  if (!UUID.test(id)) return null;
  const [c] = await supabaseSelect(env, 'geocachettes', { select: colonnes, id: `eq.${id}`, commune_id: `eq.${commune_id}` });
  return c ?? null;
}

// Ce que la personne qui a caché la boîte voit de SES cachettes : tout, code compris (étiquette).
function projeterMaCachette(c: any, nb: Map<string, number>) {
  return {
    id: c.id, nom: c.nom, badge_emoji: c.badge_emoji, statut: c.statut, validation: c.validation,
    motif_refus: c.motif_refus ? MOTIFS_REFUS_GEOCACHETTE[c.motif_refus] ?? c.motif_refus : null,
    lat: c.lat == null ? null : Number(c.lat), lng: c.lng == null ? null : Number(c.lng), created_at: c.created_at,
    updated_at: c.updated_at, nb_trouveurs: nb.get(c.id) ?? 0,
  };
}

// GET / — la carte du village : cachettes actives, les miennes (tous états), ma collection, et pour
// la mairie le nombre de cachettes qui attendent une décision.
app.get('/', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const role = c.get('role');
  const [actives, miennes, collection, aTraiter] = await Promise.all([
    supabaseSelect(c.env, 'geocachettes', { select: COLONNES_JOUEUR, commune_id: `eq.${commune_id}`, statut: 'eq.active', order: 'created_at.desc', limit: '500' }),
    supabaseSelect(c.env, 'geocachettes', {
      select: COLONNES_GESTION, commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, statut: 'neq.archivee', order: 'created_at.desc',
    }),
    collectionGeocachettes(c.env, user_id),
    estGestionnaire(role)
      ? Promise.all([
        supabaseCount(c.env, 'geocachettes', { commune_id: `eq.${commune_id}`, statut: 'in.(en_attente,masquee,pause)' }),
        supabaseCount(c.env, 'geocachettes_objets', { commune_id: `eq.${commune_id}`, statut: 'eq.masque' }),
      ]).then(([cachettes, objets]) => cachettes + objets)
      : Promise.resolve(0),
  ]);
  const [etat, objets, dansLesBoites] = await Promise.all([
    etatTrouvailles(c.env, [...actives, ...miennes].map((x: any) => x.id), user_id),
    sacEtObjets(c.env, commune_id, user_id),
    objetsDansCachettes(c.env, actives.map((x: any) => x.id)),
  ]);
  const nbObjets = new Map<string, number>();
  for (const o of dansLesBoites) nbObjets.set(o.geocachette_id, (nbObjets.get(o.geocachette_id) ?? 0) + 1);
  return c.json({
    cachettes: actives.map((x: any) => ({ ...projeterCachette(x, user_id, etat), nb_objets: nbObjets.get(x.id) ?? 0 })),
    sac: objets.sac,
    mes_objets: objets.mes_objets,
    mes_cachettes: miennes.map((x: any) => projeterMaCachette(x, etat.nb)),
    collection,
    a_traiter: aTraiter,
    rayon_metres: RAYON_GEOCACHETTE_M,
  });
});

// POST /upload — photo du lieu (facultative). Filtrée comme toutes les photos d'habitants.
app.post('/upload', async (c) => {
  const commune_id = c.get('commune_id');
  const contentType = c.req.header('Content-Type') || '';
  if (!/^image\/(jpeg|png|webp)$/.test(contentType)) {
    return c.json({ erreur: 'Type de fichier non autorisé (jpeg/png/webp uniquement)' }, 400);
  }
  const donnees = await c.req.arrayBuffer();
  if (donnees.byteLength > 8 * 1024 * 1024) return c.json({ erreur: 'Image trop lourde (max 8 Mo)' }, 400);
  if (await photoSuspecte(c.env, commune_id, donnees, contentType)) {
    return c.json({ erreur: 'Cette photo ne respecte pas nos règles de contenu et n\'a pas été acceptée.' }, 422);
  }
  const key = `${commune_id}/geocachettes/${crypto.randomUUID()}.${contentType.split('/')[1]}`;
  const url = await uploaderFichier(c.env, key, donnees, contentType);
  return c.json({ key, url });
});

// ── Créer : brouillon, ou envoi (création directe sur place, ou brouillon qu'on envoie) ──

const premierePasse = (corps: any) => (corps && typeof corps === 'object' ? corps : null);
const drapeauxSchema = z.object({ brouillon: z.boolean().optional(), envoyer: z.boolean().optional() });

function erreurDeSchema(c: any, erreur: z.ZodError) {
  const premier = erreur.issues[0];
  return c.json({ erreur: premier?.message ?? 'Formulaire incomplet', champ: premier?.path?.[0] ?? null }, 400);
}

// La photo envoyée doit venir de /upload de cette commune (jamais une clé d'ailleurs).
const photoDeLaCommune = (cle: string | null | undefined, commune_id: string) => !cle || cle.startsWith(`${commune_id}/geocachettes/`);

// Colonnes photo à écrire : undefined = on garde, null = on retire, texte = nouvelle photo. Renvoie
// aussi l'ancienne clé R2 à effacer quand la photo change ou disparaît.
function champsPhoto(env: any, d: any, existant: any | null) {
  if (d.photo_r2_key === undefined) {
    return { champs: existant?.photo_r2_key ? { photo_description: d.photo_description ?? existant.photo_description ?? null } : {}, aEffacer: null };
  }
  const aEffacer = existant?.photo_r2_key && existant.photo_r2_key !== d.photo_r2_key ? existant.photo_r2_key : null;
  if (!d.photo_r2_key) return { champs: { photo_r2_key: null, photo_url: null, photo_description: null }, aEffacer };
  return { champs: { photo_r2_key: d.photo_r2_key, photo_url: `${env.R2_PUBLIC_BASE}/${d.photo_r2_key}`, photo_description: d.photo_description ?? null }, aEffacer };
}

function effacerPhotoPlusTard(c: any, cle: string | null) {
  if (!cle) return;
  const tache = deleteObject(c.env, cle).catch((err) => console.warn('Géocachette : photo', err));
  try { c.executionCtx.waitUntil(tache); } catch { /* tests */ }
}

// Point relevé : celui envoyé, sinon celui déjà dans le brouillon, sinon l'épingle (ancienne appli).
function pointReleve(d: any, existant: any | null) {
  if (d.releve_lat != null && d.releve_lng != null) return { releve_lat: d.releve_lat, releve_lng: d.releve_lng };
  if (existant?.releve_lat != null && existant?.releve_lng != null) return { releve_lat: Number(existant.releve_lat), releve_lng: Number(existant.releve_lng) };
  if (d.lat != null && d.lng != null) return { releve_lat: d.lat, releve_lng: d.lng };
  return { releve_lat: null, releve_lng: null };
}

// Contrôles d'un ENVOI (plafonds, 50 m d'une autre cachette, épingle) puis colonnes à écrire.
// Celle d'un gestionnaire est publiée aussitôt ; celle d'un habitant attend la mairie (espace
// officiel) ou Plateforme-Agora (espace citoyen, sans mairie équipée).
async function preparerEnvoi(c: any, d: any, existant: any | null): Promise<{ reponse: Response } | { ligne: any; gestionnaire: boolean; aEffacer: string | null }> {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const gestionnaire = estGestionnaire(c.get('role'));
  const releve = pointReleve(d, existant);
  const tropLoin = epingleTropLoin(d.lat, d.lng, releve.releve_lat, releve.releve_lng);
  if (tropLoin) return { reponse: c.json({ erreur: tropLoin, champ: 'position' }, 400) };

  const ilYa7Jours = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const [[commune], voisines, enAttente, recentes] = await Promise.all([
    supabaseSelect(c.env, 'communes', { select: 'espace_officiel', id: `eq.${commune_id}` }),
    supabaseSelect(c.env, 'geocachettes', { select: 'id,nom,lat,lng', commune_id: `eq.${commune_id}`, statut: 'in.(active,pause,en_attente)', limit: '1000' }),
    supabaseCount(c.env, 'geocachettes', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, statut: 'eq.en_attente' }),
    // Les brouillons ne comptent pas : seuls les envois de la semaine (created_at = date d'envoi).
    supabaseCount(c.env, 'geocachettes', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, statut: 'neq.brouillon', created_at: `gte.${ilYa7Jours}` }),
  ]);
  if (!gestionnaire && enAttente >= MAX_EN_ATTENTE_PAR_PERSONNE) {
    return { reponse: c.json({ erreur: `Vous avez déjà ${enAttente} cachettes en attente de validation : attendez la réponse avant d'en envoyer d'autres.` }, 429) };
  }
  if (!gestionnaire && recentes >= MAX_CREATIONS_PAR_SEMAINE) {
    return { reponse: c.json({ erreur: `${MAX_CREATIONS_PAR_SEMAINE} cachettes en 7 jours au plus : laissez aux autres le plaisir d'en cacher !` }, 429) };
  }
  const tropProche = voisines.find((v: any) => distanceMetres(d.lat, d.lng, Number(v.lat), Number(v.lng)) < DISTANCE_MIN_ENTRE_CACHETTES_M);
  if (tropProche) {
    return { reponse: c.json({ erreur: `Trop près de la cachette « ${tropProche.nom} » : éloignez-vous d'au moins ${DISTANCE_MIN_ENTRE_CACHETTES_M} m.`, champ: 'position' }, 409) };
  }
  const maintenant = new Date().toISOString();
  const photo = champsPhoto(c.env, d, existant);
  return {
    gestionnaire,
    aEffacer: photo.aEffacer,
    ligne: {
      nom: d.nom, histoire: d.histoire, indice: d.indice, taille: d.taille, difficulte: d.difficulte,
      en_famille: d.en_famille, accessible: d.accessible, courte: d.courte, badge_emoji: d.badge_emoji,
      lat: d.lat, lng: d.lng, ...releve, precision_metres: d.precision_metres ?? existant?.precision_metres ?? null,
      ...photo.champs,
      statut: gestionnaire ? 'active' : 'en_attente',
      validation: gestionnaire || commune?.espace_officiel !== false ? 'mairie' : 'plateforme',
      decide_le: gestionnaire ? maintenant : null,
      engagement_le: maintenant,
      created_at: maintenant, // date de proposition vue par la mairie (celle de l'envoi pour un brouillon)
      updated_at: maintenant,
    },
  };
}

// Après un envoi : prévenir (habitants abonnés ou mairie) et badge « premier du village ».
async function apresEnvoi(c: any, cachette: any, gestionnaire: boolean) {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  let nouveaux_badges: string[] = [];
  if (gestionnaire) {
    const tache = deciderApresPublicationDirecte(c.env, cachette).catch((err) => console.warn('Géocachette : publication', err));
    try { c.executionCtx.waitUntil(tache); } catch { /* tests */ }
    const premier = await badgePremierDuVillage(c.env, commune_id, user_id, 'geocachettes', { statut: 'eq.active' });
    if (premier) nouveaux_badges = [premier];
  } else if (cachette.validation === 'mairie') {
    const tache = prevenirLaMairie(c.env, commune_id, user_id, cachette).catch((err) => console.warn('Géocachette : mairie', err));
    try { c.executionCtx.waitUntil(tache); } catch { /* tests */ }
  }
  return nouveaux_badges;
}

// Code unique : une collision (1 chance sur un milliard par cachette) relance un tirage.
async function insererAvecCode(env: any, ligne: any) {
  let cachette: any = null;
  for (let essai = 0; essai < 3 && !cachette; essai++) {
    try { [cachette] = await supabaseInsert(env, 'geocachettes', { ...ligne, code: genererCodeCachette() }); } catch (err) { if (essai === 2) throw err; }
  }
  return cachette;
}

// POST / — cacher une boîte : { brouillon: true } l'enregistre en brouillon (seul le nom est exigé),
// sinon c'est un envoi complet, sur place.
app.post('/', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const brut = premierePasse(await c.req.json().catch(() => null));
  const drapeaux = drapeauxSchema.safeParse(brut ?? {});
  const enBrouillon = drapeaux.success && drapeaux.data.brouillon === true;
  const corps = (enBrouillon ? brouillonSchema : creationSchema).safeParse(brut);
  if (!corps.success) return erreurDeSchema(c, corps.error);
  const d: any = corps.data;
  if (!photoDeLaCommune(d.photo_r2_key, commune_id)) return c.json({ erreur: 'Photo invalide : renvoyez-la.' }, 400);

  if (enBrouillon) {
    const nb = await supabaseCount(c.env, 'geocachettes', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, statut: 'eq.brouillon' });
    if (nb >= MAX_BROUILLONS_PAR_PERSONNE) {
      return c.json({ erreur: `${MAX_BROUILLONS_PAR_PERSONNE} brouillons au plus : envoyez ou supprimez-en un avant d'en commencer un autre.` }, 429);
    }
    const releve = pointReleve(d, null);
    const tropLoin = epingleTropLoin(d.lat, d.lng, releve.releve_lat, releve.releve_lng);
    if (tropLoin) return c.json({ erreur: tropLoin, champ: 'position' }, 400);
    const [commune] = await supabaseSelect(c.env, 'communes', { select: 'espace_officiel', id: `eq.${commune_id}` });
    const cachette = await insererAvecCode(c.env, {
      commune_id, user_id, nom: d.nom, histoire: d.histoire, indice: d.indice, taille: d.taille, difficulte: d.difficulte,
      en_famille: d.en_famille, accessible: d.accessible, courte: d.courte, badge_emoji: d.badge_emoji,
      lat: d.lat ?? null, lng: d.lng ?? null, ...releve, precision_metres: d.precision_metres ?? null,
      ...champsPhoto(c.env, d, null).champs,
      statut: 'brouillon', validation: estGestionnaire(c.get('role')) || commune?.espace_officiel !== false ? 'mairie' : 'plateforme',
      engagement_le: null,
    });
    return c.json({ ok: true, id: cachette.id, statut: 'brouillon' }, 201);
  }

  const envoi = await preparerEnvoi(c, d, null);
  if ('reponse' in envoi) return envoi.reponse;
  const cachette = await insererAvecCode(c.env, { commune_id, user_id, ...envoi.ligne });
  const nouveaux_badges = await apresEnvoi(c, cachette, envoi.gestionnaire);
  return c.json({ ok: true, id: cachette.id, statut: cachette.statut, validation: cachette.validation, nouveaux_badges }, 201);
});

// Un brouillon de la personne connectée (jamais celui d'un autre, même pour la mairie).
async function lireMonBrouillon(c: any) {
  const b = await lireCachette(c.env, c.get('commune_id'), c.req.param('id'), COLONNES_BROUILLON);
  return b && b.statut === 'brouillon' && b.user_id === c.get('user_id') ? b : null;
}

// GET /:id/brouillon — de quoi reprendre le formulaire.
app.get('/:id/brouillon', async (c) => {
  const b = await lireMonBrouillon(c);
  if (!b) return c.json({ erreur: 'Brouillon introuvable' }, 404);
  const n = (x: any) => (x == null ? null : Number(x));
  return c.json({
    id: b.id, nom: b.nom, histoire: b.histoire, indice: b.indice, taille: b.taille, difficulte: b.difficulte,
    en_famille: b.en_famille, accessible: b.accessible, courte: b.courte, badge_emoji: b.badge_emoji,
    lat: n(b.lat), lng: n(b.lng), releve_lat: n(b.releve_lat), releve_lng: n(b.releve_lng), precision_metres: b.precision_metres,
    photo_url: b.photo_url, photo_description: b.photo_description, updated_at: b.updated_at,
  });
});

// PUT /:id/brouillon — enregistrer le brouillon, ou { envoyer: true } pour l'envoyer (tout est exigé).
app.put('/:id/brouillon', async (c) => {
  const commune_id = c.get('commune_id');
  const existant = await lireMonBrouillon(c);
  if (!existant) return c.json({ erreur: 'Brouillon introuvable' }, 404);
  const brut = premierePasse(await c.req.json().catch(() => null));
  const drapeaux = drapeauxSchema.safeParse(brut ?? {});
  const envoyer = drapeaux.success && drapeaux.data.envoyer === true;
  const corps = (envoyer ? creationSchema : brouillonSchema).safeParse(brut);
  if (!corps.success) return erreurDeSchema(c, corps.error);
  const d: any = corps.data;
  if (!photoDeLaCommune(d.photo_r2_key, commune_id)) return c.json({ erreur: 'Photo invalide : renvoyez-la.' }, 400);
  const filtre = { id: `eq.${existant.id}`, commune_id: `eq.${commune_id}`, user_id: `eq.${existant.user_id}`, statut: 'eq.brouillon' };

  if (envoyer) {
    const envoi = await preparerEnvoi(c, d, existant);
    if ('reponse' in envoi) return envoi.reponse;
    const [cachette] = await supabaseUpdate(c.env, 'geocachettes', envoi.ligne, filtre);
    if (!cachette) return c.json({ erreur: 'Ce brouillon a déjà été envoyé.' }, 409);
    effacerPhotoPlusTard(c, envoi.aEffacer);
    const nouveaux_badges = await apresEnvoi(c, cachette, envoi.gestionnaire);
    return c.json({ ok: true, id: cachette.id, statut: cachette.statut, validation: cachette.validation, nouveaux_badges });
  }

  const releve = d.lat != null ? pointReleve(d, existant) : {};
  const tropLoin = d.lat != null ? epingleTropLoin(d.lat, d.lng, (releve as any).releve_lat, (releve as any).releve_lng) : null;
  if (tropLoin) return c.json({ erreur: tropLoin, champ: 'position' }, 400);
  const photo = champsPhoto(c.env, d, existant);
  const [maj] = await supabaseUpdate(c.env, 'geocachettes', {
    nom: d.nom, histoire: d.histoire, indice: d.indice, taille: d.taille, difficulte: d.difficulte,
    en_famille: d.en_famille, accessible: d.accessible, courte: d.courte, badge_emoji: d.badge_emoji,
    ...(d.lat != null ? { lat: d.lat, lng: d.lng, ...releve, precision_metres: d.precision_metres ?? existant.precision_metres ?? null } : {}),
    ...photo.champs,
    updated_at: new Date().toISOString(),
  }, filtre);
  if (!maj) return c.json({ erreur: 'Ce brouillon a déjà été envoyé.' }, 409);
  effacerPhotoPlusTard(c, photo.aEffacer);
  return c.json({ ok: true, id: maj.id, statut: 'brouillon' });
});

// DELETE /:id/brouillon — supprimer son brouillon (et sa photo). Une cachette envoyée, elle, ne
// se supprime jamais : on l'archive (le registre des trouveurs y est rattaché).
app.delete('/:id/brouillon', async (c) => {
  const existant = await lireMonBrouillon(c);
  if (!existant) return c.json({ erreur: 'Brouillon introuvable' }, 404);
  await supabaseDelete(c.env, 'geocachettes', {
    id: `eq.${existant.id}`, commune_id: `eq.${c.get('commune_id')}`, user_id: `eq.${existant.user_id}`, statut: 'eq.brouillon',
  });
  effacerPhotoPlusTard(c, existant.photo_r2_key);
  return c.json({ ok: true });
});

// Publiée d'emblée par la mairie : on prévient les habitants abonnés, comme une validation.
async function deciderApresPublicationDirecte(env: any, cachette: any) {
  const abonnes = await utilisateursAbonnesA(env, cachette.commune_id, 'notif_chasses');
  await envoyerNotificationAUtilisateurs(env, cachette.commune_id, abonnes.filter((id: string) => id !== cachette.user_id),
    '📦 Nouvelle géocachette à trouver', `« ${cachette.nom} » vous attend quelque part dans le village.`,
    `/index.html?onglet=chasse-tresor&type=geocachette&id=${cachette.id}`);
}

async function prevenirLaMairie(env: any, commune_id: string, user_id: string, cachette: any) {
  const gestionnaires = await supabaseSelect(env, 'users', {
    select: 'id', commune_id: `eq.${commune_id}`, role: 'in.(admin,elu,maire,superadmin)', compte_supprime_le: 'is.null',
  });
  const ids = gestionnaires.map((g: any) => g.id).filter((id: string) => id !== user_id);
  await envoyerNotificationAUtilisateurs(env, commune_id, ids, '📦 Une géocachette attend votre accord',
    `« ${cachette.nom} » : à publier ou refuser dans Modération.`, '/index.html?onglet=moderation');
}

// GET /gestion — la file de la mairie : en attente, masquées (signalées « inadaptée »), en pause.
// Déclarée AVANT /:id.
app.get('/gestion', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé à la mairie' }, 403);
  const commune_id = c.get('commune_id');
  const cachettes = await supabaseSelect(c.env, 'geocachettes', {
    select: COLONNES_GESTION, commune_id: `eq.${commune_id}`, statut: 'in.(en_attente,masquee,pause)', order: 'created_at.asc', limit: '200',
  });
  const ids = cachettes.map((x: any) => x.id);
  const [signalements, auteurs] = await Promise.all([
    ids.length ? supabaseSelect(c.env, 'geocachettes_signalements', { select: 'geocachette_id,type', commune_id: `eq.${commune_id}`, geocachette_id: `in.(${ids.join(',')})` }) : [],
    cachettes.length ? supabaseSelect(c.env, 'users', { select: COLONNES_NOM_PUBLIC, commune_id: `eq.${commune_id}`, id: `in.(${[...new Set(cachettes.map((x: any) => x.user_id))].join(',')})` }) : [],
  ]);
  const nomAuteur = new Map(auteurs.map((u: any) => { const n = nomPublic(u); return [u.id, [n.prenom, n.nom].filter(Boolean).join(' ')]; }));
  // Objets voyageurs créés ici et signalés (masqués en attendant la revue, règle 4).
  const objetsMasques = await supabaseSelect(c.env, 'geocachettes_objets', { select: COLONNES_OBJET, commune_id: `eq.${commune_id}`, statut: 'eq.masque', order: 'updated_at.asc', limit: '100' });
  return c.json({
    objets: await objetsARevoir(c.env, objetsMasques),
    motifs: MOTIFS_REFUS_GEOCACHETTE,
    cachettes: cachettes.map((x: any) => {
      const siens = signalements.filter((s: any) => s.geocachette_id === x.id);
      return {
        id: x.id, nom: x.nom, histoire: x.histoire, indice: x.indice, badge_emoji: x.badge_emoji, taille: x.taille, difficulte: x.difficulte,
        lat: Number(x.lat), lng: Number(x.lng), precision_metres: x.precision_metres, photo_url: x.photo_url, photo_description: x.photo_description,
        statut: x.statut, validation: x.validation, created_at: x.created_at, cachee_par: nomAuteur.get(x.user_id) ?? 'Un habitant',
        signalements: { inadaptee: siens.filter((s: any) => s.type === 'inadaptee').length, disparue: siens.filter((s: any) => s.type === 'disparue').length, abimee: siens.filter((s: any) => s.type === 'abimee').length },
      };
    }),
  });
});

// GET /stats — les chiffres du village pour la mairie (lot 3) : des totaux, jamais un nom de joueur.
// Déclarée AVANT /:id.
app.get('/stats', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé à la mairie' }, 403);
  return c.json(await statsCommuneGeocachettes(c.env, c.get('commune_id')));
});

// ── Objets voyageurs (lot 4, migration 139) — déclarés AVANT /:id ──
// Ici : ce qui se passe dans SA commune (créer, étiquette, gérer ; prendre ou déposer dans une boîte
// d'ici ; fiche d'un objet d'ici, de son sac ou d'une boîte d'ici). Ailleurs : routes/jeux_ailleurs.ts ;
// le serveur renvoie { autre_commune } ou { ailleurs: true } pour que l'appli frappe à la bonne porte.

async function lireObjet(env: any, id: string, colonnes = COLONNES_OBJET) {
  if (!UUID.test(id)) return null;
  const [o] = await supabaseSelect(env, 'geocachettes_objets', { select: colonnes, id: `eq.${id}` });
  return o ?? null;
}

// Un objet « d'ici » : créé dans la commune, dans le sac du lecteur, ou dans une boîte de la commune.
async function objetDIci(env: any, o: any, commune_id: string, user_id: string) {
  if (o.commune_id === commune_id || o.porteur_id === user_id) return true;
  if (o.statut !== 'dans_cachette' || !o.geocachette_id) return false;
  return (await supabaseCount(env, 'geocachettes', { id: `eq.${o.geocachette_id}`, commune_id: `eq.${commune_id}` })) > 0;
}

// POST /objets — { nom, mission?, emoji } : l'objet naît dans le sac de la personne (étiquette à imprimer).
app.post('/objets', async (c) => {
  const corps = creationObjetSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) {
    const premier = corps.error.issues[0];
    return c.json({ erreur: premier?.message ?? 'Formulaire incomplet', champ: premier?.path?.[0] ?? null }, 400);
  }
  return creerObjet(c, c.get('commune_id'), c.get('user_id'), corps.data);
});

// POST /objets/prendre — { code (de l'objet), lat, lng }
app.post('/objets/prendre', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const corps = prendreObjetSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: corps.error.issues[0]?.message ?? 'Code ou position manquants' }, 400);
  const [objet] = await supabaseSelect(c.env, 'geocachettes_objets', { select: COLONNES_OBJET, code: `eq.${corps.data.code}`, statut: 'in.(dans_cachette,perdu,dans_sac)' });
  if (!objet) return c.json({ erreur: 'Aucun objet voyageur avec ce code. Vérifiez les 6 caractères de son étiquette.' }, 404);
  let cachette: any = null;
  if (objet.statut === 'dans_cachette' && objet.geocachette_id) {
    [cachette] = await supabaseSelect(c.env, 'geocachettes', { select: COLONNES_JOUEUR, id: `eq.${objet.geocachette_id}` });
  }
  const communeDeLAction = cachette?.commune_id ?? objet.commune_id;
  if (objet.statut !== 'dans_sac' && communeDeLAction !== commune_id) {
    const [autre] = await supabaseSelect(c.env, 'communes', { select: 'slug', id: `eq.${communeDeLAction}` });
    return c.json({ erreur: 'Cet objet attend dans un autre village.', autre_commune: autre?.slug ?? null }, 409);
  }
  return prendreObjet(c, objet, cachette, commune_id, user_id, { lat: corps.data.lat, lng: corps.data.lng });
});

// POST /objets/:id/deposer — { code (de la CACHETTE), lat, lng } : un objet de son sac, dans une boîte d'ici.
app.post('/objets/:id/deposer', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const corps = deposerObjetSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: corps.error.issues[0]?.message ?? 'Code ou position manquants' }, 400);
  const objet = await lireObjet(c.env, c.req.param('id'));
  if (!objet || objet.porteur_id !== user_id) return c.json({ erreur: 'Cet objet n’est pas dans votre sac.' }, 404);
  const [cachette] = await supabaseSelect(c.env, 'geocachettes', { select: COLONNES_JOUEUR, code: `eq.${corps.data.code}`, statut: 'eq.active' });
  if (!cachette) return c.json({ erreur: 'Aucune géocachette active avec ce code. Vérifiez les 6 caractères de l’étiquette.' }, 404);
  if (cachette.commune_id !== commune_id) {
    const [autre] = await supabaseSelect(c.env, 'communes', { select: 'slug', id: `eq.${cachette.commune_id}` });
    return c.json({ erreur: `Cette cachette est dans un autre village.`, autre_commune: autre?.slug ?? null }, 409);
  }
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'nom', id: `eq.${commune_id}` });
  return deposerObjet(c, objet, cachette, commune_id, user_id, { lat: corps.data.lat, lng: corps.data.lng }, commune?.nom ?? '');
});

// GET /objets/:id — fiche et trajet. Masqué ou archivé : seulement la personne qui l'a créé et la mairie.
app.get('/objets/:id', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const objet = await lireObjet(c.env, c.req.param('id'));
  if (!objet) return c.json({ erreur: 'Objet introuvable' }, 404);
  const createur = objet.user_id === user_id && objet.commune_id === commune_id;
  const gestion = estGestionnaire(c.get('role')) && objet.commune_id === commune_id;
  if (['masque', 'archive'].includes(objet.statut) && !createur && !gestion) return c.json({ erreur: 'Objet introuvable' }, 404);
  if (!(await objetDIci(c.env, objet, commune_id, user_id))) return c.json({ erreur: 'Objet d’un autre village', ailleurs: true }, 409);
  const fiche = await ficheObjet(c.env, objet, user_id);
  return c.json({
    ...fiche,
    peut_imprimer: createur && !['masque', 'archive'].includes(objet.statut),
    peut_supprimer: createur && peutSupprimerObjet(objet, user_id),
    peut_gerer: gestion,
  });
});

// GET /objets/:id/etiquette — QR (adresse …/jouer?objet=CODE) + code de secours. Créateur seulement.
app.get('/objets/:id/etiquette', async (c) => {
  const commune_id = c.get('commune_id');
  const objet = await lireObjet(c.env, c.req.param('id'), COLONNES_OBJET_GESTION);
  if (!objet || objet.commune_id !== commune_id) return c.json({ erreur: 'Objet introuvable' }, 404);
  if (objet.user_id !== c.get('user_id')) return c.json({ erreur: 'Étiquette réservée à la personne qui a créé l’objet' }, 403);
  if (['masque', 'archive'].includes(objet.statut)) return c.json({ erreur: 'Cet objet n’est plus en jeu' }, 409);
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'nom,slug', id: `eq.${commune_id}` });
  const adresse = `${c.env.FRONTEND_URL || 'https://plateforme-agora.fr'}/${commune.slug}/jouer?objet=${objet.code}`;
  return c.json({ nom: objet.nom, emoji: objet.emoji, mission: objet.mission, code: objet.code, commune_nom: commune.nom, adresse, qr_svg: genererQrSvgUrl(adresse) });
});

// PATCH /objets/:id/etat — { action } : la personne qui l'a créé le dit perdu ou l'archive ; la mairie
// remet en jeu ou archive un objet signalé.
app.patch('/objets/:id/etat', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const corps = etatObjetSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: 'Action invalide' }, 400);
  const objet = await lireObjet(c.env, c.req.param('id'));
  if (!objet || objet.commune_id !== commune_id) return c.json({ erreur: 'Objet introuvable' }, 404);
  const createur = objet.user_id === user_id;
  const gestion = estGestionnaire(c.get('role'));
  const action = corps.data.action;
  if (action === 'remettre' && !gestion) return c.json({ erreur: 'Réservé à la mairie' }, 403);
  if (action === 'perdu') {
    if (!createur) return c.json({ erreur: 'Réservé à la personne qui a créé l’objet' }, 403);
    const dansUnSacOublie = objet.statut === 'dans_sac' && objet.porteur_id !== user_id && objet.pris_le
      && Date.now() - Date.parse(objet.pris_le) > JOURS_AVANT_PERDU * 86_400_000;
    if (objet.statut !== 'dans_cachette' && !dansUnSacOublie) {
      return c.json({ erreur: `Un objet dans le sac d’un joueur peut être déclaré perdu après ${JOURS_AVANT_PERDU} jours.` }, 409);
    }
  }
  if (action === 'archiver' && !createur && !gestion) return c.json({ erreur: 'Réservé à la personne qui a créé l’objet ou à la mairie' }, 403);
  const maj = await changerEtatObjet(c.env, objet, action);
  if (!maj) return c.json({ erreur: 'Action impossible dans cet état' }, 409);
  return c.json({ ok: true, statut: maj.statut });
});

// DELETE /objets/:id — la personne qui l'a créé efface un objet qui n'a encore jamais voyagé
// (créé par erreur, pour essayer). Après son premier dépôt : archiver seulement.
app.delete('/objets/:id', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const objet = await lireObjet(c.env, c.req.param('id'));
  if (!objet || objet.commune_id !== commune_id) return c.json({ erreur: 'Objet introuvable' }, 404);
  if (objet.user_id !== user_id) return c.json({ erreur: 'Réservé à la personne qui a créé l’objet' }, 403);
  if (!peutSupprimerObjet(objet, user_id)) {
    return c.json({ erreur: 'Cet objet a déjà voyagé : son trajet compte aussi pour d’autres joueurs. Archivez-le plutôt.' }, 409);
  }
  if (!(await supprimerObjet(c.env, objet, user_id))) return c.json({ erreur: 'Cet objet vient de bouger : rechargez la page.' }, 409);
  return c.json({ ok: true });
});

// POST /objets/:id/signaler — nom ou mission inadaptés : masqué aussitôt (règle 4).
app.post('/objets/:id/signaler', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const objet = await lireObjet(c.env, c.req.param('id'));
  if (!objet || !['dans_sac', 'dans_cachette', 'perdu'].includes(objet.statut)) return c.json({ erreur: 'Objet introuvable' }, 404);
  if (!(await objetDIci(c.env, objet, commune_id, user_id))) return c.json({ erreur: 'Objet d’un autre village', ailleurs: true }, 409);
  const duJour = await supabaseCount(c.env, 'geocachettes_objets_signalements', { user_id: `eq.${user_id}`, created_at: `gte.${new Date(Date.now() - 86_400_000).toISOString()}` });
  if (duJour >= MAX_SIGNALEMENTS_OBJETS_JOUR) return c.json({ erreur: 'Vous avez déjà fait 3 signalements aujourd’hui : la mairie les examine.' }, 429);
  return signalerObjet(c, objet, commune_id, user_id);
});

// POST /trouver — { code, lat, lng } : le code de l'étiquette (QR ou à la main) + la position.
app.post('/trouver', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const corps = trouverSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: corps.error.issues[0]?.message ?? 'Code ou position manquants' }, 400);
  const [cachette] = await supabaseSelect(c.env, 'geocachettes', { select: COLONNES_JOUEUR, code: `eq.${corps.data.code}`, statut: 'eq.active' });
  if (!cachette) return c.json({ erreur: 'Aucune géocachette active avec ce code. Vérifiez les 6 caractères de l’étiquette.' }, 404);
  if (cachette.commune_id !== commune_id) {
    // Boîte d'un autre village : on renvoie vers la bonne porte (jeux ailleurs), sans rien valider ici.
    const [autre] = await supabaseSelect(c.env, 'communes', { select: 'slug,nom', id: `eq.${cachette.commune_id}` });
    return c.json({ erreur: `Cette cachette est à ${autre?.nom ?? 'un autre village'}.`, autre_commune: autre?.slug ?? null }, 409);
  }
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'nom', id: `eq.${commune_id}` });
  return trouverCachette(c, cachette, commune_id, user_id, { lat: corps.data.lat, lng: corps.data.lng }, commune?.nom ?? '');
});

// GET /:id — fiche et registre. Une cachette non active n'est visible que de son auteur et de la mairie.
app.get('/:id', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const cachette = await lireCachette(c.env, commune_id, c.req.param('id'));
  if (!cachette) return c.json({ erreur: 'Géocachette introuvable' }, 404);
  const proprio = cachette.user_id === user_id;
  const gestion = estGestionnaire(c.get('role'));
  if (cachette.statut !== 'active' && !proprio && !gestion) return c.json({ erreur: 'Géocachette introuvable' }, 404);
  if (cachette.statut === 'brouillon' && !proprio) return c.json({ erreur: 'Géocachette introuvable' }, 404);
  // Statistiques (lot 3) : seulement pour la personne qui l'a cachée et la mairie, une fois la boîte
  // passée en ligne (avant, il n'y a rien à compter).
  const avecStats = (proprio || gestion) && ['active', 'pause', 'masquee', 'archivee'].includes(cachette.statut);
  const [fiche, mesSignalements, stats, objets] = await Promise.all([
    ficheCachette(c.env, cachette, user_id),
    supabaseSelect(c.env, 'geocachettes_signalements', { select: 'type', geocachette_id: `eq.${cachette.id}`, user_id: `eq.${user_id}` }),
    avecStats ? statsCachette(c.env, cachette) : Promise.resolve(null),
    cachette.statut === 'active' ? objetsDansCachettes(c.env, [cachette.id]) : Promise.resolve([]),
  ]);
  return c.json({
    ...fiche,
    mes_signalements: mesSignalements.map((s: any) => s.type),
    objets: objets.map((o: any) => ({ id: o.id, nom: o.nom, emoji: o.emoji, mission: o.mission })),
    peut_imprimer: (proprio || gestion) && ['active', 'pause'].includes(cachette.statut),
    peut_gerer: gestion,
    ...(stats ? { stats: { ...stats, total: fiche.registre.total, derniere: fiche.registre.derniers[0]?.date ?? null } } : {}),
    ...(proprio ? { validation: cachette.validation, motif_refus: cachette.motif_refus ? MOTIFS_REFUS_GEOCACHETTE[cachette.motif_refus] : null } : {}),
  });
});

// POST /:id/signaler — { type: inadaptee | disparue | abimee }
app.post('/:id/signaler', async (c) => {
  const commune_id = c.get('commune_id');
  const corps = signalementSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: 'Type de signalement invalide' }, 400);
  const cachette = await lireCachette(c.env, commune_id, c.req.param('id'), COLONNES_JOUEUR);
  if (!cachette || cachette.statut !== 'active') return c.json({ erreur: 'Géocachette introuvable' }, 404);
  return signalerCachette(c, cachette, commune_id, c.get('user_id'), corps.data.type);
});

// PATCH /:id/decision — la mairie publie ou refuse (motif de la liste fermée).
app.patch('/:id/decision', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé à la mairie' }, 403);
  const corps = decisionSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: corps.error.issues[0]?.message ?? 'Décision invalide' }, 400);
  const cachette = await lireCachette(c.env, c.get('commune_id'), c.req.param('id'));
  if (!cachette || cachette.statut !== 'en_attente') return c.json({ erreur: 'Cette cachette n’attend plus de décision' }, 404);
  const maj = await deciderCachette(c.env, cachette, corps.data.decision as 'publier' | 'refuser', corps.data.motif);
  if (!maj) return c.json({ erreur: 'Cette cachette n’attend plus de décision' }, 409);
  return c.json({ ok: true, statut: maj.statut });
});

// PATCH /:id/etat — { action: remettre | archiver }. La mairie : tout. L'auteur : remettre en ligne
// une cachette EN PAUSE (il est allé voir), archiver la sienne ; jamais rétablir une cachette masquée.
app.patch('/:id/etat', async (c) => {
  const corps = etatSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: 'Action invalide' }, 400);
  const cachette = await lireCachette(c.env, c.get('commune_id'), c.req.param('id'));
  if (!cachette || cachette.statut === 'brouillon') return c.json({ erreur: 'Géocachette introuvable' }, 404);
  const gestion = estGestionnaire(c.get('role'));
  const proprio = cachette.user_id === c.get('user_id');
  const action = corps.data.action;
  const autorise = gestion || (proprio && (action === 'archiver' ? cachette.statut !== 'masquee' : cachette.statut === 'pause'));
  if (!autorise) return c.json({ erreur: 'Action réservée à la mairie' }, 403);
  const maj = await changerEtatCachette(c.env, cachette, action);
  if (!maj) return c.json({ erreur: 'Rien à changer pour cette cachette' }, 409);
  return c.json({ ok: true, statut: maj.statut });
});

// GET /:id/etiquette — de quoi imprimer l'étiquette : QR (adresse /<village>/jouer?cachette=CODE, que
// l'appareil photo de n'importe quel téléphone ouvre) + code de secours. Auteur ou mairie seulement.
app.get('/:id/etiquette', async (c) => {
  const commune_id = c.get('commune_id');
  const cachette = await lireCachette(c.env, commune_id, c.req.param('id'));
  if (!cachette) return c.json({ erreur: 'Géocachette introuvable' }, 404);
  if (cachette.user_id !== c.get('user_id') && !estGestionnaire(c.get('role'))) return c.json({ erreur: 'Étiquette réservée à la personne qui a caché la boîte' }, 403);
  if (!['active', 'pause'].includes(cachette.statut)) return c.json({ erreur: 'L’étiquette s’imprime une fois la cachette publiée' }, 409);
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'nom,slug', id: `eq.${commune_id}` });
  const adresse = `${c.env.FRONTEND_URL || 'https://plateforme-agora.fr'}/${commune.slug}/jouer?cachette=${cachette.code}`;
  return c.json({
    nom: cachette.nom, badge_emoji: cachette.badge_emoji, code: cachette.code, commune_nom: commune.nom,
    adresse, qr_svg: genererQrSvgUrl(adresse),
  });
});

export default app;
