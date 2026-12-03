// worker/test/forfait-commune.test.ts
// Fiche commune (2026-12-03) : le forfait ne prend que les valeurs lues partout ('Gratuit',
// 'Version complète', 'Fondateur') — un champ libre laissait passer « fondateur » en minuscules,
// compté comme payant. L'ancienne valeur d'une commune reste enregistrable telle quelle.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import administration from '../src/backoffice/administration';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const ENV: any = { JWT_SECRET: 'secret-de-test', SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const t = (db[table] ??= []);
  const garde = (l: Ligne) => [...url.searchParams.entries()].every(([k, v]) => ['select', 'limit'].includes(k) || String(l[k]) === v.replace(/^eq\./, ''));
  if ((init?.method || 'GET') === 'GET') return Promise.resolve(new Response(JSON.stringify(t.filter(garde)), { status: 200 }));
  if (init.method === 'PATCH') {
    const l = t.filter(garde);
    l.forEach((x) => Object.assign(x, JSON.parse(String(init.body))));
    return Promise.resolve(new Response(JSON.stringify(l), { status: 200 }));
  }
  return Promise.resolve(new Response('[]', { status: 201 }));
}
async function forfait(id: string, corps: any) {
  const jeton = await sign({ staff_id: 's1', scope: 'backoffice', exp: Math.floor(Date.now() / 1000) + 600 }, ENV.JWT_SECRET);
  return administration.request(`/communes/${id}/forfait`, {
    method: 'PATCH', body: JSON.stringify(corps), headers: { Cookie: `agora_bo=${jeton}`, 'Content-Type': 'application/json' },
  }, ENV);
}

beforeEach(() => {
  db = {
    staff_backoffice: [{ id: 's1', role: 'admin' }],
    communes: [{ id: 'c1', forfait: 'Gratuit', quota_go: null }, { id: 'c2', forfait: 'Essentiel', quota_go: 2 }],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('PATCH /communes/:id/forfait', () => {
  it('accepte une valeur connue', async () => {
    expect((await forfait('c1', { forfait: 'Fondateur' })).status).toBe(200);
    expect(db.communes[0].forfait).toBe('Fondateur');
  });

  it('refuse une faute de frappe (comptée comme payante sinon)', async () => {
    expect((await forfait('c1', { forfait: 'fondateur' })).status).toBe(400);
    expect(db.communes[0].forfait).toBe('Gratuit');
  });

  it('garde l’ancienne valeur d’une commune (changement du quota seul)', async () => {
    expect((await forfait('c2', { forfait: 'Essentiel', quota_go: 5 })).status).toBe(200);
    expect(db.communes[1]).toMatchObject({ forfait: 'Essentiel', quota_go: 5 });
  });
});
