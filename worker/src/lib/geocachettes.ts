// worker/src/lib/geocachettes.ts
// Géocachettes (lot 1, 2026-12-15, cahier des charges et maquette validés par Léandre) : des boîtes
// cachées dans les villages par les habitants. On la trouve sur place ; on valide avec le code de
// l'étiquette (dans le QR, ou tapé à la main) ET sa position, à moins de RAYON_GEOCACHETTE_M : le QR
// seul permettrait de valider depuis son canapé avec une photo de l'étiquette, le GPS seul sans avoir
// ouvert la boîte.
//
// Toute la logique est ici, partagée par trois portes :
// - routes/geocachettes.ts : les habitants dans LEUR commune (créer, trouver, signaler, gérer) ;
// - routes/jeux_ailleurs.ts : les autres communes et les Explorateurs (exception à la règle 2
//   validée le 2026-12-15 : lire les cachettes actives, trouver, signaler ; jamais créer) ;
// - backoffice/geocachettes.ts : Plateforme-Agora valide les créations des espaces citoyens.
// Règles constantes : le code n'est JAMAIS renvoyé à un joueur (seulement à la personne qui a caché
// la boîte et à la mairie, pour l'étiquette) ; points une seule fois par cachette et par joueur
// (règle 6, UNIQUE en base) ; jamais de points pour sa propre cachette ; la position du joueur n'est
// jamais enregistrée (seulement la distance).
import { z } from 'zod';
import { supabaseSelect, supabaseSelectParIds, supabaseInsert, supabaseUpdate, supabaseCount, supabaseDelete } from '../db';
import { attribuerXp, XP_ACTIONS, gererStreakExploration, incrementerCompteurUtilisateur } from './gamification';
import { envoyerNotificationAUtilisateurs, utilisateursAbonnesA } from './push';
import { distanceMetres } from './geo';
import { COLONNES_NOM_PUBLIC, nomPublic } from './nom-public';
import { SLUG_EXPLORATEURS } from '../middleware/explorateurs';

export const RAYON_GEOCACHETTE_M = 40;
export const DISTANCE_MIN_ENTRE_CACHETTES_M = 50;
export const MAX_EN_ATTENTE_PAR_PERSONNE = 3;
export const MAX_CREATIONS_PAR_SEMAINE = 5;
// Brouillons (migration 140) : préparés au chaud, position relevée sur place, envoyés de n'importe où.
export const MAX_BROUILLONS_PAR_PERSONNE = 5;
// L'épingle s'ajuste à 30 m au plus du point relevé par le GPS (marge de 5 m pour les arrondis de la carte).
export const AJUSTEMENT_MAX_EPINGLE_M = 30;
export const MAX_XP_CREATEUR_PAR_JOUR = 10; // trouvailles de ses cachettes qui lui rapportent des points, par jour
export const SEUIL_PAUSE_DISPARUE = 3; // personnes différentes qui signalent « la boîte a disparu »
export const TAILLE_REGISTRE = 30;

// Paliers des badges de trouvailles (gamification.ts, DEFINITIONS_BADGES) : l'écran « Trouvée ! »
// annonce le prochain.
export const PALIERS_GEOCACHETTES: [number, string, string][] = [
  [5, 'denicheur', 'Dénicheur'], [10, 'fureteur', 'Fureteur'], [25, 'grand_fureteur', 'Grand fureteur'],
];

// Motifs de refus : liste fermée, montrée à la personne qui a caché la boîte (dans « Mes cachettes »).
export const MOTIFS_REFUS_GEOCACHETTE: Record<string, string> = {
  lieu: 'Lieu privé, dangereux ou fragile',
  proche: 'Trop près d’une autre cachette',
  contenu: 'Texte ou photo inadaptés',
  position: 'Position imprécise ou cachette impossible à trouver',
};

export const TYPES_SIGNALEMENT_GEOCACHETTE = ['inadaptee', 'disparue', 'abimee'] as const;

// Colonnes montrables à un joueur : JAMAIS le code (il prouve la trouvaille).
const COLONNES_JOUEUR = 'id,commune_id,user_id,nom,histoire,indice,taille,difficulte,en_famille,accessible,courte,badge_emoji,lat,lng,photo_url,photo_description,statut,created_at';
export const COLONNES_GESTION = `${COLONNES_JOUEUR},code,validation,motif_refus,decide_le,precision_metres,updated_at`;
// Ce que l'auteur relit pour continuer son brouillon (jamais le code : l'étiquette n'existe qu'une fois publiée).
export const COLONNES_BROUILLON = 'id,commune_id,user_id,nom,histoire,indice,taille,difficulte,en_famille,accessible,courte,badge_emoji,'
  + 'lat,lng,releve_lat,releve_lng,precision_metres,photo_url,photo_r2_key,photo_description,statut,created_at,updated_at';
