// worker/src/lib/geocachettes-objets.ts
// Objets voyageurs des géocachettes (lot 4, migration 139, validé par Léandre le 2026-12-15).
// Un habitant crée un objet (nom, dessin, mission) et imprime sa petite étiquette ; l'objet démarre
// dans son sac, puis il le dépose dans une géocachette de SON village (le départ). Ensuite n'importe
// quel joueur le prend (code de l'objet + position près de sa boîte) et le dépose dans une autre
// cachette (code de la cachette + position), y compris dans un autre village : on suit son trajet.
//
// Garde-fous (extension de l'exception à la règle 2, routes/jeux_ailleurs.ts) :
// - jamais le code de l'étiquette ni l'identifiant d'un compte vers un joueur (projeterObjet) ;
// - le trajet se lit dans les étapes, figées au dépôt (nom du porteur, de la cachette, du village,
//   position arrondie à ~100 m) : jamais de lecture des comptes d'une autre commune pour l'afficher ;
// - écritures d'un visiteur limitées à : prendre, déposer, signaler ; points sur SON compte ; points et
//   notification de la personne qui a créé l'objet ;
// - règle 6 : un dépôt ne rapporte qu'une fois par objet, cachette et joueur (index unique partiel
//   sur « recompense »), jamais pour ses propres objets, au plus MAX_DEPOTS_RECOMPENSES_PAR_JOUR.
import { z } from 'zod';
import { supabaseSelect, supabaseSelectParIds, supabaseInsert, supabaseUpdate, supabaseCount, supabaseDelete } from '../db';
import { attribuerXp, XP_ACTIONS, verifierBadges, incrementerCompteurUtilisateur } from './gamification';
import { envoyerNotificationAUtilisateurs } from './push';
import { distanceMetres } from './geo';
import { COLONNES_NOM_PUBLIC, nomPublic } from './nom-public';
import { codeSchema, positionSchema, emojiBadgeSchema, genererCodeCachette, RAYON_GEOCACHETTE_M } from './geocachettes';

export const MAX_OBJETS_DANS_LE_SAC = 3;
export const MAX_OBJETS_PAR_CREATEUR = 5;          // objets non archivés d'une même personne
export const MAX_CREATIONS_OBJETS_PAR_SEMAINE = 3;
export const MAX_DEPOTS_RECOMPENSES_PAR_JOUR = 10;  // dépôts qui rapportent des points, par joueur
export const MAX_XP_CREATEUR_OBJETS_PAR_JOUR = 5;   // étapes de ses objets qui rapportent des points au créateur
export const JOURS_RAPPEL_SAC = 30;                 // rappel au porteur
export const JOURS_AVANT_PERDU = 60;                // la personne qui l'a créé peut le déclarer perdu
export const MAX_SIGNALEMENTS_OBJETS_JOUR = 3;
const JOUR_MS = 86_400_000;

// Colonnes montrables : JAMAIS le code (il prouve qu'on a l'objet en main).
export const COLONNES_OBJET = 'id,commune_id,user_id,nom,mission,emoji,statut,geocachette_id,porteur_id,porteur_commune_id,pris_le,distance_metres,nb_depots,created_at';
export const COLONNES_OBJET_GESTION = `${COLONNES_OBJET},code,rappel_le,updated_at`;

const texteFacultatif = (max: number) => z.string().trim().max(max).optional().transform((t) => (t ? t : null));

export const creationObjetSchema = z.object({
  nom: z.string().trim().min(3, 'Nom trop court').max(40, 'Nom trop long (40 caractères au plus)'),
  mission: texteFacultatif(200),
  emoji: emojiBadgeSchema,
});

// Code de l'étiquette de l'objet, tapé à la main ou lu dans son QR (…/jouer?objet=ABC234).
export const codeObjetSchema = z.string().trim().max(300).transform((brut, ctx) => {
  const dansAdresse = /[?&]objet=([A-Za-z0-9]{6})/.exec(brut)?.[1];
  const code = (dansAdresse ?? brut).replace(/\s+/g, '').toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Code d’objet invalide (6 caractères).' });
    return z.NEVER;
  }
  return code;
});

export const prendreObjetSchema = positionSchema.extend({ code: codeObjetSchema });
export const deposerObjetSchema = positionSchema.extend({ code: codeSchema }); // code de la CACHETTE
export const etatObjetSchema = z.object({ action: z.enum(['perdu', 'archiver', 'remettre']) });

