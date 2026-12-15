// worker/src/routes/profil.ts
import { COLONNES_NOM_PUBLIC, nomPublic } from '../lib/nom-public';
import { Hono } from 'hono';
import { z } from 'zod';
import { jwtMiddleware } from '../middleware/jwt';
import { supabaseSelect, supabaseUpdate, supabaseInsert } from '../db';
import { obtenirCodeParrainage, statsParrainage, JOURS_POUR_VALIDER } from '../lib/parrainage';
import { genererQrSvgUrl } from '../lib/qr-url';
import { hasherMotDePasse, verifierMotDePasse } from '../lib/password';
import { uploaderFichier, deleteObject } from '../storage';
import { xpRequisPourNiveau, compteursBadges, XP_ACTIONS } from '../lib/gamification';
import { calculerPalierCourant } from '../lib/points-citoyens';
import { photoSuspecte } from '../lib/moderation-image';
import { collectionParcours } from '../lib/badges-parcours';
import { rafraichirNomGeocachettes } from '../lib/geocachettes';

const app = new Hono();
app.use('*', jwtMiddleware);

// Tables où un citoyen publie du contenu qui lui est attribué (user_id) — comptées telles
// quelles (pas de compteur persistant à part) : une ligne encore présente = une contribution
// encore active, le contenu éphémère/expiré déjà purgé (mur, photo du jour, coups de main...)
// disparaît donc de lui-même du total, sans logique supplémentaire à maintenir.
const TABLES_CONTRIBUTIONS = ['alertes', 'posts', 'coups_de_main', 'events', 'annuaire', 'lois_commentaires', 'photos_du_jour', 'photos_enigmes'];

