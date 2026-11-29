// worker/src/routes/mur.ts
import { COLONNES_NOM_PUBLIC, nomPublic } from '../lib/nom-public';
import { estGestionnaire } from '../lib/permissions';
import { Hono } from 'hono';
import { z } from 'zod';
import { jwtMiddleware } from '../middleware/jwt';
import { supabaseInsert, supabaseUpdate, supabaseDelete, supabaseSelect, supabaseUpsert } from '../db';
import { attribuerXp, XP_ACTIONS, incrementerCompteurUtilisateur } from '../lib/gamification';
import { envoyerNotificationAUtilisateurs, utilisateursAbonnesA } from '../lib/push';
import {
  retirerPublication, noterRestauration, motifsRetrait, CLES_MOTIFS, DUREES_SUSPENSION,
  suspendreHabitantMur, leverSuspensionMur, suspensionMurEnCours,
} from '../lib/moderation-publications';
import { texteSuspect } from '../lib/moderation-texte';

const app = new Hono();
app.use('*', jwtMiddleware);

const creationPostSchema = z.object({
  contenu: z.string().min(1).max(2000),
});
const creationCommentaireSchema = z.object({
  contenu: z.string().min(1).max(500),
});
const reactionSchema = z.object({
  type: z.enum(['jaime', 'jadore', 'utile']),
});

// Garde-fous du 2026-11-28 (migration 124), suivis dans mur_activite_jour, qui survit à la
// suppression d'un message : 5 messages par jour et par habitant ; points du mur une seule fois
// par jour (règle n°6, publier/supprimer en boucle ne rapporte plus rien) ; notification aux
// abonnés au plus une fois par heure et par habitant. La mairie n'est pas limitée.
export const MAX_MESSAGES_MUR_JOUR = 5;
const DELAI_NOTIFICATION_MUR_MS = 3600 * 1000;
// Réponse à un message : l'auteur est prévenu au plus une fois par heure et par message (2026-11-28).
const DELAI_NOTIFICATION_REPONSE_MS = 3600 * 1000;
const jourParis = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

