// worker/src/backoffice/rituels.ts
// « ☀️ Rituels du jour » (backoffice, migration 134, 2026-12-02) : gérer la question du jour et les
// questions du quiz, nationales (la même partout en France le même jour). Lecture pour tout le staff,
// écriture réservée au compte administrateur (exigerAdmin), tracée dans le journal du staff.
// Garde-fous (voir lib/rituels-jour.ts, contenu figé au premier affichage) :
// - jamais de suppression : on masque (des réponses d'habitants sont rattachées aux positions des choix) ;
// - le contenu du jour en cours est verrouillé (ni modifié, ni masqué, ni déplacé) ;
// - « en prochain » glisse une question juste après celle du jour : elle passe dès demain ;
// - il reste toujours au moins une semaine de contenu actif.
import { Hono } from 'hono';
import { z } from 'zod';
import { supabaseSelect, supabaseInsert, supabaseUpdate, journaliser } from '../db';
import { backofficeMiddleware, exigerAdmin } from '../middleware/backoffice';
import { contenuDuJour, chargerListesRituels, NB_QUESTIONS_QUIZ, jourParis } from '../lib/rituels-jour';

const app = new Hono();
app.use('*', backofficeMiddleware);

// Minimum de contenu actif : une semaine (7 questions du jour, 7 jeux de quiz).
export const MIN_QUESTIONS_ACTIVES = 7;
export const MIN_QUIZ_ACTIFS = 7 * NB_QUESTIONS_QUIZ;

const choixSchema = (min: number, max: number) => z.array(z.string().trim().min(1, 'Choix vide').max(80, 'Choix trop long (80 caractères au plus)'))
  .min(min).max(max)
  .refine((l) => new Set(l.map((c) => c.toLowerCase())).size === l.length, 'Deux choix identiques');
const questionSchema = z.object({
  question: z.string().trim().min(5, 'Question trop courte').max(200, 'Question trop longue (200 caractères au plus)'),
  choix: choixSchema(2, 4),
});
const quizSchema = z.object({
  question: z.string().trim().min(5, 'Question trop courte').max(200, 'Question trop longue (200 caractères au plus)'),
  choix: choixSchema(3, 3),
  bonne: z.number().int().min(0).max(2),
  info: z.string().trim().min(5, 'Explication trop courte').max(300, 'Explication trop longue (300 caractères au plus)'),
});
const positionSchema = z.object({ position: z.enum(['fin', 'prochain']).default('fin') });

const TYPES = {
  questions: { table: 'rituels_questions', schema: questionSchema, libelle: 'question du jour', min: MIN_QUESTIONS_ACTIVES },
  quiz: { table: 'rituels_quiz', schema: quizSchema, libelle: 'question de quiz', min: MIN_QUIZ_ACTIFS },
} as const;
type Type = keyof typeof TYPES;

