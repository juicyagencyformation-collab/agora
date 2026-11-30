// worker/src/routes/lois.ts
import { COLONNES_NOM_PUBLIC, nomPublic } from '../lib/nom-public';
import { estGestionnaire } from '../lib/permissions';
import { Hono } from 'hono';
import { z } from 'zod';
import { jwtMiddleware } from '../middleware/jwt';
import { supabaseInsert, supabaseUpdate, supabaseDelete, supabaseSelect } from '../db';
import { synchroniserToutesLesLois } from '../lib/sync-lois';
import { attribuerXp, XP_ACTIONS } from '../lib/gamification';

const app = new Hono();
app.use('*', jwtMiddleware);

const SOURCES = ['assemblee_nationale', 'senat', 'parlement_europeen', 'jorf', 'autre'] as const;
const STATUTS = ['depose', 'commission', 'discussion', 'adopte', 'promulguee', 'rejete'] as const;

const creationSchema = z.object({
  titre: z.string().min(1).max(300),
  description: z.string().min(1).max(5000),
  source: z.enum(SOURCES),
  statut: z.enum(STATUTS).default('depose'),
  url_source: z.string().url(),
});

// Par pages de 30 (2026-11-30) : la synchro ajoute des textes chaque jour (près de 600 sur la
// démo) — tout renvoyer d'un coup laissait l'onglet vide plusieurs secondes et faisait grossir
// sans fin la requête des votes (in.(…) avec tous les identifiants).
const PAR_PAGE = 30;
const listeSchema = z.object({
  source: z.enum(SOURCES).optional(),
  page: z.coerce.number().int().min(0).max(1000).default(0),
});

// GET / — liste globale (pas de commune_id sur la table lois elle-même), avec le vote et
// les stats d'opinion propres à la commune du citoyen qui consulte.
app.get('/', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  const requete = listeSchema.safeParse(c.req.query());
  if (!requete.success) return c.json({ erreur: 'Paramètres invalides' }, 400);
  const { source, page } = requete.data;
  const filtres: Record<string, string> = {
    select: 'id,titre,description,source,statut,url_source,created_at',
    order: 'created_at.desc,id.desc',
    limit: String(PAR_PAGE + 1),
    offset: String(page * PAR_PAGE),
  };
  if (source) filtres.source = `eq.${source}`;
  const lignes = await supabaseSelect(c.env, 'lois', filtres);
  const suite = lignes.length > PAR_PAGE;
  const lois = lignes.slice(0, PAR_PAGE);
  const ids = lois.map((l: any) => l.id);

  const votes = ids.length ? await supabaseSelect(c.env, 'lois_votes', {
    select: 'loi_id,position,user_id',
    commune_id: `eq.${commune_id}`,
    loi_id: `in.(${ids.join(',')})`,
  }) : [];

  const result = lois.map((l: any) => {
    const votesLoi = votes.filter((v: any) => v.loi_id === l.id);
    return {
      ...l,
      mon_vote: votesLoi.find((v: any) => v.user_id === user_id)?.position ?? null,
      opinion_commune: {
        pour: votesLoi.filter((v: any) => v.position === 'pour').length,
        contre: votesLoi.filter((v: any) => v.position === 'contre').length,
        mitige: votesLoi.filter((v: any) => v.position === 'mitige').length,
      },
    };
  });

  return c.json({ lois: result, suite });
});

app.post('/', async (c) => {
  const role = c.get('role');
  if (!estGestionnaire(role)) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const user_id = c.get('user_id');

  const body = creationSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [loi] = await supabaseInsert(c.env, 'lois', { ...body.data, ajoute_par: user_id });
  return c.json({ loi_id: loi.id }, 201);
});

app.patch('/:id', async (c) => {
  const role = c.get('role');
  if (!estGestionnaire(role)) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const id = c.req.param('id');

  const body = creationSchema.partial().safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  await supabaseUpdate(c.env, 'lois', { ...body.data, updated_at: new Date().toISOString() }, { id: `eq.${id}` });
  return c.json({ ok: true });
});

app.delete('/:id', async (c) => {
  const role = c.get('role');
  if (!estGestionnaire(role)) return c.json({ erreur: 'Réservé aux administrateurs' }, 403);
  const id = c.req.param('id');
  await supabaseDelete(c.env, 'lois', { id: `eq.${id}` });
  return c.json({ ok: true });
});

// Vote citoyen symbolique — un seul par personne, modifiable (change d'avis possible).
const voteSchema = z.object({ position: z.enum(['pour', 'contre', 'mitige']) });