async function compterContributionsActives(env: any, commune_id: string, user_id: string): Promise<number> {
  const comptes = await Promise.all(TABLES_CONTRIBUTIONS.map((table) =>
    supabaseSelect(env, table, { select: 'id', commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}` })
  ));
  return comptes.reduce((total, rows) => total + rows.length, 0);
}

app.get('/', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'nom,prenom,email,role,xp,niveau,streak_actuel,streak_record,created_at,'
      + 'score_citoyen,streak_participation_actuel,streak_participation_record,streak_mensuel_citoyen_actuel,suspendu_jusqu_au,'
      + 'photo_profil_url,banniere_url,affichage_nom,etapes_chasse_validees,enigmes_trouvees,'
      // Compteurs des badges (2026-11-30) : la fiche d'un badge à gagner montre où l'on en est.
      + 'validations_donnees,signalements_confirmes,chasses_terminees,streak_exploration_actuel,'
      + 'articles_lus,evenements_crees,evenements_reussis,parrainages_valides,parrainages_communes,parrainages_pionniers,quiz_serie',
    commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  if (!user) return c.json({ erreur: 'Utilisateur introuvable' }, 404);

  const [badges, contributions_total, avis, parcours, compteurs, parrainage] = await Promise.all([
    supabaseSelect(c.env, 'badges_obtenus', {
      select: 'cle_badge,obtenu_at',
      commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`,
      order: 'obtenu_at.asc',
    }),
    compterContributionsActives(c.env, commune_id, user_id),
    // Résilient : si la table avis_application n'existe pas encore (migration 016 non passée),
    // le profil doit quand même se charger (mon_avis = null) au lieu de renvoyer 500.
    supabaseSelect(c.env, 'avis_application', {
      select: 'note,commentaire', commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`,
    }).catch(() => []),
    // Collection des badges de parcours (migration 104) : jamais bloquante pour le profil.
    collectionParcours(c.env, commune_id, user_id).catch((err) => {
      console.warn('Profil : collection de parcours indisponible', err);
      return null;
    }),
    // Progression vers les badges comptés dans les tables (mêmes comptes que verifierBadges).
    compteursBadges(c.env, commune_id, user_id).catch(() => null),
    // Parrainage (migration 126) : des nombres seulement, jamais d'identité.
    statsParrainage(c.env, commune_id, user_id).catch(() => null),
  ]);

  const xpNiveauActuel = xpRequisPourNiveau(Math.max(0, user.niveau - 1));
  const xpNiveauSuivant = xpRequisPourNiveau(user.niveau);

  const participation = await construireBlocParticipation(c.env, commune_id, user_id, user);

  return c.json({
    ...user,
    xp_niveau_actuel: xpNiveauActuel,
    xp_niveau_suivant: xpNiveauSuivant,
    badges,
    parcours,
    contributions_total,
    compteurs,
    parrainage,
    participation,
    mon_avis: avis[0] ?? null,
  });
});

// GET /invitation — lien personnel pour inviter un proche (n'importe quelle commune) et son QR code.
// Le code est créé au premier appel (migration 126, voir lib/parrainage.ts).
app.get('/invitation', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const code = await obtenirCodeParrainage(c.env, commune_id, user_id);
  if (!code) return c.json({ erreur: 'Invitation indisponible' }, 404);
  const lien = `${c.env.FRONTEND_URL}/rejoindre?ami=${code}`;
  return c.json({
    code, lien, svg: genererQrSvgUrl(lien),
    xp_parrain: XP_ACTIONS.parrainage_parrain, xp_filleul: XP_ACTIONS.parrainage_filleul, jours: JOURS_POUR_VALIDER,
  });
});

// PUT /avis — le citoyen note l'application (1 à 5) + commentaire optionnel, depuis son profil.
// Un seul avis par personne (mis à jour s'il existe déjà). Destiné au futur back-office.
app.put('/avis', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  const schema = z.object({
    note: z.number().int().min(1).max(5),
    commentaire: z.string().max(1000).optional(),
  });
  const body = schema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const commentaire = body.data.commentaire?.trim() || null;

  const [existant] = await supabaseSelect(c.env, 'avis_application', {
    select: 'id', commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`,
  });
  if (existant) {
    await supabaseUpdate(c.env, 'avis_application', {
      note: body.data.note, commentaire, updated_at: new Date().toISOString(),
    }, { id: `eq.${existant.id}`, commune_id: `eq.${commune_id}` });
  } else {
    await supabaseInsert(c.env, 'avis_application', {
      commune_id, user_id, note: body.data.note, commentaire,
    });
  }

  return c.json({ ok: true });
});

// PUT /identite — modifier son prénom et son nom. Ces champs sont lus en direct partout
// (auteur d'une alerte, d'un événement, d'un souvenir...), donc la mise à jour se répercute
// automatiquement sur tout le contenu déjà publié, sans dénormalisation à maintenir.
app.put('/identite', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  // Compte visiteur démo (voir migration 076) : partagé entre tous les visiteurs anonymes d'une
  // commune en acces_libre — le renommer affecterait tout le monde, pas seulement la personne
  // qui a cliqué.
  const [cible] = await supabaseSelect(c.env, 'users', {
    select: 'compte_visiteur_demo', id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
  });
  if (cible?.compte_visiteur_demo) {
    return c.json({ erreur: 'Ce compte de démonstration partagé ne peut pas être modifié.' }, 403);
  }

  const schema = z.object({
    prenom: z.string().min(1).max(80),
    nom: z.string().min(1).max(80),
  });
  const body = schema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const prenom = body.data.prenom.trim();
  const nom = body.data.nom.trim();
  await supabaseUpdate(c.env, 'users', { prenom, nom }, {
    id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
  });
  // Seuls noms recopiés dans le contenu : registre des géocachettes et trajets des objets voyageurs.
  await rafraichirNomGeocachettes(c.env, commune_id, user_id);
  return c.json({ ok: true, prenom, nom });
});

