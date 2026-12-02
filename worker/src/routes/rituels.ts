// worker/src/routes/rituels.ts
// Rituels quotidiens de l'accueil (migration 129, 2026-12-01) : question du jour et quiz du village.
// La même question et le même quiz partout en France le même jour. Une seule réponse par habitant
// et par jour (UNIQUE en base), XP une seule fois. Le quiz ne révèle jamais les bonnes réponses
// avant que l'habitant ait joué.
// Seule lecture hors de la commune : le TOTAL anonyme des réponses de toute la France à la
// question du jour (des comptes par choix, jamais une ligne ni un nom) — pour « votre village /
// toute la France ».
import { Hono } from 'hono';
import { z } from 'zod';
import { jwtMiddleware } from '../middleware/jwt';
import { supabaseSelect, supabaseInsert, supabaseUpdate, supabaseCount } from '../db';
import { attribuerXp, XP_ACTIONS } from '../lib/gamification';
import { QUESTIONS_DU_JOUR, QUIZ } from '../lib/rituels-contenu';
import { etatEveil } from '../lib/eveil-village';
import { decouvrirCommune } from '../lib/decouvrir-commune';

const app = new Hono();
app.use('*', jwtMiddleware);

// Jour en heure de Paris (AAAA-MM-JJ) et rang du jour depuis une date fixe : même contenu partout.
export function jourParis(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function rangDuJour(jour: string): number {
  return Math.floor((Date.parse(`${jour}T00:00:00Z`) - Date.parse('2026-01-01T00:00:00Z')) / 86400000);
}
const modulo = (n: number, m: number) => ((n % m) + m) % m;
// Rotation ancrée (2026-12-02, état des lieux point 4d). Avant, « rang du jour modulo taille de la
// liste » : ajouter une question ou un jeu changeait le contenu DU JOUR, alors que des habitants y avaient
// déjà répondu (réponses et scores comparés à d'autres questions). Désormais, le jour d'ancrage affiche
// ce qu'affichait l'ancienne formule (question 56, jeu 5), puis on avance d'un cran par jour dans l'ordre
// des listes avant de reboucler : un ajout en fin de liste ne change rien au jour même ni aux suivants.
export const JOUR_ANCRE = '2026-12-02';
const QUESTION_ANCRE = 56; // = rang 335 modulo 93 questions (ancienne formule)
const JEU_ANCRE = 5;       // = rang 335 modulo 30 jeux (ancienne formule)
const joursDepuisAncre = (jour: string) => rangDuJour(jour) - rangDuJour(JOUR_ANCRE);
export function questionDuJour(jour: string) {
  return QUESTIONS_DU_JOUR[modulo(QUESTION_ANCRE + joursDepuisAncre(jour), QUESTIONS_DU_JOUR.length)];
}
export function quizDuJour(jour: string) {
  const nbJeux = Math.floor(QUIZ.length / 3);
  const debut = modulo(JEU_ANCRE + joursDepuisAncre(jour), nbJeux) * 3;
  return QUIZ.slice(debut, debut + 3);
}

async function resultatsQuestion(env: any, commune_id: string, jour: string, nbChoix: number) {
  const village = await supabaseSelect(env, 'reponses_question_jour', { select: 'choix', commune_id: `eq.${commune_id}`, jour: `eq.${jour}` });
  const france = await Promise.all(Array.from({ length: nbChoix }, (_, i) =>
    supabaseCount(env, 'reponses_question_jour', { jour: `eq.${jour}`, choix: `eq.${i}` })));
  return {
    village: Array.from({ length: nbChoix }, (_, i) => village.filter((r: any) => r.choix === i).length),
    france,
  };
}

// GET /question — la question du jour, ma réponse et (si j'ai répondu) les résultats.
app.get('/question', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const jour = jourParis();
  const question = questionDuJour(jour);
  const [mienne] = await supabaseSelect(c.env, 'reponses_question_jour', { select: 'choix', user_id: `eq.${user_id}`, jour: `eq.${jour}` });
  return c.json({
    jour, question: question.q, choix: question.choix, ma_reponse: mienne?.choix ?? null,
    ...(mienne ? await resultatsQuestion(c.env, commune_id, jour, question.choix.length) : {}),
  });
});

app.post('/question', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const jour = jourParis();
  const question = questionDuJour(jour);
  const body = z.object({ choix: z.number().int().min(0).max(question.choix.length - 1) }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ erreur: 'Réponse invalide' }, 400);
  try {
    await supabaseInsert(c.env, 'reponses_question_jour', { commune_id, user_id, jour, choix: body.data.choix });
  } catch {
    return c.json({ erreur: 'Vous avez déjà répondu aujourd’hui. Revenez demain !' }, 409);
  }
  const xp = await attribuerXp(c.env, commune_id, user_id, XP_ACTIONS.question_du_jour);
  return c.json({ ma_reponse: body.data.choix, ...(await resultatsQuestion(c.env, commune_id, jour, question.choix.length)), ...xp });
});

async function statsQuizVillage(env: any, commune_id: string, jour: string) {
  const parties = await supabaseSelect(env, 'quiz_parties', { select: 'score', commune_id: `eq.${commune_id}`, jour: `eq.${jour}` });
  const total = parties.reduce((s: number, p: any) => s + p.score, 0);
  return { joueurs: parties.length, moyenne: parties.length ? Math.round((total / parties.length) * 10) / 10 : null, sans_faute: parties.filter((p: any) => p.score === 3).length };
}