const enTexte = (u: any) => { const n = nomPublic(u); return [n.prenom, n.nom].filter(Boolean).join(' '); };
const arrondi = (x: number) => Math.round(Number(x) * 1000) / 1000; // ~100 m : le trajet ne pointe jamais une boîte au mètre près
const lienObjet = (id: string) => `/index.html?onglet=chasse-tresor&type=objet&id=${id}`;

// ── Lecture ──

// Ce qu'un joueur voit d'un objet : ni code, ni identifiant de compte.
export function projeterObjet(o: any, lecteur_id: string) {
  const porteur = o.porteur_id === lecteur_id;
  return {
    id: o.id, nom: o.nom, mission: o.mission, emoji: o.emoji, statut: o.statut,
    est_createur: o.user_id === lecteur_id, est_porteur: porteur && o.statut === 'dans_sac',
    distance_metres: Math.round(Number(o.distance_metres) || 0), nb_depots: o.nb_depots ?? 0,
    pris_le: porteur ? o.pris_le : null, created_at: o.created_at,
  };
}

// Où sont des objets : la boîte (si elle est en ligne : son nom et son village), un sac, ou perdu.
export async function lieuxObjets(env: any, objets: any[], lecteur_id: string) {
  const idsCachettes = objets.filter((o) => o.statut === 'dans_cachette' && o.geocachette_id).map((o) => o.geocachette_id);
  const cachettes = idsCachettes.length
    ? await supabaseSelectParIds(env, 'geocachettes', 'id', idsCachettes, { select: 'id,nom,commune_id,statut,lat,lng' })
    : [];
  const communes = cachettes.length
    ? await supabaseSelectParIds(env, 'communes', 'id', cachettes.map((x: any) => x.commune_id), { select: 'id,nom,slug' })
    : [];
  const parId = new Map(cachettes.map((x: any) => [x.id, x]));
  const commune = new Map(communes.map((x: any) => [x.id, x]));
  const lieux = new Map<string, any>();
  for (const o of objets) {
    if (o.statut === 'dans_sac') lieux.set(o.id, { type: 'sac', moi: o.porteur_id === lecteur_id, depuis: o.pris_le });
    else if (o.statut === 'dans_cachette') {
      const x = parId.get(o.geocachette_id);
      const cm = x ? commune.get(x.commune_id) : null;
      lieux.set(o.id, x && x.statut === 'active' && cm
        ? { type: 'cachette', id: x.id, nom: x.nom, commune_nom: cm.nom, commune_slug: cm.slug, lat: Number(x.lat), lng: Number(x.lng) }
        : { type: 'cachette_hors_ligne' });
    } else lieux.set(o.id, { type: o.statut });
  }
  return lieux;
}

// Les objets qui attendent dans des boîtes (fiche d'une cachette, listes) : seulement les visibles.
export async function objetsDansCachettes(env: any, ids: string[]) {
  if (!ids.length) return [];
  return supabaseSelectParIds(env, 'geocachettes_objets', 'geocachette_id', ids, { select: COLONNES_OBJET, statut: 'eq.dans_cachette' });
}

// Le sac d'un joueur et les objets qu'il a créés (ses propres données, où que soient les objets).
export async function sacEtObjets(env: any, commune_id: string | null, user_id: string) {
  const [sac, crees] = await Promise.all([
    supabaseSelect(env, 'geocachettes_objets', { select: COLONNES_OBJET, porteur_id: `eq.${user_id}`, statut: 'eq.dans_sac', order: 'pris_le.desc', limit: '20' }),
    commune_id
      ? supabaseSelect(env, 'geocachettes_objets', { select: COLONNES_OBJET, user_id: `eq.${user_id}`, commune_id: `eq.${commune_id}`, statut: 'neq.archive', order: 'created_at.desc', limit: '20' })
      : Promise.resolve([]),
  ]);
  const lieux = await lieuxObjets(env, [...sac, ...crees], user_id);
  const avecLieu = (o: any) => ({ ...projeterObjet(o, user_id), lieu: lieux.get(o.id) });
  return { sac: sac.map(avecLieu), mes_objets: crees.map(avecLieu) };
}

