// worker/src/routes/coups_de_main.ts
import { COLONNES_NOM_PUBLIC, nomPublic } from '../lib/nom-public';
import { estGestionnaire } from '../lib/permissions';
import { Hono } from 'hono';
import { z } from 'zod';
import { jwtMiddleware } from '../middleware/jwt';
import { supabaseInsert, supabaseUpdate, supabaseDelete, supabaseSelect } from '../db';
import { attribuerXp, XP_ACTIONS } from '../lib/gamification';
import { envoyerNotificationAUtilisateurs, utilisateursAbonnesA } from '../lib/push';
import { uploaderFichier, deleteObject } from '../storage';
import { photoSuspecte } from '../lib/moderation-image';
import { nettoyerTexteAlternatif, texteAlternatifSchema } from '../lib/texte-alternatif';

const app = new Hono();
app.use('*', jwtMiddleware);

const CATEGORIES_VALIDES = ['bricolage', 'jardinage', 'garde_enfants', 'transport', 'courses', 'informatique', 'cuisine', 'autre'] as const;

const creationSchema = z.object({
  type: z.enum(['offre', 'demande']),
  titre: z.string().min(1).max(150),
  description: z.string().min(1).max(1000),
  categorie: z.enum(CATEGORIES_VALIDES),
  duree_jours: z.number().int().min(1).max(90).default(30),
  contact: z.string().max(300).optional(),
  prix: z.string().max(60).optional(),
  disponibilites: z.string().max(300).optional(),
  photo_r2_key: z.string().optional(),
  // Accessibilité (lot 3) : « Que montre la photo ? », facultatif (lib/texte-alternatif.ts).
  photo_texte_alternatif: texteAlternatifSchema.optional(),
});

// Distinct de creationSchema.partial() : sans le .default(30), pour ne PAS recalculer
// l'expiration quand on modifie juste le titre sans toucher à la durée. photo_r2_key
// .nullable() en plus de .optional() : permet de retirer explicitement une photo déjà
// jointe (PATCH envoie alors null), sans quoi il n'y aurait aucun moyen de l'enlever.
const editionSchema = z.object({
  type: z.enum(['offre', 'demande']).optional(),
  titre: z.string().min(1).max(150).optional(),
  description: z.string().min(1).max(1000).optional(),
  categorie: z.enum(CATEGORIES_VALIDES).optional(),
  duree_jours: z.number().int().min(1).max(90).optional(),
  contact: z.string().max(300).optional(),
  prix: z.string().max(60).optional(),
  disponibilites: z.string().max(300).optional(),
  photo_r2_key: z.string().nullable().optional(),
  photo_texte_alternatif: texteAlternatifSchema.optional(),
  pourvu: z.boolean().optional(),
});

