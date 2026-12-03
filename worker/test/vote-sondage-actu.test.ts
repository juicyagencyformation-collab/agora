// worker/test/vote-sondage-actu.test.ts
// Sondage d'une actu (2026-12-03) : le vote REMPLACE les votes précédents de la personne. Avant, au
// 2e choix d'un sondage à plusieurs réponses, rien ne passait (1er choix réinséré, refusé), et sur un
// sondage à réponse unique, changer d'avis ajoutait un 2e vote. Résultats renvoyés pour la mise à
// jour sur place ; choix d'un autre sondage et sondage clôturé refusés.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import actus from '../src/routes/actus';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', JWT_SECRET };
const S_MULTI = '11111111-1111-4111-8111-111111111111';
const S_UNIQUE = '22222222-2222-4222-8222-222222222222';
const ch = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const correspond = (v: any, f: string) => (f.startsWith('eq.') ? String(v) === f.slice(3) : true);
const filtrer = (t: Ligne[], p: URLSearchParams) => t.filter((x) => [...p.entries()]
  .every(([k, v]) => ['select', 'order', 'limit', 'offset'].includes(k) || correspond(x[k], v)));

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const t = (db[table] ??= []);
  const m = init?.method || 'GET';
  if (m === 'GET') return Promise.resolve(new Response(JSON.stringify(filtrer(t, url.searchParams)), { status: 200 }));
  if (m === 'DELETE') {
    const garder = t.filter((x) => !filtrer([x], url.searchParams).length);
    db[table] = garder;
    return Promise.resolve(new Response(null, { status: 204 }));
  }
  if (m === 'POST') {
    const lignes = [JSON.parse(String(init.body))].flat();
    // UNIQUE(sondage_id, choix_id, user_id) comme en base.
    if (table === 'article_sondage_votes' && lignes.some((l) => t.some((x) => x.sondage_id === l.sondage_id && x.choix_id === l.choix_id && x.user_id === l.user_id))) {
      return Promise.resolve(new Response('duplicate key', { status: 409 }));
    }
    t.push(...lignes);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 201 }));
  }
  return Promise.reject(new Error(m));
}

async function voter(article: string, choix_ids: string[], user_id = 'u1', commune_id = 'c1') {
  const token = await sign({ user_id, commune_id, role: 'citoyen', exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET);
  const res = await actus.request(`/${article}/vote`, {
    method: 'POST', body: JSON.stringify({ choix_ids }),
    headers: { Cookie: `agora_access=${token}`, 'Content-Type': 'application/json' },
  }, ENV);
  return { status: res.status, data: await res.json() as any };
}
const mesVotes = (sondage: string, user = 'u1') => db.article_sondage_votes.filter((v) => v.sondage_id === sondage && v.user_id === user).map((v) => v.choix_id).sort();

beforeEach(() => {
  db = {
    article_sondages: [
      { id: S_MULTI, commune_id: 'c1', article_id: 'a-multi', multi_choix: true, closes_at: null },
      { id: S_UNIQUE, commune_id: 'c1', article_id: 'a-unique', multi_choix: false, closes_at: null },
      { id: 's-clos', commune_id: 'c1', article_id: 'a-clos', multi_choix: false, closes_at: '2020-01-01T00:00:00Z' },
    ],
    article_sondage_choix: [
      { id: ch(1), commune_id: 'c1', sondage_id: S_MULTI, label: 'Pétanque', ordre: 0 },
      { id: ch(2), commune_id: 'c1', sondage_id: S_MULTI, label: 'Belote', ordre: 1 },
      { id: ch(3), commune_id: 'c1', sondage_id: S_MULTI, label: 'Loto', ordre: 2 },
      { id: ch(4), commune_id: 'c1', sondage_id: S_UNIQUE, label: 'Oui', ordre: 0 },
      { id: ch(5), commune_id: 'c1', sondage_id: S_UNIQUE, label: 'Non', ordre: 1 },
      { id: ch(6), commune_id: 'c1', sondage_id: 's-clos', label: 'Oui', ordre: 0 },
    ],
    article_sondage_votes: [],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('vote au sondage d’une actu', () => {
  it('plusieurs réponses : le 2e choix s’ajoute au 1er, et on peut en retirer un', async () => {
    expect((await voter('a-multi', [ch(1)])).status).toBe(200);
    const r = await voter('a-multi', [ch(1), ch(2)]); // l'app envoie TOUS les choix cochés
    expect(r.status).toBe(200);
    expect(mesVotes(S_MULTI)).toEqual([ch(1), ch(2)]);
    expect(r.data.sondage).toMatchObject({ total_votes: 2, mes_votes: [ch(1), ch(2)] });
    expect(r.data.sondage.choix.map((c: any) => c.total)).toEqual([1, 1, 0]);
    await voter('a-multi', [ch(2)]);
    expect(mesVotes(S_MULTI)).toEqual([ch(2)]);
  });

  it('réponse unique : changer d’avis remplace le vote au lieu d’en ajouter un', async () => {
    await voter('a-unique', [ch(4)]);
    await voter('a-unique', [ch(5)]);
    expect(mesVotes(S_UNIQUE)).toEqual([ch(5)]);
    expect((await voter('a-unique', [ch(4), ch(5)])).status).toBe(400);
  });

  it('ne touche pas aux votes des autres habitants', async () => {
    await voter('a-multi', [ch(3)], 'u2');
    await voter('a-multi', [ch(1)]);
    expect(mesVotes(S_MULTI, 'u2')).toEqual([ch(3)]);
    const r = await voter('a-multi', [ch(2)]);
    expect(r.data.sondage.total_votes).toBe(2);
    expect(r.data.sondage.mes_votes).toEqual([ch(2)]);
  });

  it('refuse un choix d’un autre sondage et un sondage clôturé', async () => {
    expect((await voter('a-multi', [ch(4)])).status).toBe(400);
    expect((await voter('a-clos', [ch(6)])).status).toBe(400);
    expect(db.article_sondage_votes).toHaveLength(0);
  });

  it('isolation : rien dans une autre commune', async () => {
    expect((await voter('a-multi', [ch(1)], 'u9', 'c2')).status).toBe(404);
  });
});