// PUT /affichage-nom — comment le nom de l'habitant apparaît aux autres sur ses publications
// (voir lib/nom-public.ts). S'applique aussi à tout ce qu'il a déjà publié : le nom affiché est
// calculé à chaque lecture, jamais figé dans le contenu — sauf le registre des géocachettes et le
// trajet des objets voyageurs (lus depuis d'autres communes), recopiés ici par rafraichirNomGeocachettes.
const affichageNomSchema = z.object({ affichage_nom: z.enum(['initiale', 'anonyme']) });

app.put('/affichage-nom', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const body = affichageNomSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  try {
    await supabaseUpdate(c.env, 'users', { affichage_nom: body.data.affichage_nom }, {
      id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
    });
    await rafraichirNomGeocachettes(c.env, commune_id, user_id);
    return c.json({ ok: true, affichage_nom: body.data.affichage_nom });
  } catch (e) {
    console.error('Échec mise à jour affichage_nom', e);
    return c.json({ erreur: "Impossible d'enregistrer ce choix, réessaie dans un instant." }, 500);
  }
});

// PUT /mot-de-passe — changer son mot de passe en étant déjà connecté (contrairement à
// /auth/mot-de-passe-oublie + /auth/reinitialiser-mot-de-passe, qui couvrent le cas où on ne PEUT
// plus se connecter). Exige le mot de passe actuel pour éviter qu'une session laissée ouverte sur
// un appareil partagé suffise seule à en changer le mot de passe.
const motDePasseSchema = z.object({
  mot_de_passe_actuel: z.string().min(1),
  nouveau_mot_de_passe: z.string().min(6),
});

app.put('/mot-de-passe', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  const body = motDePasseSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'password_hash', commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  if (!user) return c.json({ erreur: 'Utilisateur introuvable' }, 404);

  const actuelValide = await verifierMotDePasse(body.data.mot_de_passe_actuel, user.password_hash);
  if (!actuelValide) return c.json({ erreur: 'Mot de passe actuel incorrect' }, 400);

  const password_hash = await hasherMotDePasse(body.data.nouveau_mot_de_passe);
  await supabaseUpdate(c.env, 'users', { password_hash }, { id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  return c.json({ ok: true });
});

// POST /photo — photo de profil personnelle. Remplace le logo de la commune au centre du
// badge XP (repli sur le logo de la commune si absente, comme avant) — voir frontend/js/profil.js.
app.post('/photo', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const contentType = c.req.header('Content-Type') || '';
  if (!/^image\/(jpeg|png|webp)$/.test(contentType)) {
    return c.json({ erreur: 'Format non autorisé (JPEG, PNG ou WebP uniquement)' }, 400);
  }
  const donnees = await c.req.arrayBuffer();
  if (donnees.byteLength > 8 * 1024 * 1024) {
    return c.json({ erreur: 'Image trop lourde (8 Mo maximum)' }, 400);
  }
  if (await photoSuspecte(c.env, commune_id, donnees, contentType)) {
    return c.json({ erreur: 'Cette photo ne respecte pas nos règles de contenu et n\'a pas été acceptée.' }, 422);
  }

  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'photo_profil_r2_key,compte_visiteur_demo', commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  // Compte visiteur démo (voir migration 076) : partagé entre tous les visiteurs — même raison
  // que PUT /identite ci-dessus.
  if (user?.compte_visiteur_demo) {
    return c.json({ erreur: 'Ce compte de démonstration partagé ne peut pas être modifié.' }, 403);
  }

  const extension = contentType.split('/')[1];
  const key = `${commune_id}/profils/${user_id}/photo-${crypto.randomUUID()}.${extension}`;
  const url = await uploaderFichier(c.env, key, donnees, contentType);

  if (user?.photo_profil_r2_key) await deleteObject(c.env, user.photo_profil_r2_key);
  await supabaseUpdate(c.env, 'users', { photo_profil_url: url, photo_profil_r2_key: key }, { id: `eq.${user_id}` });

  return c.json({ url });
});