export async function ficheObjet(env: any, objet: any, lecteur_id: string) {
  const [etapes, lieux, [createur], mesSignalements] = await Promise.all([
    supabaseSelect(env, 'geocachettes_objets_etapes', {
      select: 'user_id,depart,nom_porteur,nom_cachette,commune_nom,lat,lng,distance_metres,created_at',
      objet_id: `eq.${objet.id}`, order: 'created_at.asc', limit: '300',
    }),
    lieuxObjets(env, [objet], lecteur_id),
    supabaseSelect(env, 'users', { select: COLONNES_NOM_PUBLIC, id: `eq.${objet.user_id}`, commune_id: `eq.${objet.commune_id}` }),
    supabaseCount(env, 'geocachettes_objets_signalements', { objet_id: `eq.${objet.id}`, user_id: `eq.${lecteur_id}` }),
  ]);
  const est_createur = objet.user_id === lecteur_id;
  const depuisPris = objet.pris_le ? Date.now() - Date.parse(objet.pris_le) : 0;
  return {
    ...projeterObjet(objet, lecteur_id),
    lieu: lieux.get(objet.id),
    cree_par: createur ? enTexte(createur) : 'Un habitant',
    deja_signale: mesSignalements > 0,
    // La personne qui l'a créé peut le dire perdu s'il attend dans une boîte, ou s'il est dans un
    // sac depuis plus de JOURS_AVANT_PERDU jours (le porteur l'a sans doute oublié).
    peut_declarer_perdu: est_createur && (objet.statut === 'dans_cachette' || (objet.statut === 'dans_sac' && objet.porteur_id !== lecteur_id && depuisPris > JOURS_AVANT_PERDU * JOUR_MS)),
    trajet: etapes.map((e: any) => ({
      depart: e.depart, nom: e.nom_porteur, moi: e.user_id === lecteur_id, cachette: e.nom_cachette, commune: e.commune_nom,
      lat: Number(e.lat), lng: Number(e.lng), distance_metres: Math.round(Number(e.distance_metres) || 0), date: e.created_at,
    })),
  };
}

// ── Créer (dans sa commune seulement : routes/geocachettes.ts) ──

export async function creerObjet(c: any, commune_id: string, user_id: string, d: z.infer<typeof creationObjetSchema>) {
  const env = c.env;
  const ilYa7Jours = new Date(Date.now() - 7 * JOUR_MS).toISOString();
  const [nbActifs, recents, dansLeSac, [moi]] = await Promise.all([
    supabaseCount(env, 'geocachettes_objets', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, statut: 'neq.archive' }),
    supabaseCount(env, 'geocachettes_objets', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, created_at: `gte.${ilYa7Jours}` }),
    supabaseCount(env, 'geocachettes_objets', { porteur_id: `eq.${user_id}`, statut: 'eq.dans_sac' }),
    supabaseSelect(env, 'users', { select: 'id', id: `eq.${user_id}`, commune_id: `eq.${commune_id}` }),
  ]);
  if (!moi) return c.json({ erreur: 'Compte introuvable' }, 404);
  if (nbActifs >= MAX_OBJETS_PAR_CREATEUR) {
    return c.json({ erreur: `Vous avez déjà ${nbActifs} objets voyageurs : archivez-en un avant d'en créer un autre.` }, 429);
  }
  if (recents >= MAX_CREATIONS_OBJETS_PAR_SEMAINE) {
    return c.json({ erreur: `${MAX_CREATIONS_OBJETS_PAR_SEMAINE} objets en 7 jours au plus : laissez-les d'abord voyager !` }, 429);
  }
  if (dansLeSac >= MAX_OBJETS_DANS_LE_SAC) {
    return c.json({ erreur: `Votre sac est plein (${MAX_OBJETS_DANS_LE_SAC} objets) : déposez-en un dans une géocachette avant d'en créer un autre.` }, 409);
  }
  const maintenant = new Date().toISOString();
  const ligne = {
    commune_id, user_id, nom: d.nom, mission: d.mission, emoji: d.emoji,
    statut: 'dans_sac', porteur_id: user_id, porteur_commune_id: commune_id, pris_le: maintenant,
  };
  let objet: any = null;
  for (let essai = 0; essai < 3 && !objet; essai++) {
    try { [objet] = await supabaseInsert(env, 'geocachettes_objets', { ...ligne, code: genererCodeCachette() }); } catch (err) { if (essai === 2) throw err; }
  }
  return c.json({ ok: true, objet: projeterObjet(objet, user_id) }, 201);
}