// GET /quiz — les 3 questions du jour (sans les réponses tant qu'on n'a pas joué).
app.get('/quiz', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const jour = jourParis();
  const quiz = quizDuJour(jour);
  const [[partie], [user]] = await Promise.all([
    supabaseSelect(c.env, 'quiz_parties', { select: 'reponses,score', user_id: `eq.${user_id}`, jour: `eq.${jour}` }),
    supabaseSelect(c.env, 'users', { select: 'quiz_serie,quiz_dernier_jour', id: `eq.${user_id}`, commune_id: `eq.${commune_id}` }),
  ]);
  return c.json({
    jour,
    questions: quiz.map((q) => ({ q: q.q, choix: q.choix, ...(partie ? { bonne: q.bonne, info: q.info } : {}) })),
    partie: partie ?? null,
    serie: user?.quiz_serie ?? 0,
    village: partie ? await statsQuizVillage(c.env, commune_id, jour) : null,
  });
});

app.post('/quiz', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const jour = jourParis();
  const quiz = quizDuJour(jour);
  const body = z.object({ reponses: z.array(z.number().int().min(0).max(5)).length(quiz.length) }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ erreur: 'Réponses invalides' }, 400);
  const score = quiz.reduce((s, q, i) => s + (body.data.reponses[i] === q.bonne ? 1 : 0), 0);
  try {
    await supabaseInsert(c.env, 'quiz_parties', { commune_id, user_id, jour, reponses: body.data.reponses, score });
  } catch {
    return c.json({ erreur: 'Vous avez déjà joué aujourd’hui. Nouveau quiz demain !' }, 409);
  }
  // Série : jours consécutifs joués (heure de Paris).
  const [user] = await supabaseSelect(c.env, 'users', { select: 'quiz_serie,quiz_dernier_jour', id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  const hier = jourParis(new Date(Date.parse(`${jour}T12:00:00Z`) - 86400000));
  const serie = user?.quiz_dernier_jour === hier ? (user.quiz_serie ?? 0) + 1 : 1;
  await supabaseUpdate(c.env, 'users', { quiz_serie: serie, quiz_dernier_jour: jour }, { id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  const xp = await attribuerXp(c.env, commune_id, user_id, XP_ACTIONS.quiz_participation + score * XP_ACTIONS.quiz_bonne_reponse);
  return c.json({
    score, serie,
    questions: quiz.map((q) => ({ q: q.q, choix: q.choix, bonne: q.bonne, info: q.info })),
    partie: { reponses: body.data.reponses, score },
    village: await statsQuizVillage(c.env, commune_id, jour),
    ...xp,
  });
});

// GET /eveil — la jauge « Éveillez votre village » (migration 130).
app.get('/eveil', async (c) => {
  const etat = await etatEveil(c.env, c.get('commune_id'));
  if (!etat) return c.json({ erreur: 'Commune introuvable' }, 404);
  return c.json(etat);
});

// GET /decouvrir — « Découvrir ma commune » (migration 131) : Wikipédia + monuments historiques,
// contenu public mis en cache 30 jours.
app.get('/decouvrir', async (c) => {
  return c.json(await decouvrirCommune(c.env, c.get('commune_id')));
});

// POST /appli-installee — l'appli a été ouverte depuis l'écran d'accueil (migration 132). Déclaratif
// (détecté par le navigateur), noté une seule fois ; ne compte que pour « Mes premiers pas ».
app.post('/appli-installee', async (c) => {
  await supabaseUpdate(c.env, 'users', { appli_installee_le: new Date().toISOString() }, {
    id: `eq.${c.get('user_id')}`, commune_id: `eq.${c.get('commune_id')}`, appli_installee_le: 'is.null',
  });
  return c.json({ ok: true });
});

// GET /premiers-pas — 6 missions pour bien démarrer ; toutes faites : +30 XP et le badge « Bien
// arrivé », une seule fois (le badge sert de garde-fou anti-farming).
app.get('/premiers-pas', async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const f = { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}` };
  const [invites, questions, quiz, [user], enigmes, trouvees, appareils, [badge]] = await Promise.all([
    supabaseCount(c.env, 'parrainages', { commune_id: `eq.${commune_id}`, parrain_id: `eq.${user_id}` }),
    supabaseCount(c.env, 'reponses_question_jour', f),
    supabaseCount(c.env, 'quiz_parties', f),
    supabaseSelect(c.env, 'users', { select: 'appli_installee_le', id: `eq.${user_id}`, commune_id: `eq.${commune_id}` }),
    supabaseCount(c.env, 'photos_enigmes', f),
    supabaseCount(c.env, 'enigme_reussites', f),
    supabaseCount(c.env, 'push_subscriptions', f),
    supabaseSelect(c.env, 'badges_obtenus', { select: 'id', ...f, cle_badge: 'eq.bien_arrive' }),
  ]);
  const missions = [
    { cle: 'notifications', fait: appareils > 0 },
    { cle: 'question', fait: questions > 0 },
    { cle: 'quiz', fait: quiz > 0 },
    { cle: 'inviter', fait: invites > 0 },
    // « Publier une alerte » retiré le 2026-12-01 (poussait aux faux signalements) : installer l'appli.
    { cle: 'installer', fait: Boolean(user?.appli_installee_le) },
    { cle: 'enigme', fait: enigmes + trouvees > 0 },
  ];
  const tout = missions.every((m) => m.fait);
  let recompense = null;
  if (tout && !badge) {
    await supabaseInsert(c.env, 'badges_obtenus', { commune_id, user_id, cle_badge: 'bien_arrive' });
    recompense = await attribuerXp(c.env, commune_id, user_id, XP_ACTIONS.premiers_pas_termines);
    recompense.nouveaux_badges = ['bien_arrive', ...(recompense.nouveaux_badges ?? [])];
  }
  return c.json({ missions, termine: tout, deja_recompense: Boolean(badge), bonus_xp: XP_ACTIONS.premiers_pas_termines, ...(recompense ?? {}) });
});

export default app;