// Modération du mur (migration 125) : un habitant suspendu par la mairie ne publie ni ne commente
// plus jusqu'à la date incluse. Message d'erreur (motif compris) si suspendu, sinon null.
async function messageSuspension(c: any): Promise<string | null> {
  if (estGestionnaire(c.get('role'))) return null;
  const [moi] = await supabaseSelect(c.env, 'users', {
    select: 'mur_suspendu_jusqu,mur_suspension_motif', commune_id: `eq.${c.get('commune_id')}`, id: `eq.${c.get('user_id')}`,
  });
  if (!suspensionMurEnCours(moi ?? {})) return null;
  const date = new Date(`${moi.mur_suspendu_jusqu}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
  return `La mairie a suspendu votre accès au Mur des voisins jusqu'au ${date} inclus (vous avez reçu le motif par email).`;
}

// Filtre automatique (lib/moderation-texte.ts) : jamais pour la mairie.
const MESSAGE_MASQUE_AUTO = 'Votre texte a été mis en attente : notre filtre automatique y a détecté un contenu possiblement contraire à la charte de publication. La mairie va le vérifier.';
const retraitSchema = z.object({ motif: z.enum(CLES_MOTIFS), precision: z.string().trim().max(500).optional() })
  .refine((d) => d.motif !== 'autre' || !!d.precision, { message: 'Précisez le motif', path: ['precision'] });
const suspensionSchema = z.object({
  jours: z.number().int().refine((j) => (DUREES_SUSPENSION as readonly number[]).includes(j), 'Durée : 7, 30 ou 90 jours'),
  motif: z.enum(CLES_MOTIFS),
  precision: z.string().trim().max(500).optional(),
}).refine((d) => d.motif !== 'autre' || !!d.precision, { message: 'Précisez le motif', path: ['precision'] });

app.get('/', async (c) => {
  const commune_id = c.get('commune_id');
  const curseur = c.req.query('curseur');

  const filtres: Record<string, string> = {
    select: 'id,user_id,contenu,created_at',
    commune_id: `eq.${commune_id}`,
    statut: 'eq.visible',
    order: 'created_at.desc',
    limit: '20',
  };
  if (curseur) filtres.created_at = `lt.${curseur}`;

  const posts = await supabaseSelect(c.env, 'posts', filtres);
  const ids = posts.map((p: any) => p.id);
  if (!ids.length) return c.json({ posts: [] });

  const user_id = c.get('user_id');
  const gestionnaire = estGestionnaire(c.get('role'));
  // « Disparaît dans 18 h » : même règle que purgerMur (worker/src/cron.ts), réglage mur_duree de la
  // commune, 48 h par défaut ; rien pour une démo (acces_libre), dont le contenu est permanent.
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'mur_duree,acces_libre', id: `eq.${commune_id}` });
  const dureeMs = (commune?.mur_duree === '24h' ? 24 : 48) * 3600 * 1000;
  const expireLe = (creeLe: string) => (commune?.acces_libre ? null : new Date(new Date(creeLe).getTime() + dureeMs).toISOString());
  const [tousCommentaires, reactions, mesSignalements] = await Promise.all([
    supabaseSelect(c.env, 'comments', {
      select: 'id,post_id,user_id,contenu,created_at,statut,masque_auto',
      commune_id: `eq.${commune_id}`,
      post_id: `in.(${ids.join(',')})`,
      order: 'created_at.asc',
    }),
    supabaseSelect(c.env, 'reactions', {
      select: 'post_id,user_id,type',
      commune_id: `eq.${commune_id}`,
      post_id: `in.(${ids.join(',')})`,
    }),
    supabaseSelect(c.env, 'mur_signalements', {
      select: 'post_id',
      commune_id: `eq.${commune_id}`,
      post_id: `in.(${ids.join(',')})`,
      user_id: `eq.${user_id}`,
    }),
  ]);
  // Commentaire masqué après signalement : visible de la seule mairie, qui tranche.
  const commentaires = gestionnaire ? tousCommentaires : tousCommentaires.filter((cm: any) => cm.statut !== 'masquee');
  const idsCommentaires = commentaires.map((cm: any) => cm.id);
  const motifsCommentaires = gestionnaire
    ? await motifsRetrait(c.env, commune_id, 'comment_id', commentaires.filter((cm: any) => cm.statut === 'masquee').map((cm: any) => cm.id))
    : new Map();
  const mesCommentairesSignales = new Set(idsCommentaires.length ? (await supabaseSelect(c.env, 'mur_commentaires_signalements', {
    select: 'comment_id', commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, comment_id: `in.(${idsCommentaires.join(',')})`,
  })).map((x: any) => x.comment_id) : []);
  // Auteurs des posts ET des commentaires (les commentaires ne sont connus qu'une fois
  // commentaires résolu ci-dessus, d'où cette requête séparée plutôt qu'en parallèle).
  const idsAuteurs = [...new Set([...posts.map((p: any) => p.user_id), ...commentaires.map((cm: any) => cm.user_id)])];
  const auteurs = await supabaseSelect(c.env, 'users', {
    select: COLONNES_NOM_PUBLIC,
    commune_id: `eq.${commune_id}`,
    id: `in.(${idsAuteurs.join(',')})`,
  });
  const mesPostsSignales = new Set(mesSignalements.map((s: any) => s.post_id));

  const result = posts.map((p: any) => {
    const auteur = auteurs.find((a: any) => a.id === p.user_id);
    return {
      ...p,
      ...(({ prenom: auteur_prenom, nom: auteur_nom }) => ({ auteur_prenom, auteur_nom }))(nomPublic(auteur, c.get('user_id'))),
      commentaires: commentaires.filter((cm: any) => cm.post_id === p.id).map((cm: any) => {
        const auteurCommentaire = auteurs.find((a: any) => a.id === cm.user_id);
        return {
          ...cm,
          ...(({ prenom: auteur_prenom, nom: auteur_nom }) => ({ auteur_prenom, auteur_nom }))(nomPublic(auteurCommentaire, c.get('user_id'))),
          est_moi: cm.user_id === user_id,
          motif_retrait: motifsCommentaires.get(cm.id) ?? null,
          deja_signale: mesCommentairesSignales.has(cm.id),
        };
      }),
      reactions: ['jaime', 'jadore', 'utile'].map((type) => ({
        type,
        total: reactions.filter((r: any) => r.post_id === p.id && r.type === type).length,
      })),
      ma_reaction: reactions.find((r: any) => r.post_id === p.id && r.user_id === user_id)?.type ?? null,
      expire_le: expireLe(p.created_at),
      deja_signale: mesPostsSignales.has(p.id),
    };
  });

  return c.json({ posts: result });
});