// ── Prendre ──

// objet : retrouvé par son code (COLONNES_OBJET), statut dans_cachette ou perdu. cachette : sa boîte
// (COLONNES_JOUEUR) quand il y attend. Une boîte en ligne exige d'être sur place ; un objet perdu, ou
// resté dans une boîte retirée de la carte, se prend en le scannant : celui qui a l'étiquette en main
// l'a retrouvé.
export async function prendreObjet(c: any, objet: any, cachette: any | null, commune_joueur: string, user_id: string, position: { lat: number; lng: number }) {
  const env = c.env;
  if (objet.statut === 'dans_sac') {
    return c.json(objet.porteur_id === user_id
      ? { erreur: 'Cet objet est déjà dans votre sac.' }
      : { erreur: 'Cet objet voyage déjà dans le sac d’un autre joueur.' }, 409);
  }
  if (!['dans_cachette', 'perdu'].includes(objet.statut)) return c.json({ erreur: 'Objet introuvable' }, 404);
  const surPlace = objet.statut === 'dans_cachette' && cachette?.statut === 'active';
  if (surPlace) {
    const distance = distanceMetres(position.lat, position.lng, Number(cachette.lat), Number(cachette.lng));
    if (distance > RAYON_GEOCACHETTE_M) {
      return c.json({ ok: true, reussi: false, distance_metres: Math.round(distance), rayon_metres: RAYON_GEOCACHETTE_M });
    }
  }
  const dansLeSac = await supabaseCount(env, 'geocachettes_objets', { porteur_id: `eq.${user_id}`, statut: 'eq.dans_sac' });
  if (dansLeSac >= MAX_OBJETS_DANS_LE_SAC) {
    return c.json({ erreur: `Votre sac est plein (${MAX_OBJETS_DANS_LE_SAC} objets) : déposez-en un avant d’en prendre un autre.` }, 409);
  }
  const maintenant = new Date().toISOString();
  // Filtré sur l'état lu : si quelqu'un l'a pris une seconde avant, rien n'est modifié.
  const [maj] = await supabaseUpdate(env, 'geocachettes_objets', {
    statut: 'dans_sac', porteur_id: user_id, porteur_commune_id: commune_joueur, pris_le: maintenant, rappel_le: null,
    geocachette_id: null, updated_at: maintenant,
  }, {
    id: `eq.${objet.id}`, statut: `eq.${objet.statut}`,
    ...(objet.geocachette_id ? { geocachette_id: `eq.${objet.geocachette_id}` } : {}),
  });
  if (!maj) return c.json({ erreur: 'Quelqu’un vient de prendre cet objet.' }, 409);
  return c.json({ ok: true, reussi: true, retrouve: !surPlace, objet: projeterObjet(maj, user_id) });
}

// ── Déposer ──