// POST /banniere — image de couverture personnelle, en haut de l'onglet Profil.
app.post('/banniere', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const contentType = c.req.header('Content-Type') || '';
  if (!/^image\/(jpeg|png|webp)$/.test(contentType)) {
    return c.json({ erreur: 'Format non autorisé (JPEG, PNG ou WebP uniquement)' }, 400);
  }
  const donnees = await c.req.arrayBuffer();
  if (donnees.byteLength > 8 * 1024 * 1024) {
    return c.json({ erreur: 'Image trop lourde (8 Mo maximum)' }, 400);
  }
  if (await photoSuspecte(c.env, commune_id, donnees, contentType)) {
    return c.json({ erreur: 'Cette photo ne respecte pas nos règles de contenu et n\'a pas été acceptée.' }, 422);
  }

  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'banniere_r2_key', commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });

  const extension = contentType.split('/')[1];
  const key = `${commune_id}/profils/${user_id}/banniere-${crypto.randomUUID()}.${extension}`;
  const url = await uploaderFichier(c.env, key, donnees, contentType);

  if (user?.banniere_r2_key) await deleteObject(c.env, user.banniere_r2_key);
  await supabaseUpdate(c.env, 'users', { banniere_url: url, banniere_r2_key: key }, { id: `eq.${user_id}` });

  return c.json({ url });
});

// Score de participation citoyenne — système séparé de l'XP/niveau ci-dessus (voir
// worker/src/lib/points-citoyens.ts). Purement additif : n'affecte aucun champ existant.
async function construireBlocParticipation(env: any, commune_id: string, user_id: string, user: any) {
  const [palier, badgesCitoyens, historique, debloques] = await Promise.all([
    calculerPalierCourant(env, commune_id, user.score_citoyen ?? 0),
    supabaseSelect(env, 'badges_citoyens', {
      select: 'id,cle,nom,description,visuel_url', commune_id: `eq.${commune_id}`, actif: 'eq.true', order: 'ordre.asc',
    }),
    supabaseSelect(env, 'points_citoyens_history', {
      select: 'raison,montant,type_mouvement,created_at,valide_par',
      commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, order: 'created_at.desc', limit: '30',
    }),
    supabaseSelect(env, 'user_badges_citoyens', {
      select: 'badge_id,debloque_le', commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`,
    }),
  ]);

  const debloqueLePar = new Map(debloques.map((d: any) => [d.badge_id, d.debloque_le]));

  const idsValideurs = [...new Set(historique.map((h: any) => h.valide_par).filter(Boolean))];
  const valideurs = idsValideurs.length ? await supabaseSelect(env, 'users', {
    select: COLONNES_NOM_PUBLIC, commune_id: `eq.${commune_id}`, id: `in.(${idsValideurs.join(',')})`,
  }) : [];
  const nomValideur = (id: string | null) => {
    if (!id) return null;
    const v = valideurs.find((u: any) => u.id === id);
    if (!v) return null;
    const n = nomPublic(v, user_id);
    return [n.prenom, n.nom].filter(Boolean).join(' ');
  };

  return {
    score_citoyen: user.score_citoyen ?? 0,
    streak_actuel: user.streak_participation_actuel ?? 0,
    streak_record: user.streak_participation_record ?? 0,
    streak_mensuel_actuel: user.streak_mensuel_citoyen_actuel ?? 0,
    palier_actuel: palier.actuel,
    palier_suivant: palier.suivant,
    progression_pct: palier.progression_pct,
    suspendu_jusqu_au: user.suspendu_jusqu_au ?? null,
    badges: badgesCitoyens.map((b: any) => ({
      cle: b.cle, nom: b.nom, description: b.description, visuel_url: b.visuel_url,
      debloque: debloqueLePar.has(b.id), debloque_le: debloqueLePar.get(b.id) ?? null,
    })),
    historique_recent: historique.map((h: any) => ({
      raison: h.raison, montant: h.montant, type_mouvement: h.type_mouvement, created_at: h.created_at,
      valide_par_nom: nomValideur(h.valide_par),
    })),
  };
}

export default app;
