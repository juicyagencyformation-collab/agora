// worker/src/backoffice/geocachettes.ts
// « 📦 Géocachettes » (backoffice, migration 138, 2026-12-15) : dans un village sans mairie équipée
// (espace citoyen), c'est Plateforme-Agora qui publie ou refuse les cachettes des habitants (choix de
// Léandre le 2026-12-15), et qui revoit celles qu'un joueur a signalées « inadaptées ». La décision
// passe par les mêmes fonctions que celle d'une mairie (lib/geocachettes.ts) : mêmes notifications,
// même liste fermée de motifs. Lecture pour tout le staff ; décision réservée au compte administrateur,
// tracée dans le journal. Rien sur la personne qui a caché la boîte : ce n'est pas utile pour décider.
import { Hono } from 'hono';
import { supabaseSelect, supabaseSelectParIds, journaliser } from '../db';
import { backofficeMiddleware, exigerAdmin } from '../middleware/backoffice';
import { COLONNES_GESTION, MOTIFS_REFUS_GEOCACHETTE, decisionSchema, etatSchema, deciderCachette, changerEtatCachette } from '../lib/geocachettes';

const app = new Hono();
app.use('*', backofficeMiddleware);

const FILTRE_PLATEFORME = { validation: 'eq.plateforme', statut: 'in.(en_attente,masquee)' };

app.get('/', async (c) => {
  const cachettes = await supabaseSelect(c.env, 'geocachettes', { select: COLONNES_GESTION, ...FILTRE_PLATEFORME, order: 'created_at.asc', limit: '300' });
  const ids = cachettes.map((x: any) => x.id);
  const [communes, signalements] = await Promise.all([
    supabaseSelectParIds(c.env, 'communes', 'id', cachettes.map((x: any) => x.commune_id), { select: 'id,nom,slug,departement' }),
    supabaseSelectParIds(c.env, 'geocachettes_signalements', 'geocachette_id', ids, { select: 'geocachette_id,type' }),
  ]);
  const parCommune = new Map(communes.map((cm: any) => [cm.id, cm]));
  return c.json({
    motifs: MOTIFS_REFUS_GEOCACHETTE,
    cachettes: cachettes.map((x: any) => {
      const cm: any = parCommune.get(x.commune_id) ?? {};
      const siens = signalements.filter((s: any) => s.geocachette_id === x.id);
      return {
        id: x.id, nom: x.nom, histoire: x.histoire, indice: x.indice, badge_emoji: x.badge_emoji, taille: x.taille, difficulte: x.difficulte,
        en_famille: x.en_famille, accessible: x.accessible, courte: x.courte,
        lat: Number(x.lat), lng: Number(x.lng), precision_metres: x.precision_metres, photo_url: x.photo_url, photo_description: x.photo_description,
        statut: x.statut, created_at: x.created_at,
        commune: { id: x.commune_id, nom: cm.nom ?? '—', slug: cm.slug ?? '', departement: cm.departement ?? null },
        signalements: {
          inadaptee: siens.filter((s: any) => s.type === 'inadaptee').length,
          disparue: siens.filter((s: any) => s.type === 'disparue').length,
          abimee: siens.filter((s: any) => s.type === 'abimee').length,
        },
      };
    }),
  });
});

async function lire(env: any, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [x] = await supabaseSelect(env, 'geocachettes', { select: COLONNES_GESTION, id: `eq.${id}`, ...FILTRE_PLATEFORME });
  return x ?? null;
}

// PATCH /:id/decision — { decision: publier | refuser, motif? } sur une cachette en attente.
app.patch('/:id/decision', exigerAdmin, async (c) => {
  const corps = decisionSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: corps.error.issues[0]?.message ?? 'Décision invalide' }, 400);
  const cachette = await lire(c.env, c.req.param('id') ?? '');
  if (!cachette || cachette.statut !== 'en_attente') return c.json({ erreur: 'Cette cachette n’attend plus de décision' }, 404);
  const maj = await deciderCachette(c.env, cachette, corps.data.decision as 'publier' | 'refuser', corps.data.motif);
  if (!maj) return c.json({ erreur: 'Cette cachette n’attend plus de décision' }, 409);
  await journaliser(c.env, c.get('staff_id'),
    `Géocachette ${corps.data.decision === 'publier' ? 'publiée' : `refusée (${MOTIFS_REFUS_GEOCACHETTE[corps.data.motif!]})`}`, cachette.nom);
  return c.json({ ok: true, statut: maj.statut });
});

// PATCH /:id/etat — { action: remettre | archiver } sur une cachette masquée après signalement.
app.patch('/:id/etat', exigerAdmin, async (c) => {
  const corps = etatSchema.safeParse(await c.req.json().catch(() => null));
  if (!corps.success) return c.json({ erreur: 'Action invalide' }, 400);
  const cachette = await lire(c.env, c.req.param('id') ?? '');
  if (!cachette || cachette.statut !== 'masquee') return c.json({ erreur: 'Cette cachette n’est plus masquée' }, 404);
  const maj = await changerEtatCachette(c.env, cachette, corps.data.action);
  if (!maj) return c.json({ erreur: 'Rien à changer pour cette cachette' }, 409);
  await journaliser(c.env, c.get('staff_id'),
    `Géocachette signalée ${corps.data.action === 'remettre' ? 'remise en ligne' : 'archivée (signalement fondé)'}`, cachette.nom);
  return c.json({ ok: true, statut: maj.statut });
});

export default app;
