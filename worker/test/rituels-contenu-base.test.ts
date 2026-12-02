// worker/test/rituels-contenu-base.test.ts
// Migration 134 : question du jour et quiz gérés en base depuis le backoffice. Le contenu d'un jour est
// figé au premier affichage ; continuité avec la rotation du code ; garde-fous du backoffice.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import { choisirJour, contenuDuJour, questionDuCode, quizDuCode, jourParis, type LigneQuestion, type LigneQuiz } from '../src/lib/rituels-jour';
import { QUESTIONS_DU_JOUR, QUIZ } from '../src/lib/rituels-contenu';
import rituelsBackoffice from '../src/backoffice/rituels';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let role: string;
const ENV: any = { JWT_SECRET: 'secret-de-test', SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };
let compteur = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++compteur).padStart(12, '0')}`;

// Reprise identique à la migration 134 : rang = position dans les listes du code.
function reprise() {
  return {
    rituels_questions: QUESTIONS_DU_JOUR.map((q, k) => ({ id: uuid(), rang: k, question: q.q, choix: q.choix, masquee: false })),
    rituels_quiz: QUIZ.map((q, k) => ({ id: uuid(), rang: k, question: q.q, choix: q.choix, bonne: q.bonne, info: q.info, masquee: false })),
    rituels_jours: [] as Ligne[],
  };
}

function correspond(l: Ligne, k: string, v: string) {
  if (v.startsWith('eq.')) return String(l[k]) === v.slice(3);
  if (v.startsWith('lt.')) return String(l[k]) < v.slice(3);
  return true;
}
function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const t = (db[table] ??= []);
  const m = init?.method || 'GET';
  const filtres = [...url.searchParams.entries()].filter(([k]) => !['select', 'order', 'limit', 'offset'].includes(k));
  const garde = (l: Ligne) => filtres.every(([k, v]) => correspond(l, k, v));
  if (m === 'GET') {
    let lignes = t.filter(garde);
    const ordre = url.searchParams.get('order');
    if (ordre) {
      const [col, sens] = ordre.split('.');
      lignes = [...lignes].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (sens === 'desc' ? -1 : 1));
    }
    const limite = Number(url.searchParams.get('limit') || 0);
    if (limite) lignes = lignes.slice(0, limite);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  }
  if (m === 'POST') {
    const l = { id: uuid(), masquee: false, ...JSON.parse(String(init.body)) };
    if (table === 'rituels_jours' && t.some((x) => x.jour === l.jour)) return Promise.resolve(new Response('{"code":"23505"}', { status: 409 }));
    if (table === 'staff_backoffice') return Promise.resolve(new Response('[]', { status: 201 }));
    t.push(l);
    return Promise.resolve(new Response(JSON.stringify([l]), { status: 201 }));
  }
  if (m === 'PATCH') {
    const l = t.filter(garde);
    l.forEach((x) => Object.assign(x, JSON.parse(String(init.body))));
    return Promise.resolve(new Response(JSON.stringify(l), { status: 200 }));
  }
  return Promise.reject(new Error(m));
}

async function bo(chemin: string, init: RequestInit = {}) {
  const jeton = await sign({ staff_id: 's1', scope: 'backoffice', exp: Math.floor(Date.now() / 1000) + 600 }, ENV.JWT_SECRET);
  return rituelsBackoffice.request(chemin, { ...init, headers: { Cookie: `agora_bo=${jeton}`, 'Content-Type': 'application/json' } }, ENV);
}

beforeEach(() => {
  compteur = 0;
  role = 'admin';
  db = { ...reprise(), journal_activite: [] };
  db.staff_backoffice = [{ id: 's1', get role() { return role; } }];
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

const lendemain = (jour: string, n = 1) => new Date(Date.parse(jour + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

describe('choix du contenu du jour (en base)', () => {
  it('le premier jour en base reprend exactement la rotation du code, puis avance d’un cran par jour', async () => {
    let jour = '2026-12-03';
    for (let n = 0; n < 5; n++) {
      const c = await contenuDuJour(ENV, jour);
      expect(c.source).toBe('base');
      expect({ q: c.question.q, choix: c.question.choix }).toEqual({ q: questionDuCode(jour).q, choix: questionDuCode(jour).choix });
      expect(c.quiz.map((q) => q.q)).toEqual(quizDuCode(jour).map((q) => q.q));
      jour = lendemain(jour);
    }
    expect(db.rituels_jours).toHaveLength(5);
  });

  it('un jour figé ne change plus, même si on masque ou réordonne ensuite', async () => {
    const avant = await contenuDuJour(ENV, '2026-12-03');
    for (const l of db.rituels_quiz) l.masquee = true;
    db.rituels_questions[0].rang = 9999;
    const apres = await contenuDuJour(ENV, '2026-12-03');
    expect(apres.question).toEqual(avant.question);
    expect(apres.quiz).toEqual(avant.quiz);
  });

  it('saute les questions masquées et reboucle en fin de liste', () => {
    const qs: LigneQuestion[] = [0, 1, 2].map((k) => ({ id: 'q' + k, rang: k, question: 'Question ' + k, choix: ['a', 'b'], masquee: k === 1 }));
    const qz: LigneQuiz[] = [0, 1, 2, 3, 4].map((k) => ({ id: 'z' + k, rang: k, question: 'Quiz ' + k, choix: ['a', 'b', 'c'], bonne: 0, info: 'info', masquee: k === 3 }));
    const c = choisirJour(qs, qz, '2026-12-10', { question_id: 'q0', quiz_ids: ['z0', 'z1', 'z2'] })!;
    expect(c.question.id).toBe('q2');
    expect(c.quiz.map((l) => l.id)).toEqual(['z4', 'z0', 'z1']);
  });

  it('secours : listes du code si les tables sont vides ou absentes', async () => {
    db.rituels_questions = [];
    const c = await contenuDuJour(ENV, '2026-12-03');
    expect(c.source).toBe('code');
    expect(c.question.q).toBe(questionDuCode('2026-12-03').q);
    expect(db.rituels_jours).toHaveLength(0);
  });

  it('un aperçu (demain) ne fige rien', async () => {
    await contenuDuJour(ENV, '2026-12-04', { figer: false });
    expect(db.rituels_jours).toHaveLength(0);
  });
});

describe('backoffice « Rituels du jour »', () => {
  it('liste tout avec aujourd’hui verrouillé et l’aperçu de demain', async () => {
    const r = await (await bo('/')).json() as any;
    expect(r.source).toBe('base');
    expect(r.jour).toBe(jourParis());
    expect(r.questions).toHaveLength(93);
    expect(r.quiz).toHaveLength(270);
    expect(r.cycle).toEqual({ questions: 93, quiz: 90 });
    const verrouillees = r.quiz.filter((q: any) => q.aujourdhui).map((q: any) => q.question);
    expect(verrouillees).toEqual(r.aujourdhui.quiz.map((q: any) => q.q));
    expect(r.demain.question.q).not.toBe(r.aujourdhui.question.q);
  });

  it('refuse de modifier, masquer ou déplacer ce qui est posé aujourd’hui', async () => {
    const r = await (await bo('/')).json() as any;
    const id = r.aujourdhui.question.id;
    const corps = JSON.stringify({ question: 'Une autre question ?', choix: ['Oui', 'Non'] });
    expect((await bo(`/questions/${id}`, { method: 'PUT', body: corps })).status).toBe(409);
    expect((await bo(`/questions/${id}/masquer`, { method: 'POST' })).status).toBe(409);
    expect((await bo(`/quiz/${r.aujourdhui.quiz[0].id}/prochain`, { method: 'POST' })).status).toBe(409);
  });

  it('ajoute « en prochain » : la question passe dès demain', async () => {
    await bo('/');
    const res = await bo('/questions', { method: 'POST', body: JSON.stringify({ question: 'Vous irez à la fête du village ?', choix: ['Oui', 'Non', 'Peut-être'], position: 'prochain' }) });
    expect(res.status).toBe(201);
    const r = await (await bo('/')).json() as any;
    expect(r.demain.question.q).toBe('Vous irez à la fête du village ?');
    expect(db.journal_activite.at(-1)?.action).toContain('en prochain');
  });

  it('ajoute en fin de liste, modifie, masque et réaffiche', async () => {
    const res = await bo('/quiz', { method: 'POST', body: JSON.stringify({ question: 'Quel fleuve traverse Abbeville ?', choix: ['La Somme', 'La Seine', 'L’Oise'], bonne: 0, info: 'La Somme, qui finit dans sa baie.' }) });
    expect(res.status).toBe(201);
    const nouvelle = db.rituels_quiz.at(-1)!;
    expect(nouvelle.rang).toBe(270);
    const modif = { question: 'Quel fleuve traverse Abbeville ?', choix: ['La Seine', 'La Somme', 'L’Oise'], bonne: 1, info: 'La Somme, qui finit dans sa baie.' };
    expect((await bo(`/quiz/${nouvelle.id}`, { method: 'PUT', body: JSON.stringify(modif) })).status).toBe(200);
    expect(nouvelle.bonne).toBe(1);
    expect((await bo(`/quiz/${nouvelle.id}/masquer`, { method: 'POST' })).status).toBe(200);
    expect(nouvelle.masquee).toBe(true);
    expect((await bo(`/quiz/${nouvelle.id}/afficher`, { method: 'POST' })).status).toBe(200);
    expect(nouvelle.masquee).toBe(false);
  });

  it('valide les champs (choix en double, bonne réponse, longueurs)', async () => {
    const mauvais = [
      { question: 'Question ?', choix: ['Oui', 'oui'] },
      { question: 'Q', choix: ['Oui', 'Non'] },
      { question: 'Question ?', choix: ['Un seul'] },
    ];
    for (const m of mauvais) expect((await bo('/questions', { method: 'POST', body: JSON.stringify(m) })).status).toBe(400);
    expect((await bo('/quiz', { method: 'POST', body: JSON.stringify({ question: 'Question ?', choix: ['a', 'b', 'c'], bonne: 3, info: 'Une info.' }) })).status).toBe(400);
  });

  it('garde au moins une semaine de questions actives', async () => {
    for (const l of db.rituels_questions.slice(7)) l.masquee = true;
    const r = await (await bo('/')).json() as any;
    const autre = db.rituels_questions.slice(0, 7).find((l) => l.id !== r.aujourdhui.question.id)!;
    expect((await bo(`/questions/${autre.id}/masquer`, { method: 'POST' })).status).toBe(409);
  });

  it('écriture réservée au compte administrateur', async () => {
    role = 'assistant';
    expect((await bo('/questions', { method: 'POST', body: JSON.stringify({ question: 'Question ?', choix: ['Oui', 'Non'] }) })).status).toBe(403);
    expect((await bo('/')).status).toBe(200);
  });
});