app.get('/', async (c) => {
  const commune_id = c.get('commune_id');
  const type = c.req.query('type');
  const categorie = c.req.query('categorie');

  const filtres: Record<string, string> = {
    select: 'id,user_id,type,titre,description,categorie,contact,prix,disponibilites,photo_url,photo_texte_alternatif,pourvu,expires_at,created_at',
    commune_id: `eq.${commune_id}`,
    expires_at: `gt.${new Date().toISOString()}`,
    order: 'created_at.desc',
  };
  if (type && ['offre', 'demande'].includes(type)) filtres.type = `eq.${type}`;
  if (categorie && CATEGORIES_VALIDES.includes(categorie as any)) filtres.categorie = `eq.${categorie}`;

  const annonces = await supabaseSelect(c.env, 'coups_de_main', filtres);
  if (!annonces.length) return c.json({ annonces: [] });

  const idsAuteurs = [...new Set(annonces.map((a: any) => a.user_id))];
  const idsAnnonces = annonces.map((a: any) => a.id).join(',');
  const [auteurs, reactions, mesInterets, nonLus] = await Promise.all([
    supabaseSelect(c.env, 'users', {
      select: COLONNES_NOM_PUBLIC, commune_id: `eq.${commune_id}`, id: `in.(${idsAuteurs.join(',')})`,
    }),
    supabaseSelect(c.env, 'coups_de_main_reactions', {
      select: 'annonce_id,user_id,emoji', commune_id: `eq.${commune_id}`,
      annonce_id: `in.(${idsAnnonces})`,
    }),
    // Son propre intérêt déjà exprimé : permet au client d'afficher « Modifier / Retirer »
    // au lieu du bouton « Je suis intéressé(e) » (qui répondrait « déjà exprimé »).
    supabaseSelect(c.env, 'coups_de_main_interets', {
      select: 'id,annonce_id,message', commune_id: `eq.${commune_id}`,
      user_id: `eq.${c.get('user_id')}`, annonce_id: `in.(${idsAnnonces})`,
    }),
    // Messages privés non lus (migration 135) : on ne garde ci-dessous que ceux des conversations
    // de l'utilisateur (ses annonces, ou ses intérêts), pour la pastille « 💬 n » de la carte.
    supabaseSelect(c.env, 'coups_de_main_messages', {
      select: 'annonce_id,interet_id', commune_id: `eq.${commune_id}`, annonce_id: `in.(${idsAnnonces})`,
      user_id: `neq.${c.get('user_id')}`, lu_at: 'is.null', masque: 'eq.false',
    }).catch(() => [] as any[]),
  ]);
  const mesIdsInterets = new Set(mesInterets.map((i: any) => i.id));
  const result = annonces.map((a: any) => {
    const auteur = auteurs.find((u: any) => u.id === a.user_id);
    const monInteret = mesInterets.find((i: any) => i.annonce_id === a.id);
    const estAuteur = a.user_id === c.get('user_id');
    return {
      ...a,
      ...(({ prenom: auteur_prenom, nom: auteur_nom }) => ({ auteur_prenom, auteur_nom }))(nomPublic(auteur, c.get('user_id'))),
      reactions: resumerReactions(reactions.filter((r: any) => r.annonce_id === a.id), c.get('user_id')),
      mon_interet: monInteret ? { id: monInteret.id, message: monInteret.message } : null,
      messages_non_lus: nonLus.filter((m: any) => m.annonce_id === a.id && (estAuteur || mesIdsInterets.has(m.interet_id))).length,
    };
  });

  return c.json({ annonces: result, palette_reactions: EMOJIS_REACTION });
});

// Réactions « façon Discord » (2026-11-22, migration 116) : palette fixe d'emojis bienveillants,
// seule source de vérité (renvoyée au client par GET /) — pas d'emoji libre, donc rien à modérer.
// Aucune XP : ajouter/retirer en boucle ne rapporte rien.
const EMOJIS_REACTION = [
  '👍', '❤️', '😂', '😮', '😢', '🙏', '👏', '🎉', '💪', '🤝', '😊', '😍',
  '🔥', '⭐', '🌻', '🌈', '☀️', '👌', '🤗', '😉', '🥰', '💡', '✅', '🍀',
] as const;
const reactionSchema = z.object({ emoji: z.enum(EMOJIS_REACTION) });

// Regroupe par emoji : [{ emoji, total, moi }], le plus populaire d'abord (à égalité : ordre de la palette).
function resumerReactions(lignes: { emoji: string; user_id: string }[], user_id: string) {
  return EMOJIS_REACTION
    .map((emoji) => {
      const siennes = lignes.filter((r) => r.emoji === emoji);
      return { emoji, total: siennes.length, moi: siennes.some((r) => r.user_id === user_id) };
    })
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total);
}

// POST /:id/reactions — ajoute l'emoji s'il n'y est pas encore pour cette personne, le retire sinon.
// Renvoie le résumé à jour de l'annonce, pour que le client redessine sa barre sans tout recharger.
app.post('/:id/reactions', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const annonce_id = c.req.param('id');

  const body = reactionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: 'Réaction non autorisée' }, 400);

  const [annonce] = await supabaseSelect(c.env, 'coups_de_main', {
    select: 'id', commune_id: `eq.${commune_id}`, id: `eq.${annonce_id}`,
  });
  if (!annonce) return c.json({ erreur: 'Annonce introuvable' }, 404);

  const [existante] = await supabaseSelect(c.env, 'coups_de_main_reactions', {
    select: 'id', commune_id: `eq.${commune_id}`, annonce_id: `eq.${annonce_id}`,
    user_id: `eq.${user_id}`, emoji: `eq.${body.data.emoji}`,
  });
  if (existante) {
    await supabaseDelete(c.env, 'coups_de_main_reactions', { id: `eq.${existante.id}`, commune_id: `eq.${commune_id}` });
  } else {
    await supabaseInsert(c.env, 'coups_de_main_reactions', { commune_id, annonce_id, user_id, emoji: body.data.emoji });
  }

  const lignes = await supabaseSelect(c.env, 'coups_de_main_reactions', {
    select: 'user_id,emoji', commune_id: `eq.${commune_id}`, annonce_id: `eq.${annonce_id}`,
  });
  return c.json({ reactions: resumerReactions(lignes, user_id) });
});