app.post('/', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const gestionnaire = estGestionnaire(c.get('role'));

  const body = creationPostSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const suspendu = await messageSuspension(c);
  if (suspendu) return c.json({ erreur: suspendu }, 403);

  const jour = jourParis();
  const [activite] = await supabaseSelect(c.env, 'mur_activite_jour', {
    select: 'nb_messages,xp_attribue,derniere_notification_le',
    commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, jour: `eq.${jour}`,
  });
  if (!gestionnaire && (activite?.nb_messages ?? 0) >= MAX_MESSAGES_MUR_JOUR) {
    return c.json({ erreur: `Limite atteinte : ${MAX_MESSAGES_MUR_JOUR} messages par jour sur le mur. Revenez demain !` }, 429);
  }

  // Texte jugé dangereux : publié masqué (jamais supprimé), sans points ni notification.
  const masque = !gestionnaire && await texteSuspect(c.env, body.data.contenu);
  const [post] = await supabaseInsert(c.env, 'posts', {
    commune_id, user_id, contenu: body.data.contenu, photo_url: null,
    ...(masque ? { statut: 'masquee', masque_auto: true } : {}),
  });

  const maintenant = Date.now();
  const derniereNotif = activite?.derniere_notification_le ? new Date(activite.derniere_notification_le).getTime() : 0;
  const notifier = !masque && (gestionnaire || maintenant - derniereNotif >= DELAI_NOTIFICATION_MUR_MS);
  const gagneXp = !masque && !activite?.xp_attribue;
  await supabaseUpsert(c.env, 'mur_activite_jour', [{
    commune_id, user_id, jour,
    nb_messages: (activite?.nb_messages ?? 0) + 1,
    xp_attribue: !!activite?.xp_attribue || gagneXp,
    derniere_notification_le: notifier ? new Date(maintenant).toISOString() : (activite?.derniere_notification_le ?? null),
  }], 'commune_id,user_id,jour');

  const recompense = gagneXp ? await attribuerXp(c.env, commune_id, user_id, XP_ACTIONS.publier_post) : null;

  if (notifier) c.executionCtx.waitUntil((async () => {
    const abonnes = await utilisateursAbonnesA(c.env, commune_id, 'notif_mur');
    await envoyerNotificationAUtilisateurs(
      c.env, commune_id, abonnes.filter((id: string) => id !== user_id),
      '💬 Nouveau message sur le Mur', body.data.contenu.slice(0, 100),
      `/index.html?onglet=mur&type=post&id=${post.id}`,
    );
  })());

  if (masque) return c.json({ post_id: post.id, masque: true, message: MESSAGE_MASQUE_AUTO }, 201);
  return c.json({ post_id: post.id, ...(recompense ?? {}) }, 201);
});