// cachette : ACTIVE, retrouvée par son code (COLONNES_JOUEUR). commune_joueur = commune du compte.
export async function deposerObjet(c: any, objet: any, cachette: any, commune_joueur: string, user_id: string, position: { lat: number; lng: number }, communeNom: string) {
  const env = c.env;
  if (objet.statut !== 'dans_sac' || objet.porteur_id !== user_id) {
    return c.json({ erreur: 'Cet objet n’est pas dans votre sac.' }, 409);
  }
  const depart = (objet.nb_depots ?? 0) === 0;
  if (depart && cachette.commune_id !== objet.commune_id) {
    return c.json({ erreur: 'Son premier voyage part de votre village : déposez-le d’abord dans une géocachette d’ici.' }, 409);
  }
  const distance = distanceMetres(position.lat, position.lng, Number(cachette.lat), Number(cachette.lng));
  if (distance > RAYON_GEOCACHETTE_M) {
    return c.json({ ok: true, reussi: false, distance_metres: Math.round(distance), rayon_metres: RAYON_GEOCACHETTE_M });
  }
  const [[derniere], [joueur]] = await Promise.all([
    supabaseSelect(env, 'geocachettes_objets_etapes', { select: 'geocachette_id,lat,lng', objet_id: `eq.${objet.id}`, order: 'created_at.desc', limit: '1' }),
    supabaseSelect(env, 'users', { select: COLONNES_NOM_PUBLIC, id: `eq.${user_id}`, commune_id: `eq.${commune_joueur}` }),
  ]);
  if (!joueur) return c.json({ erreur: 'Compte introuvable' }, 404);
  if (derniere?.geocachette_id === cachette.id) {
    return c.json({ erreur: 'Il sort de cette boîte : emmenez-le dans une autre géocachette.' }, 409);
  }
  const lat = arrondi(cachette.lat);
  const lng = arrondi(cachette.lng);
  const etape = derniere ? distanceMetres(Number(derniere.lat), Number(derniere.lng), lat, lng) : 0;
  const maintenant = new Date().toISOString();

  // L'objet change de main d'abord (filtré sur le porteur) : deux dépôts simultanés n'en font qu'un.
  const [maj] = await supabaseUpdate(env, 'geocachettes_objets', {
    statut: 'dans_cachette', geocachette_id: cachette.id, porteur_id: null, porteur_commune_id: null, pris_le: null, rappel_le: null,
    distance_metres: (Number(objet.distance_metres) || 0) + etape, nb_depots: (objet.nb_depots ?? 0) + 1, updated_at: maintenant,
  }, { id: `eq.${objet.id}`, porteur_id: `eq.${user_id}`, statut: 'eq.dans_sac' });
  if (!maj) return c.json({ erreur: 'Cet objet n’est plus dans votre sac.' }, 409);

  // Règle 6 : points une fois par objet, cachette et joueur ; jamais pour ses propres objets ; plafond par jour.
  let recompense = false;
  if (!depart && objet.user_id !== user_id) {
    const debutJour = new Date(); debutJour.setUTCHours(0, 0, 0, 0);
    const [deja, duJour] = await Promise.all([
      supabaseCount(env, 'geocachettes_objets_etapes', { objet_id: `eq.${objet.id}`, geocachette_id: `eq.${cachette.id}`, user_id: `eq.${user_id}`, recompense: 'eq.true' }),
      supabaseCount(env, 'geocachettes_objets_etapes', { user_id: `eq.${user_id}`, recompense: 'eq.true', created_at: `gte.${debutJour.toISOString()}` }),
    ]);
    recompense = deja === 0 && duJour < MAX_DEPOTS_RECOMPENSES_PAR_JOUR;
  }
  const ligne = {
    commune_id: cachette.commune_id, objet_id: objet.id, geocachette_id: cachette.id, user_id, commune_joueur_id: commune_joueur,
    depart, nom_porteur: enTexte(joueur).slice(0, 120), nom_cachette: String(cachette.nom).slice(0, 60), commune_nom: String(communeNom).slice(0, 120),
    lat, lng, distance_metres: etape,
  };
  try {
    await supabaseInsert(env, 'geocachettes_objets_etapes', { ...ligne, recompense });
  } catch {
    // Index unique « recompense » : un dépôt simultané a déjà été récompensé ; l'étape compte quand même.
    recompense = false;
    await supabaseInsert(env, 'geocachettes_objets_etapes', { ...ligne, recompense });
  }

  const resultatXp = recompense
    ? await attribuerXp(env, commune_joueur, user_id, XP_ACTIONS.deposer_objet_voyageur)
    : { xp_gagne: 0, nouveaux_badges: [] as string[] };
  if (!depart && objet.user_id !== user_id) {
    const tache = recompenserCreateurObjet(env, maj, cachette, communeNom, etape).catch((err) => console.warn('Objet voyageur : créateur', err));
    try { c.executionCtx.waitUntil(tache); } catch { /* hors Worker (tests) : la promesse tourne quand même */ }
  }
  return c.json({
    ok: true, reussi: true, depart,
    objet: { id: objet.id, nom: objet.nom, emoji: objet.emoji },
    cachette: { id: cachette.id, nom: cachette.nom, commune_nom: communeNom },
    distance_etape_metres: Math.round(etape), distance_totale_metres: Math.round(Number(maj.distance_metres) || 0), nb_depots: maj.nb_depots,
    ...resultatXp,
  });
}

