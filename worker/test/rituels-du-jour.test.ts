// worker/test/rituels-du-jour.test.ts
// Migration 129 : question du jour et quiz du village. Une réponse par jour (XP une seule fois),
// bonnes réponses du quiz jamais révélées avant d'avoir joué, résultats France = comptes anonymes.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import rituels, { jourParis, questionDuJour, quizDuJour, JOUR_ANCRE } from '../src/routes/rituels';
import { QUESTIONS_DU_JOUR, QUIZ } from '../src/lib/rituels-contenu';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', JWT_SECRET };

function correspond(v: any, f: string) {
  if (f.startsWith('eq.')) return String(v) === f.slice(3);
  if (f.startsWith('in.(')) return f.slice(4, -1).split(',').includes(String(v));
  return true;
}
function filtrer(t: Ligne[], p: URLSearchParams) {
  let l = [...t];
  for (const [k, v] of p.entries()) if (!['select', 'order', 'limit', 'offset'].includes(k)) l = l.filter((x) => correspond(x[k], v));
  return l;
}
function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const t = (db[table] ??= []);
  const m = init?.method || 'GET';
  if (m === 'GET') {
    const l = filtrer(t, url.searchParams);
    if (String(init?.headers?.Prefer || '').includes('count=exact')) return Promise.resolve(new Response('[]', { status: 200, headers: { 'content-range': `0-0/${l.length}` } }));
    return Promise.resolve(new Response(JSON.stringify(l), { status: 200 }));
  }
  if (m === 'POST') {
    const corps = JSON.parse(String(init.body));
    const lignes = (Array.isArray(corps) ? corps : [corps]).map((l: Ligne) => ({ id: crypto.randomUUID(), ...l }));
    if (['reponses_question_jour', 'quiz_parties'].includes(table) && lignes.some((l) => t.some((x) => x.user_id === l.user_id && x.jour === l.jour))) {
      return Promise.resolve(new Response('doublon', { status: 409 }));
    }
    t.push(...lignes);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 201 }));
  }
  if (m === 'PATCH') {
    const corps = JSON.parse(String(init.body));
    const l = filtrer(t, url.searchParams);
    l.forEach((x) => Object.assign(x, corps));
    return Promise.resolve(new Response(JSON.stringify(l), { status: 200 }));
  }
  return Promise.reject(new Error(m));
}
async function req(chemin: string, init: any = {}, user_id = 'u1', commune_id = 'c1') {
  const token = await sign({ user_id, commune_id, role: 'citoyen', exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET);
  return rituels.request(chemin, { ...init, headers: { Cookie: `agora_access=${token}`, 'Content-Type': 'application/json' } }, ENV);
}
const user = (id: string) => db.users.find((u) => u.id === id)!;

beforeEach(() => {
  db = { users: [{ id: 'u1', commune_id: 'c1', xp: 0, niveau: 1 }, { id: 'u2', commune_id: 'c2', xp: 0, niveau: 1 }], badges_obtenus: [] };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('contenu', () => {
  it('même contenu partout le même jour, 3 questions de quiz valides', () => {
    expect(questionDuJour('2026-12-01')).toEqual(questionDuJour('2026-12-01'));
    expect(quizDuJour('2026-12-01')).toHaveLength(3);
    for (const q of QUIZ) expect(q.bonne).toBeLessThan(q.choix.length);
    for (const q of QUESTIONS_DU_JOUR) expect(q.choix.length).toBeGreaterThanOrEqual(2);
    expect(jourParis(new Date('2026-12-01T23:30:00Z'))).toBe('2026-12-02'); // minuit passé à Paris
  });
});

// Banque enrichie et rotation ancrée (état des lieux du 2026-12-02, point 4d).
describe('banque de contenu et rotation', () => {
  const plusJours = (jour: string, n: number) => new Date(Date.parse(jour + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const rang = (jour: string) => Math.floor((Date.parse(jour + 'T00:00:00Z') - Date.parse('2026-01-01T00:00:00Z')) / 86400000);

  it('le jour de l’enrichissement et les suivants gardent le contenu de l’ancienne formule', () => {
    // Ancienne formule : rang modulo 30 jeux (90 premières questions) et modulo 93 questions du jour.
    for (let n = 0; n <= 24; n++) {
      const jour = plusJours(JOUR_ANCRE, n);
      const debut = (rang(jour) % 30) * 3;
      expect(quizDuJour(jour)).toEqual(QUIZ.slice(0, 90).slice(debut, debut + 3).map((q) => ({ id: null, ...q })));
      expect(questionDuJour(jour)).toEqual({ id: null, ...QUESTIONS_DU_JOUR[rang(jour) % 93] });
    }
  });

  it('au moins 90 jours de quiz sans répétition, puis tous les jeux reviennent', () => {
    const nbJeux = QUIZ.length / 3;
    expect(Number.isInteger(nbJeux)).toBe(true);
    expect(nbJeux).toBeGreaterThanOrEqual(90);
    const vus = new Set(Array.from({ length: nbJeux }, (_, n) => quizDuJour(plusJours(JOUR_ANCRE, n))[0].q));
    expect(vus.size).toBe(nbJeux);
  });

  it('chaque question est complète, unique, et la bonne réponse n’est pas toujours au même endroit', () => {
    const textes = new Set<string>();
    const positions = [0, 0, 0];
    for (const q of QUIZ) {
      expect(q.choix).toHaveLength(3);
      expect(new Set(q.choix).size).toBe(3);
      expect(q.bonne).toBeGreaterThanOrEqual(0);
      expect(q.info.length).toBeGreaterThan(10);
      expect(textes.has(q.q)).toBe(false);
      textes.add(q.q);
      positions[q.bonne] += 1;
    }
    for (const n of positions) expect(n / QUIZ.length).toBeLessThan(0.5);
  });

  it('un ajout en fin de liste ne change pas le contenu du jour', () => {
    const aujourdhui = plusJours(JOUR_ANCRE, 3);
    const avant = quizDuJour(aujourdhui);
    QUIZ.push({ q: 'a', choix: ['1', '2', '3'], bonne: 0, info: 'x' }, { q: 'b', choix: ['1', '2', '3'], bonne: 0, info: 'x' }, { q: 'c', choix: ['1', '2', '3'], bonne: 0, info: 'x' });
    try {
      expect(quizDuJour(aujourdhui)).toEqual(avant);
    } finally {
      QUIZ.splice(-3, 3);
    }
  });
});

describe('question du jour', () => {
  it('une seule réponse par jour, XP une fois, résultats village et France (comptes seulement)', async () => {
    const r1 = await req('/question', { method: 'POST', body: JSON.stringify({ choix: 0 }) });
    expect(r1.status).toBe(200);
    await req('/question', { method: 'POST', body: JSON.stringify({ choix: 1 }) }, 'u2', 'c2');
    const r2 = await req('/question', { method: 'POST', body: JSON.stringify({ choix: 1 }) });
    expect(r2.status).toBe(409);
    expect(user('u1').xp).toBe(2);
    const vue = await (await req('/question')).json() as any;
    expect(vue.ma_reponse).toBe(0);
    expect(vue.village[0]).toBe(1);
    expect(vue.village.reduce((a: number, b: number) => a + b, 0)).toBe(1); // jamais la réponse de c2
    expect(vue.france[0] + vue.france[1]).toBe(2);
  });

  it('refuse un choix hors limites', async () => {
    expect((await req('/question', { method: 'POST', body: JSON.stringify({ choix: 9 }) })).status).toBe(400);
  });
});

describe('Mes premiers pas', () => {
  it('« Installer l\'application » remplace « Publier une alerte » et se coche à l\'ouverture depuis l\'icône', async () => {
    const avant = await (await req('/premiers-pas')).json() as any;
    expect(avant.missions.map((m: any) => m.cle)).not.toContain('alerte');
    expect(avant.missions.find((m: any) => m.cle === 'installer').fait).toBe(false);
    expect((await req('/appli-installee', { method: 'POST' })).status).toBe(200);
    const apres = await (await req('/premiers-pas')).json() as any;
    expect(apres.missions.find((m: any) => m.cle === 'installer').fait).toBe(true);
  });
});

describe('quiz du village', () => {
  it('ne révèle pas les bonnes réponses avant d\'avoir joué', async () => {
    const vue = await (await req('/quiz')).json() as any;
    expect(vue.questions).toHaveLength(3);
    expect(vue.questions.every((q: any) => q.bonne === undefined)).toBe(true);
  });

  it('score, XP (1 + 2 par bonne réponse), série, un seul essai', async () => {
    const bonnes = quizDuJour(jourParis()).map((q) => q.bonne);
    const r = await (await req('/quiz', { method: 'POST', body: JSON.stringify({ reponses: bonnes }) })).json() as any;
    expect(r.score).toBe(3);
    expect(r.serie).toBe(1);
    expect(user('u1').xp).toBe(7);
    expect((await req('/quiz', { method: 'POST', body: JSON.stringify({ reponses: bonnes }) })).status).toBe(409);
    const vue = await (await req('/quiz')).json() as any;
    expect(vue.questions[0].bonne).toBe(bonnes[0]);
    expect(vue.village).toMatchObject({ joueurs: 1, sans_faute: 1 });
  });

  it('la série continue si on a joué la veille', async () => {
    const hier = jourParis(new Date(Date.now() - 86400000));
    Object.assign(user('u1'), { quiz_serie: 4, quiz_dernier_jour: hier });
    const r = await (await req('/quiz', { method: 'POST', body: JSON.stringify({ reponses: [0, 0, 0] }) })).json() as any;
    expect(r.serie).toBe(5);
  });
});