export { COLONNES_JOUEUR };

// ── Code de l'étiquette ──
const ALPHABET_CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O ni 1/I, qui se confondent à la main
export function genererCodeCachette(): string {
  const octets = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(octets, (o) => ALPHABET_CODE[o % ALPHABET_CODE.length]).join('');
}

// Le code tel qu'imprimé, tapé à la main (minuscules, espaces) ou lu dans le QR (adresse complète
// …/jouer?cachette=ABC234) : on en extrait les 6 caractères.
export const codeSchema = z.string().trim().max(300).transform((brut, ctx) => {
  const dansAdresse = /[?&]cachette=([A-Za-z0-9]{6})/.exec(brut)?.[1];
  const code = (dansAdresse ?? brut).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Code de cachette invalide (6 caractères).' });
    return z.NEVER;
  }
  return code;
});

export const positionSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export const trouverSchema = positionSchema.extend({ code: codeSchema });
export const signalementSchema = z.object({ type: z.enum(TYPES_SIGNALEMENT_GEOCACHETTE) });

// Un seul dessin (un graphème) : emoji, drapeau (paire d'indicateurs régionaux ou drapeau à balises).
const segmenteur = new (Intl as any).Segmenter('fr', { granularity: 'grapheme' });
export const emojiBadgeSchema = z.string().trim().min(1).max(16).refine((e) => {
  if ([...segmenteur.segment(e)].length !== 1) return false;
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e);
}, 'Choisissez un dessin dans la liste.');

const texteFacultatif = (max: number) => z.string().trim().max(max).optional().transform((t) => (t ? t : null));

const champsCachette = {
  nom: z.string().trim().min(3, 'Nom trop court').max(60, 'Nom trop long (60 caractères au plus)'),
  histoire: texteFacultatif(600),
  indice: texteFacultatif(200),
  taille: z.enum(['micro', 'petite', 'moyenne']),
  difficulte: z.number().int().min(1).max(3),
  en_famille: z.boolean().default(false),
  accessible: z.boolean().default(false),
  courte: z.boolean().default(false),
  badge_emoji: emojiBadgeSchema,
  precision_metres: z.number().min(0).max(100000).optional(),
  // Absent : on garde la photo du brouillon ; null : on la retire ; texte : la nouvelle photo envoyée.
  photo_r2_key: z.string().max(300).nullable().optional(),
  photo_description: texteFacultatif(300),
  // Point relevé par le GPS (absent pour une ancienne version de l'appli : l'épingle vaut relevé).
  releve_lat: z.number().min(-90).max(90).optional(),
  releve_lng: z.number().min(-180).max(180).optional(),
};

// Envoi (création directe sur place, ou brouillon qu'on envoie) : tout est exigé.
export const creationSchema = z.object({
  ...champsCachette,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  engagement: z.literal(true, { errorMap: () => ({ message: 'Cochez l’engagement : lieu public ou accord, rien d’abîmé ni de dangereux.' }) }),
});