app.post('/', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  const body = creationSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const data = body.data;

  const expires_at = new Date(Date.now() + data.duree_jours * 24 * 3600 * 1000).toISOString();

  const [annonce] = await supabaseInsert(c.env, 'coups_de_main', {
    commune_id, user_id, type: data.type, titre: data.titre,
    description: data.description, categorie: data.categorie, expires_at,
    contact: data.contact?.trim() || null,
    prix: data.prix?.trim() || null,
    disponibilites: data.disponibilites?.trim() || null,
    photo_r2_key: data.photo_r2_key ?? null,
    photo_url: data.photo_r2_key ? `${c.env.R2_PUBLIC_BASE}/${data.photo_r2_key}` : null,
    photo_texte_alternatif: data.photo_r2_key ? nettoyerTexteAlternatif(data.photo_texte_alternatif) : null,
  });

  const resultatXp = await attribuerXp(c.env, commune_id, user_id, XP_ACTIONS.publier_annonce);

  c.executionCtx.waitUntil((async () => {
    const abonnes = await utilisateursAbonnesA(c.env, commune_id, 'notif_entraide');
    await envoyerNotificationAUtilisateurs(
      c.env, commune_id, abonnes.filter((id: string) => id !== user_id),
      data.type === 'offre' ? '🤲 Nouvelle offre d\'entraide' : '🙏 Nouvelle demande d\'entraide',
      data.titre, `/index.html?onglet=coups-de-main&type=annonce&id=${annonce.id}`,
    );
  })());

  return c.json({ annonce_id: annonce.id, ...resultatXp }, 201);
});

