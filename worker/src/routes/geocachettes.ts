// worker/src/routes/geocachettes.ts
// Géocachettes dans SA commune (lot 1, migration 138) : la carte, la fiche et son registre, trouver,
// signaler, créer (validée par la mairie, ou par Plateforme-Agora en espace citoyen), l'étiquette à
// imprimer, et la gestion par la mairie. Monté derrière l'onglet « Explorer » (chasse_tresor) ; le
// commune_id vient TOUJOURS du jeton. Les autres communes et les Explorateurs passent par
// routes/jeux_ailleurs.ts ; la logique commune est dans lib/geocachettes.ts.
import { Hono } from 'hono';
import { jwtMiddleware } from '../middleware/jwt';
import { supabaseSelect, supabaseInsert, supabaseCount } from '../db';
import { uploaderFichier } from '../storage';
import { estGestionnaire } from '../lib/permissions';
import { photoSuspecte } from '../lib/moderation-image';
import { distanceMetres } from '../lib/geo';
import { envoyerNotificationAUtilisateurs, utilisateursAbonnesA } from '../lib/push';
import { genererQrSvgUrl } from '../lib/qr-url';
import { badgePremierDuVillage } from '../lib/eveil-village';
import { nomPublic, COLONNES_NOM_PUBLIC } from '../lib/nom-public';
import {
  COLONNES_JOUEUR, COLONNES_GESTION, MOTIFS_REFUS_GEOCACHETTE, DISTANCE_MIN_ENTRE_CACHETTES_M, MAX_EN_ATTENTE_PAR_PERSONNE,
  MAX_CREATIONS_PAR_SEMAINE, RAYON_GEOCACHETTE_M, creationSchema, decisionSchema, etatSchema, signalementSchema, trouverSchema,
  genererCodeCachette, etatTrouvailles, projeterCachette, ficheCachette, trouverCachette, signalerCachette,
  deciderCachette, changerEtatCachette, collectionGeocachettes, statsCachette, statsCommuneGeocachettes,
} from '../lib/geocachettes';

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
    lat: Number(c.lat), lng: Number(c.lng), created_at: c.created_at, nb_trouveurs: nb.get(c.id) ?? 0,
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
      ? supabaseCount(c.env, 'geocachettes', { commune_id: `eq.${commune_id}`, statut: 'in.(en_attente,masquee,pause)' })
      : Promise.resolve(0),
  ]);
  const etat = await etatTrouvailles(c.env, [...actives, ...miennes].map((x: any) => x.id), user_id);
  return c.json({
    cachettes: actives.map((x: any) => projeterCachette(x, user_id, etat)),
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

// POST / — cacher une boîte. Celle d'un gestionnaire est publiée aussitôt ; celle d'un habitant
// attend la mairie (espace officiel) ou Plateforme-Agora (espace citoyen, sans mairie équipée).
app.post('/', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const role = c.get('role');
  const corps = creationSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) {
    const premier = corps.error.issues[0];
    return c.json({ erreur: premier?.message ?? 'Formulaire incomplet', champ: premier?.path?.[0] ?? null }, 400);
  }
  const d = corps.data;
  if (d.photo_r2_key && !d.photo_r2_key.startsWith(`${commune_id}/geocachettes/`)) {
    return c.json({ erreur: 'Photo invalide : renvoyez-la.' }, 400);
  }
  const gestionnaire = estGestionnaire(role);

  const ilYa7Jours = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const [[commune], voisines, enAttente, recentes] = await Promise.all([
    supabaseSelect(c.env, 'communes', { select: 'espace_officiel', id: `eq.${commune_id}` }),
    supabaseSelect(c.env, 'geocachettes', { select: 'id,nom,lat,lng', commune_id: `eq.${commune_id}`, statut: 'in.(active,pause,en_attente)', limit: '1000' }),
    supabaseCount(c.env, 'geocachettes', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, statut: 'eq.en_attente' }),
    supabaseCount(c.env, 'geocachettes', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, created_at: `gte.${ilYa7Jours}` }),
  ]);
  if (!gestionnaire && enAttente >= MAX_EN_ATTENTE_PAR_PERSONNE) {
    return c.json({ erreur: `Vous avez déjà ${enAttente} cachettes en attente de validation : attendez la réponse avant d'en cacher d'autres.` }, 429);
  }
  if (!gestionnaire && recentes >= MAX_CREATIONS_PAR_SEMAINE) {
    return c.json({ erreur: `${MAX_CREATIONS_PAR_SEMAINE} cachettes en 7 jours au plus : laissez aux autres le plaisir d'en cacher !` }, 429);
  }
  const tropProche = voisines.find((v: any) => distanceMetres(d.lat, d.lng, Number(v.lat), Number(v.lng)) < DISTANCE_MIN_ENTRE_CACHETTES_M);
  if (tropProche) {
    return c.json({ erreur: `Trop près de la cachette « ${tropProche.nom} » : éloignez-vous d'au moins ${DISTANCE_MIN_ENTRE_CACHETTES_M} m.`, champ: 'position' }, 409);
  }

  const maintenant = new Date().toISOString();
  const ligne = {
    commune_id, user_id, nom: d.nom, histoire: d.histoire, indice: d.indice, taille: d.taille, difficulte: d.difficulte,
    en_famille: d.en_famille, accessible: d.accessible, courte: d.courte, badge_emoji: d.badge_emoji,
    lat: d.lat, lng: d.lng, precision_metres: d.precision_metres ?? null,
    photo_r2_key: d.photo_r2_key ?? null, photo_url: d.photo_r2_key ? `${c.env.R2_PUBLIC_BASE}/${d.photo_r2_key}` : null,
    photo_description: d.photo_r2_key ? d.photo_description : null,
    statut: gestionnaire ? 'active' : 'en_attente',
    validation: gestionnaire || commune?.espace_officiel !== false ? 'mairie' : 'plateforme',
    decide_le: gestionnaire ? maintenant : null,
    engagement_le: maintenant,
  };
  // Code unique : une collision (1 chance sur un milliard par cachette) relance un tirage.
  let cachette: any = null;
  for (let essai = 0; essai < 3 && !cachette; essai++) {
    try { [cachette] = await supabaseInsert(c.env, 'geocachettes', { ...ligne, code: genererCodeCachette() }); } catch (err) { if (essai === 2) throw err; }
  }

  let nouveaux_badges: string[] = [];
  if (gestionnaire) {
    const tache = deciderApresPublicationDirecte(c.env, cachette).catch((err) => console.warn('Géocachette : publication', err));
    try { c.executionCtx.waitUntil(tache); } catch { /* tests */ }
    const premier = await badgePremierDuVillage(c.env, commune_id, user_id, 'geocachettes', { statut: 'eq.active' });
    if (premier) nouveaux_badges = [premier];
  } else if (ligne.validation === 'mairie') {
    const tache = prevenirLaMairie(c.env, commune_id, user_id, cachette).catch((err) => console.warn('Géocachette : mairie', err));
    try { c.executionCtx.waitUntil(tache); } catch { /* tests */ }
  }
  return c.json({ ok: true, id: cachette.id, statut: cachette.statut, validation: cachette.validation, nouveaux_badges }, 201);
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
    select: 'id', commune_id: `eq.${commune_id}`, role: 'in.(admin,elu,maire)', compte_supprime_le: 'is.null',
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
  return c.json({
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
  // Statistiques (lot 3) : seulement pour la personne qui l'a cachée et la mairie, une fois la boîte
  // passée en ligne (avant, il n'y a rien à compter).
  const avecStats = (proprio || gestion) && ['active', 'pause', 'masquee', 'archivee'].includes(cachette.statut);
  const [fiche, mesSignalements, stats] = await Promise.all([
    ficheCachette(c.env, cachette, user_id),
    supabaseSelect(c.env, 'geocachettes_signalements', { select: 'type', geocachette_id: `eq.${cachette.id}`, user_id: `eq.${user_id}` }),
    avecStats ? statsCachette(c.env, cachette) : Promise.resolve(null),
  ]);
  return c.json({
    ...fiche,
    mes_signalements: mesSignalements.map((s: any) => s.type),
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
  if (!cachette) return c.json({ erreur: 'Géocachette introuvable' }, 404);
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