const premiereErreur = (e: z.ZodError) => e.issues[0]?.message || 'Champs invalides';
const demain = (jour: string) => new Date(Date.parse(`${jour}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);

// Ce qui est servi aujourd'hui (figé au passage s'il ne l'était pas encore : c'est ce que l'app
// afficherait au premier habitant) : identifiants verrouillés + rang de départ de « en prochain ».
async function servisAujourdhui(env: any) {
  const jour = jourParis();
  const contenu = await contenuDuJour(env, jour);
  return {
    jour, contenu,
    ids: new Set([contenu.question.id, ...contenu.quiz.map((q) => q.id)].filter(Boolean) as string[]),
    derniers: { questions: contenu.question.id, quiz: contenu.quiz[contenu.quiz.length - 1]?.id ?? null },
  };
}

// GET / — tout l'écran : aujourd'hui, demain (aperçu), les deux listes avec leur dernier passage.
app.get('/', async (c) => {
  try {
    const aujourdhui = await servisAujourdhui(c.env);
    const [lendemain, listes, jours] = await Promise.all([
      contenuDuJour(c.env, demain(aujourdhui.jour), { figer: false }),
      // Avant la migration 134 : listes vides, l'écran affiche le bandeau « migration pas encore lancée ».
      chargerListesRituels(c.env).catch(() => ({ questions: [], quiz: [] })),
      supabaseSelect(c.env, 'rituels_jours', { select: 'jour,question_id,quiz_ids', order: 'jour.asc', limit: '5000' }).catch(() => [] as any[]),
    ]);
    const derniereFois = new Map<string, string>();
    for (const j of jours) {
      derniereFois.set(j.question_id, j.jour);
      for (const id of j.quiz_ids) derniereFois.set(id, j.jour);
    }
    const enrichir = (l: any) => ({ ...l, servie_le: derniereFois.get(l.id) ?? null, aujourdhui: aujourdhui.ids.has(l.id) });
    const actives = (l: any[]) => l.filter((x) => !x.masquee).length;
    return c.json({
      source: aujourdhui.contenu.source,
      jour: aujourdhui.jour,
      aujourdhui: { question: aujourdhui.contenu.question, quiz: aujourdhui.contenu.quiz },
      demain: { jour: demain(aujourdhui.jour), question: lendemain.question, quiz: lendemain.quiz },
      questions: listes.questions.map(enrichir),
      quiz: listes.quiz.map(enrichir),
      cycle: { questions: actives(listes.questions), quiz: Math.floor(actives(listes.quiz) / NB_QUESTIONS_QUIZ) },
      minimum: { questions: MIN_QUESTIONS_ACTIVES, quiz: MIN_QUIZ_ACTIFS },
    });
  } catch (e) {
    console.error('Rituels (backoffice)', e);
    return c.json({ erreur: 'Chargement impossible (la migration 134 a-t-elle été lancée ?).' }, 500);
  }
});

const typeValide = (t: string | undefined): t is Type => t === 'questions' || t === 'quiz';

async function lireLigne(env: any, type: Type, id: string) {
  const [ligne] = await supabaseSelect(env, TYPES[type].table, { select: 'id,rang,question,masquee', id: `eq.${id}` });
  return ligne ?? null;
}

// Rang « en prochain » : juste après le dernier élément servi aujourd'hui (la question du jour, ou la
// 3e question du quiz), avant l'élément qui suivait — il passe donc dès demain.
async function rangEnProchain(env: any, type: Type): Promise<number> {
  const { derniers } = await servisAujourdhui(env);
  const listes = await chargerListesRituels(env);
  const liste = listes[type];
  const maxRang = liste.length ? Math.max(...liste.map((l) => l.rang)) : -1;
  const reference = liste.find((l) => l.id === derniers[type]);
  if (!reference) return maxRang + 1;
  const suivant = liste.filter((l) => l.rang > reference.rang).sort((a, b) => a.rang - b.rang)[0];
  return suivant ? (reference.rang + suivant.rang) / 2 : reference.rang + 1;
}

// POST /:type — ajouter (en fin de liste ou en prochain).
app.post('/:type', exigerAdmin, async (c) => {
  const type = c.req.param('type') ?? '';
  if (!typeValide(type)) return c.json({ erreur: 'Type inconnu' }, 404);
  const corps = await c.req.json().catch(() => null);
  const donnees = TYPES[type].schema.safeParse(corps);
  if (!donnees.success) return c.json({ erreur: premiereErreur(donnees.error) }, 400);
  const position = positionSchema.safeParse(corps ?? {});
  if (!position.success) return c.json({ erreur: 'Position invalide' }, 400);
  try {
    let rang: number;
    if (position.data.position === 'prochain') rang = await rangEnProchain(c.env, type);
    else {
      const [dernier] = await supabaseSelect(c.env, TYPES[type].table, { select: 'rang', order: 'rang.desc', limit: '1' });
      rang = (dernier?.rang ?? -1) + 1;
    }
    const [ligne] = await supabaseInsert(c.env, TYPES[type].table, { ...donnees.data, rang });
    await journaliser(c.env, c.get('staff_id'), `Rituels : ${TYPES[type].libelle} ajoutée${position.data.position === 'prochain' ? ' (en prochain)' : ''}`, donnees.data.question);
    return c.json({ ok: true, id: ligne?.id ?? null }, 201);
  } catch (e) {
    console.error('Rituels : ajout', e);
    return c.json({ erreur: 'Ajout impossible.' }, 500);
  }
});

// PUT /:type/:id — modifier (jamais le contenu du jour en cours).
app.put('/:type/:id', exigerAdmin, async (c) => {
  const type = c.req.param('type') ?? '';
  const id = c.req.param('id') ?? '';
  if (!typeValide(type) || !z.string().uuid().safeParse(id).success) return c.json({ erreur: 'Introuvable' }, 404);
  const donnees = TYPES[type].schema.safeParse(await c.req.json().catch(() => null));
  if (!donnees.success) return c.json({ erreur: premiereErreur(donnees.error) }, 400);
  if (!(await lireLigne(c.env, type, id))) return c.json({ erreur: 'Introuvable' }, 404);
  if ((await servisAujourdhui(c.env)).ids.has(id)) {
    return c.json({ erreur: 'Elle est posée aujourd’hui : modifiable dès demain (des habitants y ont peut-être déjà répondu).' }, 409);
  }
  await supabaseUpdate(c.env, TYPES[type].table, { ...donnees.data, maj_le: new Date().toISOString() }, { id: `eq.${id}` });
  await journaliser(c.env, c.get('staff_id'), `Rituels : ${TYPES[type].libelle} modifiée`, donnees.data.question);
  return c.json({ ok: true });
});

// POST /:type/:id/(masquer|afficher|prochain)
app.post('/:type/:id/:action', exigerAdmin, async (c) => {
  const type = c.req.param('type') ?? '';
  const id = c.req.param('id') ?? '';
  const action = c.req.param('action') ?? '';
  if (!typeValide(type) || !z.string().uuid().safeParse(id).success || !['masquer', 'afficher', 'prochain'].includes(action)) {
    return c.json({ erreur: 'Introuvable' }, 404);
  }
  const ligne = await lireLigne(c.env, type, id);
  if (!ligne) return c.json({ erreur: 'Introuvable' }, 404);
  if (action !== 'afficher' && (await servisAujourdhui(c.env)).ids.has(id)) {
    return c.json({ erreur: 'Elle est posée aujourd’hui : impossible de la masquer ou de la déplacer avant demain.' }, 409);
  }
  const maintenant = new Date().toISOString();
  if (action === 'masquer') {
    const listes = await chargerListesRituels(c.env);
    const actives = listes[type].filter((l) => !l.masquee).length;
    if (!ligne.masquee && actives - 1 < TYPES[type].min) {
      return c.json({ erreur: `Il faut garder au moins ${TYPES[type].min} ${type === 'quiz' ? 'questions de quiz' : 'questions du jour'} actives (une semaine).` }, 409);
    }
    await supabaseUpdate(c.env, TYPES[type].table, { masquee: true, maj_le: maintenant }, { id: `eq.${id}` });
  } else if (action === 'afficher') {
    await supabaseUpdate(c.env, TYPES[type].table, { masquee: false, maj_le: maintenant }, { id: `eq.${id}` });
  } else {
    await supabaseUpdate(c.env, TYPES[type].table, { rang: await rangEnProchain(c.env, type), masquee: false, maj_le: maintenant }, { id: `eq.${id}` });
  }
  const libelles: Record<string, string> = { masquer: 'masquée', afficher: 'réaffichée', prochain: 'passée en prochain' };
  await journaliser(c.env, c.get('staff_id'), `Rituels : ${TYPES[type].libelle} ${libelles[action]}`, ligne.question);
  return c.json({ ok: true });
});

export default app;