// PATCH /:id — modifier sa propre annonce (ou n'importe laquelle pour un gestionnaire).
app.patch('/:id', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const role = c.get('role');
  const annonce_id = c.req.param('id');

  const [annonce] = await supabaseSelect(c.env, 'coups_de_main', {
    select: 'id,user_id,photo_r2_key', commune_id: `eq.${commune_id}`, id: `eq.${annonce_id}`,
  });
  if (!annonce) return c.json({ erreur: 'Annonce introuvable' }, 404);
  if (annonce.user_id !== user_id && !estGestionnaire(role)) {
    return c.json({ erreur: 'Vous ne pouvez modifier que vos propres annonces' }, 403);
  }

  const body = editionSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const data = body.data;

  const patch: Record<string, unknown> = {};
  if (data.type) patch.type = data.type;
  if (data.titre) patch.titre = data.titre;
  if (data.description) patch.description = data.description;
  if (data.categorie) patch.categorie = data.categorie;
  if (data.contact !== undefined) patch.contact = data.contact.trim() || null;
  if (data.prix !== undefined) patch.prix = data.prix.trim() || null;
  if (data.disponibilites !== undefined) patch.disponibilites = data.disponibilites.trim() || null;
  if (data.pourvu !== undefined) patch.pourvu = data.pourvu;
  // duree_jours fournie = on repart de maintenant pour recalculer l'expiration.
  if (data.duree_jours) patch.expires_at = new Date(Date.now() + data.duree_jours * 24 * 3600 * 1000).toISOString();
  // photo_r2_key fournie (même null = retrait explicite) : remplace l'ancienne, en supprimant
  // l'objet R2 devenu orphelin pour ne pas accumuler de fichiers inutiles.
  if (data.photo_r2_key !== undefined) {
    if (annonce.photo_r2_key) await deleteObject(c.env, annonce.photo_r2_key);
    patch.photo_r2_key = data.photo_r2_key;
    patch.photo_url = data.photo_r2_key ? `${c.env.R2_PUBLIC_BASE}/${data.photo_r2_key}` : null;
    // Photo changée ou retirée : l'ancienne description ne la décrit plus.
    if (data.photo_texte_alternatif === undefined) patch.photo_texte_alternatif = null;
  }
  if (data.photo_texte_alternatif !== undefined) patch.photo_texte_alternatif = nettoyerTexteAlternatif(data.photo_texte_alternatif);
  if (Object.keys(patch).length === 0) return c.json({ erreur: 'Aucun champ à modifier' }, 400);

  await supabaseUpdate(c.env, 'coups_de_main', patch, { id: `eq.${annonce_id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

app.delete('/:id', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const role = c.get('role');
  const annonce_id = c.req.param('id');

  const [annonce] = await supabaseSelect(c.env, 'coups_de_main', {
    select: 'id,user_id,photo_r2_key',
    commune_id: `eq.${commune_id}`, id: `eq.${annonce_id}`,
  });
  if (!annonce) return c.json({ erreur: 'Annonce introuvable' }, 404);
  if (annonce.user_id !== user_id && !estGestionnaire(role)) {
    return c.json({ erreur: 'Non autorisé' }, 403);
  }

  if (annonce.photo_r2_key) await deleteObject(c.env, annonce.photo_r2_key);
  await supabaseDelete(c.env, 'coups_de_main', { id: `eq.${annonce_id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

// POST /upload — photo unique (optionnelle) jointe à une annonce, même modération IA que les
// autres points d'upload (voir lib/moderation-image.ts, communes en formule Accompagné/Premium).
app.post('/upload', async (c) => {
  const commune_id = c.get('commune_id');
  const contentType = c.req.header('Content-Type') || '';
  if (!/^image\/(jpeg|png|webp)$/.test(contentType)) {
    return c.json({ erreur: 'Type de fichier non autorisé (jpeg/png/webp uniquement)' }, 400);
  }

  const donnees = await c.req.arrayBuffer();
  if (donnees.byteLength > 8 * 1024 * 1024) {
    return c.json({ erreur: 'Image trop lourde (max 8 Mo)' }, 400);
  }
  if (await photoSuspecte(c.env, commune_id, donnees, contentType)) {
    return c.json({ erreur: 'Cette photo ne respecte pas nos règles de contenu et n\'a pas été acceptée.' }, 422);
  }

  const extension = contentType.split('/')[1];
  const key = `${commune_id}/coups-de-main/${crypto.randomUUID()}.${extension}`;
  const url = await uploaderFichier(c.env, key, donnees, contentType);
  return c.json({ key, url });
});

// POST /:id/interet — exprime un intérêt privé pour une annonce : jamais d'exposition
// publique d'un numéro de téléphone, seul l'auteur de l'annonce voit qui est intéressé et le
// message laissé (voir GET /:id/interets ci-dessous). Une seule fois par personne et par
// annonce (contrainte UNIQUE en base) — pas une question d'XP à farmer, juste pour ne pas
// spammer l'auteur de notifications si quelqu'un re-clique plusieurs fois.
const interetSchema = z.object({ message: z.string().max(500).optional() });

app.post('/:id/interet', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const annonce_id = c.req.param('id');

  const [annonce] = await supabaseSelect(c.env, 'coups_de_main', {
    select: 'id,user_id,titre', commune_id: `eq.${commune_id}`, id: `eq.${annonce_id}`,
  });
  if (!annonce) return c.json({ erreur: 'Annonce introuvable' }, 404);
  if (annonce.user_id === user_id) {
    return c.json({ erreur: 'Vous ne pouvez pas exprimer un intérêt pour votre propre annonce' }, 400);
  }

  const body = interetSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [dejaEnvoye] = await supabaseSelect(c.env, 'coups_de_main_interets', {
    select: 'id', annonce_id: `eq.${annonce_id}`, user_id: `eq.${user_id}`,
  });
  if (dejaEnvoye) return c.json({ erreur: 'Vous avez déjà exprimé votre intérêt pour cette annonce' }, 400);

  const [interet] = await supabaseInsert(c.env, 'coups_de_main_interets', {
    commune_id, annonce_id, user_id, message: body.data.message?.trim() || null,
  });

  c.executionCtx.waitUntil(envoyerNotificationAUtilisateurs(
    c.env, commune_id, [annonce.user_id],
    '🙋 Quelqu\'un est intéressé par votre annonce', annonce.titre,
    `/index.html?onglet=coups-de-main&type=annonce&id=${annonce_id}`,
  ));

  // id : le client ouvre ensuite la conversation avec l'auteur sans recharger la liste.
  return c.json({ ok: true, id: interet?.id ?? null }, 201);
});

// PATCH /:id/interet — modifier le message de son propre intérêt. Pas de nouvelle notification
// (l'auteur voit le message à jour dans sa liste) : modifier en boucle ne le harcèle pas.
app.patch('/:id/interet', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const annonce_id = c.req.param('id');

  const body = interetSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [interet] = await supabaseSelect(c.env, 'coups_de_main_interets', {
    select: 'id', commune_id: `eq.${commune_id}`, annonce_id: `eq.${annonce_id}`, user_id: `eq.${user_id}`,
  });
  if (!interet) return c.json({ erreur: 'Aucun intérêt à modifier' }, 404);

  await supabaseUpdate(c.env, 'coups_de_main_interets', { message: body.data.message?.trim() || null },
    { id: `eq.${interet.id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

// DELETE /:id/interet — retirer son intérêt (l'auteur ne le voit plus dans sa liste).
app.delete('/:id/interet', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const annonce_id = c.req.param('id');

  const [interet] = await supabaseSelect(c.env, 'coups_de_main_interets', {
    select: 'id', commune_id: `eq.${commune_id}`, annonce_id: `eq.${annonce_id}`, user_id: `eq.${user_id}`,
  });
  if (!interet) return c.json({ erreur: 'Aucun intérêt à retirer' }, 404);

  await supabaseDelete(c.env, 'coups_de_main_interets', { id: `eq.${interet.id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

// GET /:id/interets — réservé à l'auteur de l'annonce (ou un gestionnaire) : c'est la seule
// manière de voir qui a exprimé un intérêt et de lire les messages/coordonnées volontairement
// laissés — jamais exposé publiquement, contrairement à l'ancien champ "contact".
app.get('/:id/interets', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const role = c.get('role');
  const annonce_id = c.req.param('id');

  const [annonce] = await supabaseSelect(c.env, 'coups_de_main', {
    select: 'id,user_id', commune_id: `eq.${commune_id}`, id: `eq.${annonce_id}`,
  });
  if (!annonce) return c.json({ erreur: 'Annonce introuvable' }, 404);
  if (annonce.user_id !== user_id && !estGestionnaire(role)) {
    return c.json({ erreur: 'Réservé à l\'auteur de l\'annonce' }, 403);
  }

  const interets = await supabaseSelect(c.env, 'coups_de_main_interets', {
    select: 'id,user_id,message,conversation_fermee,created_at', commune_id: `eq.${commune_id}`,
    annonce_id: `eq.${annonce_id}`, order: 'created_at.asc',
  });
  if (!interets.length) return c.json({ interets: [] });

  const idsUsers = [...new Set(interets.map((i: any) => i.user_id))];
  const utilisateurs = await supabaseSelect(c.env, 'users', {
    select: 'id,prenom,nom', commune_id: `eq.${commune_id}`, id: `in.(${idsUsers.join(',')})`,
  });
  // Conversations (migration 135) : l'auteur voit combien de messages il n'a pas lus dans chacune ;
  // un gestionnaire ne voit QUE les messages signalés (revue mairie), jamais le reste d'un échange privé.
  const estAuteur = annonce.user_id === user_id;
  const messages = await supabaseSelect(c.env, 'coups_de_main_messages', {
    select: 'id,interet_id,user_id,texte,masque,lu_at', commune_id: `eq.${commune_id}`, annonce_id: `eq.${annonce_id}`,
    order: 'created_at.asc',
  });
  const result = interets.map((i: any) => {
    const u = utilisateurs.find((u: any) => u.id === i.user_id);
    const siens = messages.filter((m: any) => m.interet_id === i.id);
    return {
      ...i, prenom: u?.prenom ?? '?', nom: u?.nom ?? '',
      conversation_fermee: !!i.conversation_fermee,
      nb_messages: estAuteur ? siens.filter((m: any) => !m.masque).length : undefined,
      non_lus: estAuteur ? siens.filter((m: any) => m.user_id !== user_id && !m.lu_at && !m.masque).length : undefined,
      messages_signales: estGestionnaire(role)
        ? siens.filter((m: any) => m.masque).map((m: any) => ({ id: m.id, texte: m.texte, de_l_auteur: m.user_id === annonce.user_id }))
        : undefined,
    };
  });

  return c.json({ interets: result });
});

// ── Conversation privée auteur ↔ personne intéressée (2026-12-03, migration 135) ──
// Une conversation par intérêt, visible de ces DEUX personnes seulement (pas même d'un gestionnaire,
// qui ne voit qu'un message signalé). Chaque message notifie l'autre. Règle 4 : le destinataire peut
// signaler un message → masqué tout de suite, conversation fermée, mairie notifiée pour trancher.
// Pas d'XP. Anti-insistance : 20 messages par personne et par conversation sur 24 heures.
const MESSAGES_PAR_JOUR = 20;
const messageSchema = z.object({ texte: z.string().trim().min(1).max(1000) });

// Annonce + intérêt de la commune, et seulement si l'utilisateur est l'un des deux participants.
async function conversation(c: any, annonce_id: string, interet_id: string) {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const [[annonce], [interet]] = await Promise.all([
    supabaseSelect(c.env, 'coups_de_main', { select: 'id,user_id,titre', commune_id: `eq.${commune_id}`, id: `eq.${annonce_id}` }),
    supabaseSelect(c.env, 'coups_de_main_interets', {
      select: 'id,user_id,conversation_fermee', commune_id: `eq.${commune_id}`, annonce_id: `eq.${annonce_id}`, id: `eq.${interet_id}`,
    }),
  ]);
  if (!annonce || !interet || (user_id !== annonce.user_id && user_id !== interet.user_id)) return null;
  return { annonce, interet, autre: user_id === annonce.user_id ? interet.user_id : annonce.user_id };
}

const lienAnnonce = (annonce_id: string) => `/index.html?onglet=coups-de-main&type=annonce&id=${annonce_id}`;

// GET /:id/interets/:interetId/messages — le fil, du plus ancien au plus récent ; marque comme lus
// les messages reçus. Un message signalé n'est plus montré (ni à l'un ni à l'autre) : seulement sa place.
app.get('/:id/interets/:interetId/messages', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const conv = await conversation(c, c.req.param('id'), c.req.param('interetId'));
  if (!conv) return c.json({ erreur: 'Conversation introuvable' }, 404);

  const messages = await supabaseSelect(c.env, 'coups_de_main_messages', {
    select: 'id,user_id,texte,masque,created_at', commune_id: `eq.${commune_id}`, interet_id: `eq.${conv.interet.id}`,
    order: 'created_at.asc',
  });
  if (messages.some((m: any) => m.user_id !== user_id)) {
    await supabaseUpdate(c.env, 'coups_de_main_messages', { lu_at: new Date().toISOString() }, {
      commune_id: `eq.${commune_id}`, interet_id: `eq.${conv.interet.id}`, user_id: `neq.${user_id}`, lu_at: 'is.null',
    });
  }
  return c.json({
    messages: messages.map((m: any) => ({
      id: m.id, moi: m.user_id === user_id, masque: !!m.masque, texte: m.masque ? null : m.texte, created_at: m.created_at,
    })),
    fermee: !!conv.interet.conversation_fermee,
  });
});

// POST /:id/interets/:interetId/messages — écrire à l'autre personne (notifiée).
app.post('/:id/interets/:interetId/messages', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const conv = await conversation(c, c.req.param('id'), c.req.param('interetId'));
  if (!conv) return c.json({ erreur: 'Conversation introuvable' }, 404);
  if (conv.interet.conversation_fermee) {
    return c.json({ erreur: 'Conversation fermée après un signalement : la mairie l’examine.' }, 403);
  }
  const body = messageSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: 'Message vide ou trop long (1 000 caractères maximum).' }, 400);

  const depuis = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const recents = await supabaseSelect(c.env, 'coups_de_main_messages', {
    select: 'id', commune_id: `eq.${commune_id}`, interet_id: `eq.${conv.interet.id}`,
    user_id: `eq.${user_id}`, created_at: `gte.${depuis}`,
  });
  if (recents.length >= MESSAGES_PAR_JOUR) {
    return c.json({ erreur: 'Vous avez déjà envoyé beaucoup de messages aujourd’hui : laissez le temps de répondre.' }, 429);
  }

  const [message] = await supabaseInsert(c.env, 'coups_de_main_messages', {
    commune_id, annonce_id: conv.annonce.id, interet_id: conv.interet.id, user_id, texte: body.data.texte,
  });
  c.executionCtx.waitUntil(envoyerNotificationAUtilisateurs(
    c.env, commune_id, [conv.autre], '💬 Nouveau message — Entraide', conv.annonce.titre, lienAnnonce(conv.annonce.id),
  ).catch(() => {}));

  return c.json({ message: { id: message?.id, moi: true, masque: false, texte: body.data.texte, created_at: message?.created_at ?? new Date().toISOString() } }, 201);
});

// POST /:id/messages/:messageId/signaler — par le DESTINATAIRE seulement : masqué tout de suite,
// conversation fermée, gestionnaires notifiés (règle 4).
app.post('/:id/messages/:messageId/signaler', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const [message] = await supabaseSelect(c.env, 'coups_de_main_messages', {
    select: 'id,interet_id,user_id', commune_id: `eq.${commune_id}`, annonce_id: `eq.${c.req.param('id')}`, id: `eq.${c.req.param('messageId')}`,
  });
  if (!message) return c.json({ erreur: 'Message introuvable' }, 404);
  const conv = await conversation(c, c.req.param('id'), message.interet_id);
  if (!conv || message.user_id === user_id) return c.json({ erreur: 'Message introuvable' }, 404);

  await Promise.all([
    supabaseUpdate(c.env, 'coups_de_main_messages', { masque: true, signale_par: user_id }, { id: `eq.${message.id}`, commune_id: `eq.${commune_id}` }),
    supabaseUpdate(c.env, 'coups_de_main_interets', { conversation_fermee: true }, { id: `eq.${conv.interet.id}`, commune_id: `eq.${commune_id}` }),
  ]);
  c.executionCtx.waitUntil((async () => {
    const gestionnaires = await supabaseSelect(c.env, 'users', {
      select: 'id', commune_id: `eq.${commune_id}`, role: 'in.(admin,elu,maire,superadmin)', notif_signalements: 'eq.true',
    });
    await envoyerNotificationAUtilisateurs(
      c.env, commune_id, gestionnaires.map((g: any) => g.id).filter((id: string) => id !== user_id),
      '⚠️ Message signalé — Entraide', conv.annonce.titre, lienAnnonce(conv.annonce.id),
    );
  })().catch(() => {}));
  return c.json({ ok: true });
});

// Revue mairie d'un message signalé : rétablir (la conversation rouvre) ou supprimer (signalement
// fondé : la conversation reste fermée).
async function messageSignale(c: any) {
  if (!estGestionnaire(c.get('role'))) return { erreur: c.json({ erreur: 'Réservé à la mairie' }, 403) };
  const [message] = await supabaseSelect(c.env, 'coups_de_main_messages', {
    select: 'id,interet_id', commune_id: `eq.${c.get('commune_id')}`, annonce_id: `eq.${c.req.param('id')}`,
    id: `eq.${c.req.param('messageId')}`, masque: 'eq.true',
  });
  if (!message) return { erreur: c.json({ erreur: 'Message signalé introuvable' }, 404) };
  return { message };
}

app.post('/:id/messages/:messageId/retablir', async (c) => {
  const { erreur, message } = await messageSignale(c);
  if (erreur) return erreur;
  const commune_id = c.get('commune_id');
  await supabaseUpdate(c.env, 'coups_de_main_messages', { masque: false, signale_par: null }, { id: `eq.${message.id}`, commune_id: `eq.${commune_id}` });
  const encore = await supabaseSelect(c.env, 'coups_de_main_messages', {
    select: 'id', commune_id: `eq.${commune_id}`, interet_id: `eq.${message.interet_id}`, masque: 'eq.true',
  });
  if (!encore.length) {
    await supabaseUpdate(c.env, 'coups_de_main_interets', { conversation_fermee: false }, { id: `eq.${message.interet_id}`, commune_id: `eq.${commune_id}` });
  }
  return c.json({ ok: true });
});

app.delete('/:id/messages/:messageId', async (c) => {
  const { erreur, message } = await messageSignale(c);
  if (erreur) return erreur;
  await supabaseDelete(c.env, 'coups_de_main_messages', { id: `eq.${message.id}`, commune_id: `eq.${c.get('commune_id')}` });
  return c.json({ ok: true });
});

export default app;