// Brouillon : seul le nom est exigé ; position et engagement viendront plus tard.
export const brouillonSchema = z.object({
  ...champsCachette,
  taille: champsCachette.taille.default('petite'),
  difficulte: champsCachette.difficulte.default(1),
  badge_emoji: emojiBadgeSchema.default('🫧'), // dessin par défaut du formulaire
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

// L'épingle doit rester à AJUSTEMENT_MAX_EPINGLE_M du point relevé (+ 5 m de marge). Renvoie un
// message d'erreur, ou null si tout va bien (ou si l'on ne connaît pas de point relevé).
export function epingleTropLoin(lat?: number | null, lng?: number | null, releveLat?: number | null, releveLng?: number | null): string | null {
  if (lat == null || lng == null || releveLat == null || releveLng == null) return null;
  return distanceMetres(lat, lng, releveLat, releveLng) > AJUSTEMENT_MAX_EPINGLE_M + 5
    ? `L’épingle s’ajuste de ${AJUSTEMENT_MAX_EPINGLE_M} m au plus autour de la position relevée : relevez-la de nouveau, sur place.`
    : null;
}

export const decisionSchema = z.object({
  decision: z.enum(['publier', 'refuser']),
  motif: z.enum(Object.keys(MOTIFS_REFUS_GEOCACHETTE) as [string, ...string[]]).optional(),
}).refine((d) => d.decision === 'publier' || !!d.motif, { message: 'Choisissez un motif de refus.', path: ['motif'] });

export const etatSchema = z.object({ action: z.enum(['remettre', 'archiver']) });

// Nom affiché d'un compte (« Marie L. », « Anonyme », « Compte supprimé ») en une chaîne.
const enTexte = (u: any) => { const n = nomPublic(u); return [n.prenom, n.nom].filter(Boolean).join(' '); };

// Registre des trouveurs (nom_registre) et trajets des objets voyageurs (nom_porteur, migration 139) :
// le nom y est recopié au moment de la trouvaille ou du dépôt, car ces lignes sont lues depuis
// d'autres communes sans relire le compte du joueur. Quand l'habitant change son prénom, son nom ou
// son réglage « Mon nom… » (routes/profil.ts), on recopie le nouveau libellé sur SES lignes
// (user_id + commune du JWT) : le réglage s'applique aussi au passé, comme partout ailleurs
// (promis par la politique de confidentialité). Deux écritures, sur ses propres lignes uniquement.
export async function rafraichirNomGeocachettes(env: any, commune_id: string, user_id: string) {
  const [u] = await supabaseSelect(env, 'users', { select: COLONNES_NOM_PUBLIC, id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  if (!u) return;
  const nom = enTexte(u).slice(0, 120);
  const filtre = { user_id: `eq.${user_id}`, commune_joueur_id: `eq.${commune_id}` };
  await Promise.all([
    supabaseUpdate(env, 'geocachettes_trouvailles', { nom_registre: nom }, filtre),
    supabaseUpdate(env, 'geocachettes_objets_etapes', { nom_porteur: nom }, filtre),
  ]);
}

// ── Lecture ──

// Trouveurs de plusieurs cachettes : nombre par cachette et celles que le lecteur a trouvées.
export async function etatTrouvailles(env: any, ids: string[], user_id: string) {
  const lignes = ids.length
    ? await supabaseSelectParIds(env, 'geocachettes_trouvailles', 'geocachette_id', ids, { select: 'geocachette_id,user_id' })
    : [];
  const nb = new Map<string, number>();
  const miennes = new Set<string>();
  for (const l of lignes) {
    nb.set(l.geocachette_id, (nb.get(l.geocachette_id) ?? 0) + 1);
    if (l.user_id === user_id) miennes.add(l.geocachette_id);
  }
  return { nb, miennes };
}

// Ce qu'un joueur voit d'une cachette : jamais le code, jamais l'identifiant du compte qui l'a cachée.
export function projeterCachette(c: any, lecteur_id: string, etat: { nb: Map<string, number>; miennes: Set<string> }, commune?: { nom: string; slug: string }) {
  return {
    id: c.id, nom: c.nom, histoire: c.histoire ?? null, indice: c.indice ?? null, taille: c.taille, difficulte: c.difficulte,
    en_famille: !!c.en_famille, accessible: !!c.accessible, courte: !!c.courte, badge_emoji: c.badge_emoji,
    lat: Number(c.lat), lng: Number(c.lng), photo_url: c.photo_url ?? null, photo_description: c.photo_description ?? null,
    statut: c.statut, created_at: c.created_at,
    est_moi: c.user_id === lecteur_id,
    deja_trouvee: etat.miennes.has(c.id),
    nb_trouveurs: etat.nb.get(c.id) ?? 0,
    ...(commune ? { commune_nom: commune.nom, commune_slug: commune.slug } : {}),
  };
}

// Fiche complète : la cachette, qui l'a cachée (même commune) et le registre des trouveurs.
export async function ficheCachette(env: any, cachette: any, lecteur_id: string, commune?: { nom: string; slug: string }) {
  const [etat, [createur], derniers, total, [premier]] = await Promise.all([
    etatTrouvailles(env, [cachette.id], lecteur_id),
    supabaseSelect(env, 'users', { select: COLONNES_NOM_PUBLIC, id: `eq.${cachette.user_id}`, commune_id: `eq.${cachette.commune_id}` }),
    supabaseSelect(env, 'geocachettes_trouvailles', {
      select: 'user_id,nom_registre,premier,created_at', geocachette_id: `eq.${cachette.id}`,
      order: 'created_at.desc', limit: String(TAILLE_REGISTRE),
    }),
    supabaseCount(env, 'geocachettes_trouvailles', { geocachette_id: `eq.${cachette.id}` }),
    supabaseSelect(env, 'geocachettes_trouvailles', {
      select: 'nom_registre,created_at', geocachette_id: `eq.${cachette.id}`, premier: 'eq.true', limit: '1',
    }),
  ]);
  return {
    ...projeterCachette(cachette, lecteur_id, etat, commune),
    cachee_par: createur ? enTexte(createur) : 'Un habitant',
    registre: {
      total,
      premier: premier ? { nom: premier.nom_registre, date: premier.created_at } : null,
      derniers: derniers.map((t: any) => ({ nom: t.nom_registre, date: t.created_at, moi: t.user_id === lecteur_id })),
    },
  };
}

// ── Trouver ──

// cachette : ligne ACTIVE déjà retrouvée par son code (COLONNES_JOUEUR). commune_joueur = commune du
// compte (XP, badges) — la même que celle de la cachette pour un habitant qui joue chez lui.
export async function trouverCachette(c: any, cachette: any, commune_joueur: string, user_id: string, position: { lat: number; lng: number }, communeNom: string) {
  const env = c.env;
  if (cachette.user_id === user_id) {
    return c.json({ erreur: 'C’est votre cachette : laissez-la aux autres joueurs !' }, 400);
  }
  const [deja] = await supabaseSelect(env, 'geocachettes_trouvailles', {
    select: 'id', geocachette_id: `eq.${cachette.id}`, user_id: `eq.${user_id}`,
  });
  if (deja) {
    return c.json({ erreur: 'Vous avez déjà trouvé cette cachette : son badge est dans votre collection.', deja_trouvee: true }, 409);
  }

  const distance = distanceMetres(position.lat, position.lng, Number(cachette.lat), Number(cachette.lng));
  if (distance > RAYON_GEOCACHETTE_M) {
    return c.json({ ok: true, reussi: false, distance_metres: Math.round(distance), rayon_metres: RAYON_GEOCACHETTE_M });
  }

  const [[joueur], nbAvant] = await Promise.all([
    supabaseSelect(env, 'users', { select: COLONNES_NOM_PUBLIC, id: `eq.${user_id}`, commune_id: `eq.${commune_joueur}` }),
    supabaseCount(env, 'geocachettes_trouvailles', { geocachette_id: `eq.${cachette.id}` }),
  ]);
  if (!joueur) return c.json({ erreur: 'Compte introuvable' }, 404);
  const premier = nbAvant === 0;
  try {
    await supabaseInsert(env, 'geocachettes_trouvailles', {
      commune_id: cachette.commune_id, geocachette_id: cachette.id, user_id, commune_joueur_id: commune_joueur,
      nom_registre: enTexte(joueur).slice(0, 120), distance_metres: distance, premier,
    });
  } catch {
    // Deux validations simultanées : la contrainte UNIQUE a gardé la première (règle 6).
    return c.json({ erreur: 'Vous avez déjà trouvé cette cachette : son badge est dans votre collection.', deja_trouvee: true }, 409);
  }

  // Points AVANT la série : la vérification des badges qui suit les points voit la trouvaille et
  // annonce ses badges (premier trouveur, paliers) ; la série ne fait que compléter.
  const resultatXp = await attribuerXp(env, commune_joueur, user_id, XP_ACTIONS.trouver_geocachette);
  await gererStreakExploration(env, commune_joueur, user_id);
  const total = await supabaseCount(env, 'geocachettes_trouvailles', { user_id: `eq.${user_id}` });
  const palier = PALIERS_GEOCACHETTES.find(([seuil]) => seuil > total);

  const recompense = recompenserCreateur(env, cachette, joueur).catch((err) => console.warn('Géocachette : créateur', err));
  try { c.executionCtx.waitUntil(recompense); } catch { /* hors Worker (tests) : la promesse tourne quand même */ }

  return c.json({
    ok: true, reussi: true, distance_metres: Math.round(distance),
    rang: nbAvant + 1, premier, total_trouvees: total,
    prochain_palier: palier ? { seuil: palier[0], nom: palier[2], reste: palier[0] - total } : null,
    cachette: { id: cachette.id, nom: cachette.nom, badge_emoji: cachette.badge_emoji, commune_nom: communeNom },
    ...resultatXp,
  });
}

// La personne qui a caché la boîte : un peu d'XP (plafonné par jour, jamais pour elle-même : refusé
// plus haut) et une notification si elle les a activées (« Nouvelles chasses au trésor »).
async function recompenserCreateur(env: any, cachette: any, joueur: any) {
  const [createur] = await supabaseSelect(env, 'users', {
    select: 'id,notif_chasses', id: `eq.${cachette.user_id}`, commune_id: `eq.${cachette.commune_id}`, compte_supprime_le: 'is.null',
  });
  if (!createur) return;
  const miennes = await supabaseSelect(env, 'geocachettes', { select: 'id', user_id: `eq.${createur.id}`, commune_id: `eq.${cachette.commune_id}` });
  const debutJour = new Date(); debutJour.setUTCHours(0, 0, 0, 0);
  const duJour = miennes.length ? await supabaseCount(env, 'geocachettes_trouvailles', {
    geocachette_id: `in.(${miennes.map((m: any) => m.id).join(',')})`, created_at: `gte.${debutJour.toISOString()}`,
  }) : 0;
  if (duJour <= MAX_XP_CREATEUR_PAR_JOUR) await attribuerXp(env, cachette.commune_id, createur.id, XP_ACTIONS.geocachette_trouvee_par_autre);
  if (!createur.notif_chasses) return;
  await envoyerNotificationAUtilisateurs(env, cachette.commune_id, [createur.id],
    '📦 Votre géocachette a été trouvée !',
    `${enTexte(joueur) || 'Un joueur'} a trouvé « ${cachette.nom} ».`,
    `/index.html?onglet=chasse-tresor&type=geocachette&id=${cachette.id}`);
}

// ── Signaler ──

export async function signalerCachette(c: any, cachette: any, commune_joueur: string, user_id: string, type: typeof TYPES_SIGNALEMENT_GEOCACHETTE[number]) {
  const env = c.env;
  if (cachette.user_id === user_id) {
    return c.json({ erreur: 'C’est votre cachette : gérez-la depuis « Mes cachettes ».' }, 400);
  }
  const [existant] = await supabaseSelect(env, 'geocachettes_signalements', {
    select: 'id', geocachette_id: `eq.${cachette.id}`, user_id: `eq.${user_id}`, type: `eq.${type}`,
  });
  if (!existant) {
    await supabaseInsert(env, 'geocachettes_signalements', {
      commune_id: cachette.commune_id, geocachette_id: cachette.id, user_id, commune_joueur_id: commune_joueur, type,
    });
  }
  let statut = cachette.statut;
  const prevenir = async (titre: string, corps: string) => {
    await envoyerNotificationAUtilisateurs(env, cachette.commune_id, [cachette.user_id], titre, corps,
      `/index.html?onglet=chasse-tresor&type=geocachette&id=${cachette.id}`).catch(() => {});
  };
  if (type === 'inadaptee') {
    // Règle 4 : masquée aussitôt, en attente de la revue (mairie, ou Plateforme-Agora en espace citoyen).
    await supabaseUpdate(env, 'geocachettes', { statut: 'masquee', updated_at: new Date().toISOString() }, {
      id: `eq.${cachette.id}`, commune_id: `eq.${cachette.commune_id}`, statut: 'eq.active',
    });
    statut = 'masquee';
  } else if (type === 'disparue') {
    const n = await supabaseCount(env, 'geocachettes_signalements', { geocachette_id: `eq.${cachette.id}`, type: 'eq.disparue' });
    if (n >= SEUIL_PAUSE_DISPARUE && cachette.statut === 'active') {
      await supabaseUpdate(env, 'geocachettes', { statut: 'pause', updated_at: new Date().toISOString() }, {
        id: `eq.${cachette.id}`, commune_id: `eq.${cachette.commune_id}`, statut: 'eq.active',
      });
      statut = 'pause';
      await prevenir('📦 Votre géocachette a peut-être disparu', `${n} joueurs ne trouvent plus « ${cachette.nom} » : elle est en pause. Allez voir, puis remettez-la en ligne.`);
    }
  } else if (!existant) {
    await prevenir('📦 Votre géocachette est abîmée', `Un joueur signale que « ${cachette.nom} » est abîmée : pensez à passer la voir.`);
  }
  return c.json({ ok: true, statut });
}

// ── Décisions (mairie ou Plateforme-Agora) ──

// Publier ou refuser une cachette en attente. Prévient la personne qui l'a cachée ; une publication
// prévient aussi les habitants abonnés aux nouveaux jeux.
export async function deciderCachette(env: any, cachette: any, decision: 'publier' | 'refuser', motif?: string) {
  const maintenant = new Date().toISOString();
  const publier = decision === 'publier';
  const [maj] = await supabaseUpdate(env, 'geocachettes', {
    statut: publier ? 'active' : 'refusee', motif_refus: publier ? null : motif, decide_le: maintenant, updated_at: maintenant,
  }, { id: `eq.${cachette.id}`, commune_id: `eq.${cachette.commune_id}`, statut: 'eq.en_attente' });
  if (!maj) return null;
  const lien = `/index.html?onglet=chasse-tresor&type=geocachette&id=${cachette.id}`;
  await envoyerNotificationAUtilisateurs(env, cachette.commune_id, [cachette.user_id],
    publier ? '📦 Votre géocachette est publiée !' : '📦 Votre géocachette n’a pas été retenue',
    publier ? `« ${cachette.nom} » est sur la carte. Imprimez son étiquette et collez-la dans la boîte.` : `« ${cachette.nom} » : ${MOTIFS_REFUS_GEOCACHETTE[motif ?? ''] ?? 'refusée'}.`,
    lien).catch(() => {});
  if (publier) {
    const abonnes = await utilisateursAbonnesA(env, cachette.commune_id, 'notif_chasses').catch(() => []);
    await envoyerNotificationAUtilisateurs(env, cachette.commune_id, abonnes.filter((id: string) => id !== cachette.user_id),
      '📦 Nouvelle géocachette à trouver', `« ${cachette.nom} » vous attend quelque part dans le village.`, lien).catch(() => {});
  }
  return maj;
}

// Remettre en ligne (pause ou masquée) ou archiver. Archiver une cachette masquée = signalement fondé :
// chaque personne qui l'a signalée « inadaptée » est récompensée, comme pour les énigmes photo.
export async function changerEtatCachette(env: any, cachette: any, action: 'remettre' | 'archiver') {
  const maintenant = new Date().toISOString();
  if (action === 'remettre') {
    // Les signalements « disparue / abîmée » repartent de zéro ; « inadaptée » aussi si la revue la rétablit.
    await supabaseDelete(env, 'geocachettes_signalements', { geocachette_id: `eq.${cachette.id}` });
    const [maj] = await supabaseUpdate(env, 'geocachettes', { statut: 'active', updated_at: maintenant }, {
      id: `eq.${cachette.id}`, commune_id: `eq.${cachette.commune_id}`, statut: 'in.(pause,masquee)',
    });
    return maj ?? null;
  }
  if (cachette.statut === 'masquee') {
    const signaleurs = await supabaseSelect(env, 'geocachettes_signalements', {
      select: 'user_id,commune_joueur_id', geocachette_id: `eq.${cachette.id}`, type: 'eq.inadaptee',
    });
    for (const s of signaleurs) {
      if (s.user_id === cachette.user_id) continue;
      await incrementerCompteurUtilisateur(env, s.commune_joueur_id, s.user_id, 'signalements_confirmes');
      await attribuerXp(env, s.commune_joueur_id, s.user_id, XP_ACTIONS.signalement_confirme);
    }
  }
  const [maj] = await supabaseUpdate(env, 'geocachettes', { statut: 'archivee', updated_at: maintenant }, {
    id: `eq.${cachette.id}`, commune_id: `eq.${cachette.commune_id}`, statut: 'neq.archivee',
  });
  return maj ?? null;
}

// Collection d'un joueur : chaque cachette trouvée, son badge et son village (ses propres données).
export async function collectionGeocachettes(env: any, user_id: string) {
  const trouvailles = await supabaseSelect(env, 'geocachettes_trouvailles', {
    select: 'geocachette_id,commune_id,premier,created_at', user_id: `eq.${user_id}`, order: 'created_at.desc', limit: '500',
  });
  if (!trouvailles.length) return [];
  const [cachettes, communes] = await Promise.all([
    supabaseSelectParIds(env, 'geocachettes', 'id', trouvailles.map((t: any) => t.geocachette_id), { select: 'id,nom,badge_emoji' }),
    supabaseSelectParIds(env, 'communes', 'id', trouvailles.map((t: any) => t.commune_id), { select: 'id,nom' }),
  ]);
  const parId = new Map(cachettes.map((x: any) => [x.id, x]));
  const nomCommune = new Map(communes.map((x: any) => [x.id, x.nom]));
  return trouvailles.map((t: any) => ({
    id: t.geocachette_id, nom: parId.get(t.geocachette_id)?.nom ?? 'Cachette', badge_emoji: parId.get(t.geocachette_id)?.badge_emoji ?? '📦',
    commune_nom: nomCommune.get(t.commune_id) ?? '', premier: !!t.premier, date: t.created_at,
  }));
}

// ── Statistiques (lot 3) : des nombres, jamais un nom ni un identifiant de joueur ──
// Fenêtre de MOIS_STATS mois (mois de Paris) lue en une ou quelques requêtes ; les totaux de tous
// les temps passent par des comptages exacts (supabaseCount), jamais par une liste plafonnée.

export const MOIS_STATS = 6;
export const JOURS_SANS_TROUVAILLE_A_VERIFIER = 60;
const MAX_LIGNES_STATS = 10_000; // au-delà (jamais vu dans un village), les séries sont marquées « tronquées »
const JOUR_MS = 86_400_000;

const FORMAT_MOIS_PARIS = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' });

export function moisParis(date: Date | string): string {
  const parties = FORMAT_MOIS_PARIS.formatToParts(new Date(date));
  return `${parties.find((p) => p.type === 'year')!.value}-${parties.find((p) => p.type === 'month')!.value}`;
}

// Les MOIS_STATS derniers mois (« 2026-07 » … « 2026-12 »), le mois en cours compris.
export function derniersMois(maintenant: Date): string[] {
  const [annee, mois] = moisParis(maintenant).split('-').map(Number);
  return Array.from({ length: MOIS_STATS }, (_, i) => new Date(Date.UTC(annee, mois - MOIS_STATS + i, 1)).toISOString().slice(0, 7));
}

async function idCommuneExplorateurs(env: any): Promise<string | null> {
  const [explo] = await supabaseSelect(env, 'communes', { select: 'id', slug: `eq.${SLUG_EXPLORATEURS}` });
  return explo?.id ?? null;
}

// Trouvailles de la fenêtre, page par page (PostgREST plafonne chaque réponse à 1000 lignes).
async function trouvaillesDeLaFenetre(env: any, filtre: Record<string, string>, mois: string[]) {
  const depuis = new Date(Date.parse(`${mois[0]}-01T00:00:00Z`) - JOUR_MS).toISOString(); // marge fuseau
  const page = 1000;
  let lignes: any[] = [];
  for (let offset = 0; offset < MAX_LIGNES_STATS; offset += page) {
    const lot = await supabaseSelect(env, 'geocachettes_trouvailles', {
      select: 'geocachette_id,user_id,commune_joueur_id,created_at', ...filtre, created_at: `gte.${depuis}`,
      order: 'created_at.desc', limit: String(page), offset: String(offset),
    });
    lignes = lignes.concat(lot);
    if (lot.length < page) return { lignes: lignes.filter((t) => mois.includes(moisParis(t.created_at))), tronque: false };
  }
  return { lignes: lignes.filter((t) => mois.includes(moisParis(t.created_at))), tronque: true };
}

function parMois(lignes: any[], mois: string[]) {
  const nb = new Map(mois.map((m) => [m, 0]));
  for (const t of lignes) { const m = moisParis(t.created_at); if (nb.has(m)) nb.set(m, nb.get(m)! + 1); }
  return mois.map((m) => ({ mois: m, nb: nb.get(m)! }));
}

const depuisJours = (t: any, maintenant: Date, de: number, a = 0) => {
  const age = maintenant.getTime() - Date.parse(t.created_at);
  return age < de * JOUR_MS && age >= a * JOUR_MS;
};

// Pour la personne qui a caché la boîte (et la mairie) : d'où viennent ses trouveurs, le rythme.
export async function statsCachette(env: any, cachette: any, maintenant = new Date()) {
  const mois = derniersMois(maintenant);
  const explo = await idCommuneExplorateurs(env);
  const [{ lignes }, habitants, horsVillage, explorateurs] = await Promise.all([
    trouvaillesDeLaFenetre(env, { geocachette_id: `eq.${cachette.id}` }, mois),
    supabaseCount(env, 'geocachettes_trouvailles', { geocachette_id: `eq.${cachette.id}`, commune_joueur_id: `eq.${cachette.commune_id}` }),
    supabaseCount(env, 'geocachettes_trouvailles', { geocachette_id: `eq.${cachette.id}`, commune_joueur_id: `neq.${cachette.commune_id}` }),
    explo ? supabaseCount(env, 'geocachettes_trouvailles', { geocachette_id: `eq.${cachette.id}`, commune_joueur_id: `eq.${explo}` }) : Promise.resolve(0),
  ]);
  return {
    trente_jours: lignes.filter((t) => depuisJours(t, maintenant, 30)).length,
    par_mois: parMois(lignes, mois),
    origines: { habitants, visiteurs: Math.max(0, horsVillage - explorateurs), explorateurs },
  };
}

// Pour la mairie : toutes les cachettes du village, agrégées. Aucun nom de joueur ni de créateur.
export async function statsCommuneGeocachettes(env: any, commune_id: string, maintenant = new Date()) {
  const mois = derniersMois(maintenant);
  const [cachettes, { lignes, tronque }, total, explo] = await Promise.all([
    supabaseSelect(env, 'geocachettes', { select: 'id,nom,badge_emoji,statut,created_at', commune_id: `eq.${commune_id}`, limit: '1000' }),
    trouvaillesDeLaFenetre(env, { commune_id: `eq.${commune_id}` }, mois),
    supabaseCount(env, 'geocachettes_trouvailles', { commune_id: `eq.${commune_id}` }),
    idCommuneExplorateurs(env),
  ]);

  const par_statut: Record<string, number> = { active: 0, en_attente: 0, pause: 0, masquee: 0, refusee: 0, archivee: 0 };
  for (const x of cachettes) if (x.statut in par_statut) par_statut[x.statut] += 1;

  // Personnes différentes sur la fenêtre, selon d'où vient leur compte.
  const origine = new Map<string, 'habitants' | 'visiteurs' | 'explorateurs'>();
  for (const t of lignes) {
    origine.set(t.user_id, t.commune_joueur_id === commune_id ? 'habitants' : t.commune_joueur_id === explo ? 'explorateurs' : 'visiteurs');
  }
  const joueurs = { habitants: 0, visiteurs: 0, explorateurs: 0 };
  for (const o of origine.values()) joueurs[o] += 1;

  const nbParCachette = new Map<string, number>();
  const derniere = new Map<string, string>();
  for (const t of lignes) {
    nbParCachette.set(t.geocachette_id, (nbParCachette.get(t.geocachette_id) ?? 0) + 1);
    if (!derniere.has(t.geocachette_id)) derniere.set(t.geocachette_id, t.created_at); // lignes du plus récent au plus ancien
  }
  const parId = new Map(cachettes.map((x: any) => [x.id, x]));
  const resume = (x: any) => ({ id: x.id, nom: x.nom, badge_emoji: x.badge_emoji });

  const plus_trouvees = [...nbParCachette.entries()]
    .filter(([id]) => parId.has(id) && parId.get(id).statut !== 'archivee')
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, nb]) => ({ ...resume(parId.get(id)), nb }));

  // Boîtes en ligne sans trouvaille depuis 60 jours (ou jamais, une fois en ligne depuis 60 jours) :
  // un passage sur place pour vérifier qu'elles sont toujours là.
  const seuil = maintenant.getTime() - JOURS_SANS_TROUVAILLE_A_VERIFIER * JOUR_MS;
  const a_verifier = cachettes
    .filter((x: any) => x.statut === 'active' && Date.parse(x.created_at) < seuil && !(derniere.has(x.id) && Date.parse(derniere.get(x.id)!) >= seuil))
    .map((x: any) => ({ ...resume(x), derniere: derniere.get(x.id) ?? null, depuis: x.created_at }))
    .sort((a: any, b: any) => Date.parse(a.derniere ?? a.depuis) - Date.parse(b.derniere ?? b.depuis))
    .slice(0, 20);

  return {
    cachettes: par_statut,
    trouvailles: {
      total,
      trente_jours: lignes.filter((t) => depuisJours(t, maintenant, 30)).length,
      trente_jours_avant: lignes.filter((t) => depuisJours(t, maintenant, 60, 30)).length,
    },
    joueurs,
    par_mois: parMois(lignes, mois),
    plus_trouvees,
    a_verifier,
    tronque,
  };
}