app.delete('/:id', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const role = c.get('role');
  const post_id = c.req.param('id');

  const [post] = await supabaseSelect(c.env, 'posts', {
    select: 'id,user_id,statut',
    commune_id: `eq.${commune_id}`, id: `eq.${post_id}`,
  });
  if (!post) return c.json({ erreur: 'Post introuvable' }, 404);
  if (post.user_id !== user_id && !estGestionnaire(role)) {
    return c.json({ erreur: 'Non autorisé' }, 403);
  }

  // Message signalé puis effectivement supprimé : signalement fondé, on récompense les signaleurs.
  if (post.statut === 'masquee') {
    const signalements = await supabaseSelect(c.env, 'mur_signalements', {
      select: 'user_id', commune_id: `eq.${commune_id}`, post_id: `eq.${post_id}`,
    });
    for (const s of signalements) {
      await incrementerCompteurUtilisateur(c.env, commune_id, s.user_id, 'signalements_confirmes');
      await attribuerXp(c.env, commune_id, s.user_id, XP_ACTIONS.signalement_confirme);
    }
  }

  await supabaseDelete(c.env, 'posts', { id: `eq.${post_id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

// Un seul signalement suffit à masquer le message, le temps qu'un gestionnaire tranche —
// même principe que Photo du jour et Énigme photo.
app.post('/:id/signaler', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const post_id = c.req.param('id');

  const [post] = await supabaseSelect(c.env, 'posts', {
    select: 'id', commune_id: `eq.${commune_id}`, id: `eq.${post_id}`,
  });
  if (!post) return c.json({ erreur: 'Post introuvable' }, 404);

  const [existant] = await supabaseSelect(c.env, 'mur_signalements', {
    select: 'id', commune_id: `eq.${commune_id}`, post_id: `eq.${post_id}`, user_id: `eq.${user_id}`,
  });
  if (!existant) {
    await supabaseInsert(c.env, 'mur_signalements', { commune_id, post_id, user_id });
  }
  await supabaseUpdate(c.env, 'posts', { statut: 'masquee' }, {
    id: `eq.${post_id}`, commune_id: `eq.${commune_id}`,
  });

  return c.json({ ok: true });
});

// GET /moderation/en-attente — file de revue des messages masqués (gestionnaires uniquement)
app.get('/moderation/en-attente', async (c) => {
  const role = c.get('role');
  if (!estGestionnaire(role)) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const commune_id = c.get('commune_id');

  const posts = await supabaseSelect(c.env, 'posts', {
    select: 'id,user_id,contenu,created_at,masque_auto',
    commune_id: `eq.${commune_id}`, statut: 'eq.masquee',
    order: 'created_at.desc',
  });
  const ids = posts.map((p: any) => p.id);
  const signalements = ids.length ? await supabaseSelect(c.env, 'mur_signalements', {
    select: 'post_id', commune_id: `eq.${commune_id}`, post_id: `in.(${ids.join(',')})`,
  }) : [];

  const motifsPosts = await motifsRetrait(c.env, commune_id, 'post_id', ids);
  const result = posts.map((p: any) => ({
    ...p,
    total_signalements: signalements.filter((s: any) => s.post_id === p.id).length,
    motif_retrait: motifsPosts.get(p.id) ?? null,
  }));

  // Commentaires masqués (migration 124), avec le début du message qu'ils commentent.
  const commentaires = await supabaseSelect(c.env, 'comments', {
    select: 'id,post_id,user_id,contenu,created_at,masque_auto', commune_id: `eq.${commune_id}`, statut: 'eq.masquee', order: 'created_at.desc',
  });
  const motifsCm = await motifsRetrait(c.env, commune_id, 'comment_id', commentaires.map((cm: any) => cm.id));
  const idsCm = commentaires.map((cm: any) => cm.id);
  const idsPostsCm = [...new Set(commentaires.map((cm: any) => cm.post_id))];
  const [signalementsCm, postsCm] = idsCm.length ? await Promise.all([
    supabaseSelect(c.env, 'mur_commentaires_signalements', { select: 'comment_id', commune_id: `eq.${commune_id}`, comment_id: `in.(${idsCm.join(',')})` }),
    supabaseSelect(c.env, 'posts', { select: 'id,contenu', commune_id: `eq.${commune_id}`, id: `in.(${idsPostsCm.join(',')})` }),
  ]) : [[], []];
  const commentairesResultat = commentaires.map((cm: any) => ({
    ...cm,
    message: String(postsCm.find((p: any) => p.id === cm.post_id)?.contenu ?? '').slice(0, 120),
    total_signalements: signalementsCm.filter((x: any) => x.comment_id === cm.id).length,
    motif_retrait: motifsCm.get(cm.id) ?? null,
  }));

  return c.json({ posts: result, commentaires: commentairesResultat });
});

app.patch('/:id/restaurer', async (c) => {
  const role = c.get('role');
  if (!estGestionnaire(role)) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const commune_id = c.get('commune_id');
  await supabaseUpdate(c.env, 'posts', { statut: 'visible', masque_auto: false }, {
    id: `eq.${c.req.param('id')}`, commune_id: `eq.${commune_id}`,
  });
  await noterRestauration(c.env, commune_id, c.get('user_id'), { post_id: c.req.param('id') });
  return c.json({ ok: true });
});

// POST /:id/retirer — retrait MOTIVÉ d'un message (DSA art. 17) : masqué, motif envoyé par email à
// l'auteur, décision tracée avec un extrait (le message, lui, s'effacera au bout de 24 ou 48 h).
app.post('/:id/retirer', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const body = retraitSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  try {
    const r = await retirerPublication(c.env, c.get('commune_id'), c.get('user_id'), { post_id: c.req.param('id') }, body.data.motif, body.data.precision || null);
    if ('erreur' in r) return c.json({ erreur: r.erreur }, r.statut);
    return c.json(r);
  } catch (e) {
    console.error('[mur/retirer]', e);
    return c.json({ erreur: 'Retrait impossible pour le moment' }, 500);
  }
});

// Suspendre un habitant du mur (7, 30 ou 90 jours), motif envoyé par email ; lever la suspension.
app.post('/habitants/:uid/suspendre', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const body = suspensionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  try {
    const r = await suspendreHabitantMur(c.env, c.get('commune_id'), c.get('user_id'), c.req.param('uid'), body.data.jours, body.data.motif, body.data.precision || null);
    if ('erreur' in r) return c.json({ erreur: r.erreur }, r.statut);
    return c.json(r);
  } catch (e) {
    console.error('[mur/suspendre]', e);
    return c.json({ erreur: 'Suspension impossible pour le moment' }, 500);
  }
});

app.delete('/habitants/:uid/suspendre', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  await leverSuspensionMur(c.env, c.get('commune_id'), c.get('user_id'), c.req.param('uid'));
  return c.json({ ok: true });
});

app.post('/:id/commentaires', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const post_id = c.req.param('id');

  const body = creationCommentaireSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [post] = await supabaseSelect(c.env, 'posts', { select: 'id,user_id', id: `eq.${post_id}`, commune_id: `eq.${commune_id}` });
  if (!post) return c.json({ erreur: 'Message introuvable' }, 404);
  const suspendu = await messageSuspension(c);
  if (suspendu) return c.json({ erreur: suspendu }, 403);

  // Réponses déjà faites par d'autres dans l'heure : l'auteur a déjà été prévenu, on ne le relance pas.
  const depuis = new Date(Date.now() - DELAI_NOTIFICATION_REPONSE_MS).toISOString();
  const reponsesRecentes = post.user_id !== user_id ? await supabaseSelect(c.env, 'comments', {
    select: 'id', commune_id: `eq.${commune_id}`, post_id: `eq.${post_id}`,
    user_id: `neq.${post.user_id}`, created_at: `gte.${depuis}`, limit: '1',
  }) : [];

  const masque = !estGestionnaire(c.get('role')) && await texteSuspect(c.env, body.data.contenu);
  const [commentaire] = await supabaseInsert(c.env, 'comments', {
    commune_id, post_id, user_id, contenu: body.data.contenu,
    ...(masque ? { statut: 'masquee', masque_auto: true } : {}),
  });
  if (masque) return c.json({ commentaire_id: commentaire.id, masque: true, message: MESSAGE_MASQUE_AUTO }, 201);

  // « 💬 Paul D. a répondu à votre message » : jamais pour soi-même, au plus une fois par heure et
  // par message, seulement si l'auteur a gardé les notifications du mur ; nom affiché selon le
  // réglage de confidentialité de celui qui répond (prénom + initiale, ou « Anonyme »).
  if (post.user_id !== user_id && !reponsesRecentes.length) {
    c.executionCtx.waitUntil((async () => {
      const [auteur] = await supabaseSelect(c.env, 'users', {
        select: 'id', commune_id: `eq.${commune_id}`, id: `eq.${post.user_id}`, notif_mur: 'eq.true', compte_supprime_le: 'is.null',
      });
      if (!auteur) return;
      const [moi] = await supabaseSelect(c.env, 'users', { select: COLONNES_NOM_PUBLIC, commune_id: `eq.${commune_id}`, id: `eq.${user_id}` });
      const nom = nomPublic(moi, post.user_id);
      await envoyerNotificationAUtilisateurs(
        c.env, commune_id, [post.user_id],
        `💬 ${`${nom.prenom} ${nom.nom}`.trim()} a répondu à votre message`, body.data.contenu.slice(0, 100),
        `/index.html?onglet=mur&type=post&id=${post_id}`,
      );
    })().catch(() => {}));
  }

  return c.json({ commentaire_id: commentaire.id }, 201);
});

// ── Commentaires : signaler, supprimer, rétablir (règle n°4, migration 124) ──
async function chargerCommentaire(c: any) {
  const [commentaire] = await supabaseSelect(c.env, 'comments', {
    select: 'id,user_id,statut', commune_id: `eq.${c.get('commune_id')}`,
    post_id: `eq.${c.req.param('id')}`, id: `eq.${c.req.param('cid')}`,
  });
  return commentaire ?? null;
}

// Un seul signalement masque le commentaire, le temps que la mairie tranche.
app.post('/:id/commentaires/:cid/signaler', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const commentaire = await chargerCommentaire(c);
  if (!commentaire) return c.json({ erreur: 'Commentaire introuvable' }, 404);
  if (commentaire.user_id === user_id) return c.json({ erreur: 'Vous pouvez supprimer votre propre commentaire' }, 400);
  const [existant] = await supabaseSelect(c.env, 'mur_commentaires_signalements', {
    select: 'id', commune_id: `eq.${commune_id}`, comment_id: `eq.${commentaire.id}`, user_id: `eq.${user_id}`,
  });
  if (!existant) await supabaseInsert(c.env, 'mur_commentaires_signalements', { commune_id, comment_id: commentaire.id, user_id });
  await supabaseUpdate(c.env, 'comments', { statut: 'masquee' }, { id: `eq.${commentaire.id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

// Son auteur ou la mairie. Supprimé après signalement : signalement fondé, signaleurs récompensés
// (une fois chacun : UNIQUE comment_id + user_id).
app.delete('/:id/commentaires/:cid', async (c) => {
  const commune_id = c.get('commune_id');
  const commentaire = await chargerCommentaire(c);
  if (!commentaire) return c.json({ erreur: 'Commentaire introuvable' }, 404);
  const gestionnaire = estGestionnaire(c.get('role'));
  if (commentaire.user_id !== c.get('user_id') && !gestionnaire) return c.json({ erreur: 'Non autorisé' }, 403);
  if (gestionnaire && commentaire.statut === 'masquee') {
    const signalements = await supabaseSelect(c.env, 'mur_commentaires_signalements', {
      select: 'user_id', commune_id: `eq.${commune_id}`, comment_id: `eq.${commentaire.id}`,
    });
    for (const s of signalements) {
      await incrementerCompteurUtilisateur(c.env, commune_id, s.user_id, 'signalements_confirmes');
      await attribuerXp(c.env, commune_id, s.user_id, XP_ACTIONS.signalement_confirme);
    }
  }
  await supabaseDelete(c.env, 'comments', { id: `eq.${commentaire.id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

app.patch('/:id/commentaires/:cid/restaurer', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const commentaire = await chargerCommentaire(c);
  if (!commentaire) return c.json({ erreur: 'Commentaire introuvable' }, 404);
  await supabaseUpdate(c.env, 'comments', { statut: 'visible', masque_auto: false }, { id: `eq.${commentaire.id}`, commune_id: `eq.${c.get('commune_id')}` });
  await noterRestauration(c.env, c.get('commune_id'), c.get('user_id'), { comment_id: commentaire.id });
  return c.json({ ok: true });
});

app.post('/:id/commentaires/:cid/retirer', async (c) => {
  if (!estGestionnaire(c.get('role'))) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const commentaire = await chargerCommentaire(c);
  if (!commentaire) return c.json({ erreur: 'Commentaire introuvable' }, 404);
  const body = retraitSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  try {
    const r = await retirerPublication(c.env, c.get('commune_id'), c.get('user_id'), { comment_id: commentaire.id }, body.data.motif, body.data.precision || null);
    if ('erreur' in r) return c.json({ erreur: r.erreur }, r.statut);
    return c.json(r);
  } catch (e) {
    console.error('[mur/commentaire/retirer]', e);
    return c.json({ erreur: 'Retrait impossible pour le moment' }, 500);
  }
});

app.post('/:id/reactions', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const post_id = c.req.param('id');

  const body = reactionSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [post] = await supabaseSelect(c.env, 'posts', { select: 'id', id: `eq.${post_id}`, commune_id: `eq.${commune_id}` });
  if (!post) return c.json({ erreur: 'Message introuvable' }, 404);

  const [existante] = await supabaseSelect(c.env, 'reactions', {
    select: 'id,type',
    commune_id: `eq.${commune_id}`, post_id: `eq.${post_id}`, user_id: `eq.${user_id}`,
  });

  if (existante && existante.type === body.data.type) {
    await supabaseDelete(c.env, 'reactions', { id: `eq.${existante.id}`, commune_id: `eq.${commune_id}` });
    return c.json({ ok: true, action: 'retirée' });
  }
  if (existante) {
    await supabaseUpdate(c.env, 'reactions', { type: body.data.type }, { id: `eq.${existante.id}`, commune_id: `eq.${commune_id}` });
    return c.json({ ok: true, action: 'modifiée' });
  }
  await supabaseInsert(c.env, 'reactions', {
    commune_id, post_id, user_id, type: body.data.type,
  });
  return c.json({ ok: true, action: 'ajoutée' });
});

export default app;