app.post('/:id/voter', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const loi_id = c.req.param('id');

  const body = voteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [existant] = await supabaseSelect(c.env, 'lois_votes', {
    select: 'id', loi_id: `eq.${loi_id}`, commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`,
  });

  if (existant) {
    await supabaseUpdate(c.env, 'lois_votes', { position: body.data.position }, { id: `eq.${existant.id}` });
  } else {
    await supabaseInsert(c.env, 'lois_votes', { loi_id, commune_id, user_id, position: body.data.position });
    // XP uniquement au tout premier vote sur ce texte — changer d'avis ensuite ne rapporte rien,
    // pour ne jamais laisser quiconque farmer de l'XP en votant/revotant en boucle.
    await attribuerXp(c.env, commune_id, user_id, XP_ACTIONS.voter_loi);
  }
  return c.json({ ok: true });
});

// Marque une loi comme lue — 1 XP, une seule fois par texte et par citoyen.
app.post('/:id/lu', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const loi_id = c.req.param('id');

  const [dejaLu] = await supabaseSelect(c.env, 'lois_lues_par_utilisateur', {
    select: 'id', commune_id: `eq.${commune_id}`, loi_id: `eq.${loi_id}`, user_id: `eq.${user_id}`,
  });
  if (dejaLu) return c.json({ ok: true, deja_lu: true });

  await supabaseInsert(c.env, 'lois_lues_par_utilisateur', { commune_id, loi_id, user_id });
  const resultatXp = await attribuerXp(c.env, commune_id, user_id, XP_ACTIONS.lire_loi);

  return c.json({ ok: true, ...resultatXp });
});

// Commentaires — isolés par commune, avec signalement (masquage immédiat, revue mairie).
app.get('/:id/commentaires', async (c) => {
  const commune_id = c.get('commune_id');
  const loi_id = c.req.param('id');

  const commentaires = await supabaseSelect(c.env, 'lois_commentaires', {
    select: 'id,user_id,contenu,created_at',
    loi_id: `eq.${loi_id}`, commune_id: `eq.${commune_id}`, masque: 'eq.false',
    order: 'created_at.asc',
  });

  const idsAuteurs = [...new Set(commentaires.map((cm: any) => cm.user_id))];
  const auteurs = idsAuteurs.length ? await supabaseSelect(c.env, 'users', {
    select: COLONNES_NOM_PUBLIC, id: `in.(${idsAuteurs.join(',')})`,
  }) : [];

  const result = commentaires.map((cm: any) => {
    const auteur = auteurs.find((a: any) => a.id === cm.user_id);
    return { ...cm, ...(({ prenom: auteur_prenom, nom: auteur_nom }) => ({ auteur_prenom, auteur_nom }))(nomPublic(auteur, c.get('user_id'))) };
  });

  return c.json({ commentaires: result });
});

const commentaireSchema = z.object({ contenu: z.string().min(1).max(1000) });

app.post('/:id/commentaires', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const loi_id = c.req.param('id');

  const body = commentaireSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [commentaire] = await supabaseInsert(c.env, 'lois_commentaires', {
    loi_id, commune_id, user_id, contenu: body.data.contenu,
  });
  return c.json({ commentaire_id: commentaire.id }, 201);
});

app.post('/commentaires/:id/signaler', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const commentaire_id = c.req.param('id');

  const [commentaire] = await supabaseSelect(c.env, 'lois_commentaires', {
    select: 'id', id: `eq.${commentaire_id}`, commune_id: `eq.${commune_id}`,
  });
  if (!commentaire) return c.json({ erreur: 'Commentaire introuvable' }, 404);

  const [dejaSignale] = await supabaseSelect(c.env, 'lois_signalements', {
    select: 'id', commentaire_id: `eq.${commentaire_id}`, user_id: `eq.${user_id}`,
  });
  if (dejaSignale) return c.json({ erreur: 'Déjà signalé' }, 400);

  await supabaseInsert(c.env, 'lois_signalements', { commentaire_id, commune_id, user_id });
  await supabaseUpdate(c.env, 'lois_commentaires', { masque: true }, {
    id: `eq.${commentaire_id}`, commune_id: `eq.${commune_id}`,
  });
  return c.json({ ok: true });
});

// Déclenchement manuel de la synchro (superadmin uniquement) — sert à VÉRIFIER que le
// flux de l'Assemblée nationale est bien parsé correctement, avant de faire confiance à
// l'automatisation quotidienne. Renvoie le détail (trouvés/ajoutés/erreurs) pour inspection.
app.post('/sync-manuel', async (c) => {
  const role = c.get('role');
  if (role !== 'superadmin') return c.json({ erreur: 'Réservé au superadmin' }, 403);

  const resultat = await synchroniserToutesLesLois(c.env);
  return c.json(resultat);
});

export default app;