// La personne qui a créé l'objet : un peu de points (plafonnés par jour), le badge « Grand voyage »
// s'il vient de passer les 100 km, et une notification si elle a activé « Nouvelles chasses au trésor ».
async function recompenserCreateurObjet(env: any, objet: any, cachette: any, communeNom: string, etape: number) {
  const [createur] = await supabaseSelect(env, 'users', {
    select: 'id,notif_chasses', id: `eq.${objet.user_id}`, commune_id: `eq.${objet.commune_id}`, compte_supprime_le: 'is.null',
  });
  if (!createur) return;
  const miens = await supabaseSelect(env, 'geocachettes_objets', { select: 'id', user_id: `eq.${createur.id}`, commune_id: `eq.${objet.commune_id}` });
  const debutJour = new Date(); debutJour.setUTCHours(0, 0, 0, 0);
  const duJour = await supabaseCount(env, 'geocachettes_objets_etapes', {
    objet_id: `in.(${miens.map((m: any) => m.id).join(',')})`, depart: 'eq.false', created_at: `gte.${debutJour.toISOString()}`,
  });
  if (duJour <= MAX_XP_CREATEUR_OBJETS_PAR_JOUR) await attribuerXp(env, objet.commune_id, createur.id, XP_ACTIONS.objet_voyageur_depose_par_autre);
  else await verifierBadges(env, objet.commune_id, createur.id);
  if (!createur.notif_chasses) return;
  const km = (m: number) => (m >= 10_000 ? `${Math.round(m / 1000)} km` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
  await envoyerNotificationAUtilisateurs(env, objet.commune_id, [createur.id],
    `🧳 ${objet.nom} a voyagé !`,
    `Il est arrivé dans « ${cachette.nom} » (${communeNom})${etape >= 100 ? `, ${km(etape)} plus loin` : ''}. ${km(Number(objet.distance_metres) || 0)} parcourus en tout.`,
    lienObjet(objet.id));
}

// ── Signaler (règle 4 : masqué aussitôt, revu par la mairie de la personne qui l'a créé) ──

export async function signalerObjet(c: any, objet: any, commune_joueur: string, user_id: string) {
  const env = c.env;
  if (objet.user_id === user_id) return c.json({ erreur: 'C’est votre objet : archivez-le si besoin.' }, 400);
  try {
    await supabaseInsert(env, 'geocachettes_objets_signalements', { commune_id: objet.commune_id, objet_id: objet.id, user_id, commune_joueur_id: commune_joueur });
  } catch { /* déjà signalé par ce joueur (UNIQUE) : le masquage ci-dessous suffit */ }
  await supabaseUpdate(env, 'geocachettes_objets', { statut: 'masque', updated_at: new Date().toISOString() }, {
    id: `eq.${objet.id}`, statut: 'in.(dans_sac,dans_cachette,perdu)',
  });
  return c.json({ ok: true });
}

// ── Gérer (la personne qui l'a créé ; la mairie de sa commune ou Plateforme-Agora pour un objet masqué) ──

// Supprimer pour de bon : seulement un objet qui n'a JAMAIS voyagé (encore dans le sac de la personne
// qui l'a créé, aucun dépôt, donc aucune étape). Dès qu'il a voyagé, on l'archive : son trajet porte
// aussi les étapes d'autres joueurs, et ces étapes servent aux plafonds de points (règle 6).
// Un objet supprimé ne compte plus dans les 3 créations par semaine : il n'est jamais entré dans le jeu.
export const peutSupprimerObjet = (o: any, user_id: string) =>
  o.user_id === user_id && o.statut === 'dans_sac' && o.porteur_id === user_id && (o.nb_depots ?? 0) === 0;

export async function supprimerObjet(env: any, objet: any, user_id: string) {
  const filtres = {
    id: `eq.${objet.id}`, commune_id: `eq.${objet.commune_id}`, user_id: `eq.${user_id}`,
    statut: 'eq.dans_sac', porteur_id: `eq.${user_id}`, nb_depots: 'eq.0',
  };
  await supabaseDelete(env, 'geocachettes_objets', filtres);
  // Déposé entre-temps depuis un autre téléphone : les filtres l'ont protégé, on le dit.
  return (await supabaseCount(env, 'geocachettes_objets', { id: `eq.${objet.id}` })) === 0;
}

// Où remettre un objet masqué : là où il était (boîte, sac), sinon perdu.
const statutRetabli = (o: any) => (o.geocachette_id ? 'dans_cachette' : o.porteur_id ? 'dans_sac' : 'perdu');

export async function changerEtatObjet(env: any, objet: any, action: 'perdu' | 'archiver' | 'remettre') {
  const maintenant = new Date().toISOString();
  if (action === 'remettre') {
    await supabaseDelete(env, 'geocachettes_objets_signalements', { objet_id: `eq.${objet.id}` });
    const [maj] = await supabaseUpdate(env, 'geocachettes_objets', { statut: statutRetabli(objet), updated_at: maintenant }, {
      id: `eq.${objet.id}`, commune_id: `eq.${objet.commune_id}`, statut: 'eq.masque',
    });
    return maj ?? null;
  }
  if (action === 'perdu') {
    const [maj] = await supabaseUpdate(env, 'geocachettes_objets', {
      statut: 'perdu', geocachette_id: null, porteur_id: null, porteur_commune_id: null, pris_le: null, rappel_le: null, updated_at: maintenant,
    }, { id: `eq.${objet.id}`, commune_id: `eq.${objet.commune_id}`, statut: 'in.(dans_cachette,dans_sac)' });
    return maj ?? null;
  }
  // Archiver un objet masqué = signalement fondé : les personnes qui l'ont signalé sont récompensées.
  if (objet.statut === 'masque') {
    const signaleurs = await supabaseSelect(env, 'geocachettes_objets_signalements', { select: 'user_id,commune_joueur_id', objet_id: `eq.${objet.id}` });
    for (const s of signaleurs) {
      await incrementerCompteurUtilisateur(env, s.commune_joueur_id, s.user_id, 'signalements_confirmes');
      await attribuerXp(env, s.commune_joueur_id, s.user_id, XP_ACTIONS.signalement_confirme);
    }
  }
  const [maj] = await supabaseUpdate(env, 'geocachettes_objets', {
    statut: 'archive', porteur_id: null, porteur_commune_id: null, pris_le: null, updated_at: maintenant,
  }, { id: `eq.${objet.id}`, commune_id: `eq.${objet.commune_id}`, statut: 'neq.archive' });
  return maj ?? null;
}

// Objets masqués à revoir (mairie : sa commune ; backoffice : les espaces citoyens), avec le nombre
// de signalements et le nom de la personne qui les a créés.
export async function objetsARevoir(env: any, objets: any[]) {
  if (!objets.length) return [];
  const [signalements, createurs] = await Promise.all([
    supabaseSelectParIds(env, 'geocachettes_objets_signalements', 'objet_id', objets.map((o) => o.id), { select: 'objet_id' }),
    supabaseSelectParIds(env, 'users', 'id', objets.map((o) => o.user_id), { select: `${COLONNES_NOM_PUBLIC},commune_id` }),
  ]);
  const nom = new Map(createurs.map((u: any) => [`${u.commune_id}:${u.id}`, enTexte(u)]));
  return objets.map((o) => ({
    id: o.id, nom: o.nom, mission: o.mission, emoji: o.emoji, statut: o.statut, created_at: o.created_at, nb_depots: o.nb_depots,
    cree_par: nom.get(`${o.commune_id}:${o.user_id}`) ?? 'Un habitant',
    signalements: signalements.filter((s: any) => s.objet_id === o.id).length,
  }));
}

// ── Rappel des 30 jours (cron horaire, petits lots : limite de sous-requêtes) ──

export async function rappelerObjetsDansLesSacs(env: any) {
  const seuil = new Date(Date.now() - JOURS_RAPPEL_SAC * JOUR_MS).toISOString();
  const objets = await supabaseSelect(env, 'geocachettes_objets', {
    select: 'id,nom,emoji,porteur_id,porteur_commune_id,nb_depots', statut: 'eq.dans_sac', pris_le: `lt.${seuil}`, rappel_le: 'is.null',
    order: 'pris_le.asc', limit: '5',
  });
  if (!objets.length) return;
  await supabaseUpdate(env, 'geocachettes_objets', { rappel_le: new Date().toISOString() }, { id: `in.(${objets.map((o: any) => o.id).join(',')})` });
  for (const o of objets) {
    if (!o.porteur_id || !o.porteur_commune_id) continue;
    await envoyerNotificationAUtilisateurs(env, o.porteur_commune_id, [o.porteur_id],
      `🧳 ${o.nom} s’ennuie dans votre sac`,
      o.nb_depots ? 'Déposez-le dans une géocachette pour qu’il continue son voyage.' : 'Déposez-le dans une géocachette du village pour lancer son voyage.',
      lienObjet(o.id)).catch(() => {});
  }
}
