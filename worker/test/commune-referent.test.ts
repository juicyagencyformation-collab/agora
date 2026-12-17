// worker/test/commune-referent.test.ts
// Référent·e de la commune (migration 142) : saisi par le staff dans la fiche commune (PATCH
// /administration/communes/:id/configuration), relu dans la fiche, email vérifié, et JAMAIS lu par une
// route de l'application (seuls le backoffice et l'export des données de la commune le connaissent).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import administration from '../src/backoffice/administration';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key', JWT_SECRET };

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';
  const ok = (d: any, s = 200) => Promise.resolve(new Response(JSON.stringify(d), { status: s }));
  const id = url.searchParams.get('id')?.replace(/^eq\./, '');
  const lignes = (db[table] || []).filter((l) => !id || l.id === id);
  if (methode === 'PATCH') {
    const corps = JSON.parse(String(init.body));
    lignes.forEach((l) => Object.assign(l, corps));
    return ok(lignes);
  }
  if (methode === 'POST') { (db[table] ??= []).push(JSON.parse(String(init.body))); return ok([], 201); }
  // Lecture : seulement les colonnes demandées, comme PostgREST.
  const colonnes = url.searchParams.get('select')?.split(',');
  return ok(lignes.map((l) => (colonnes ? Object.fromEntries(colonnes.filter((k) => k in l).map((k) => [k, l[k]])) : l)));
}

const session = async () => ({
  'Content-Type': 'application/json',
  Cookie: `agora_bo=${await sign({ staff_id: 's1', scope: 'backoffice', exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET)}`,
});
const patcher = async (corps: object) => administration.request('/communes/tourly/configuration', { method: 'PATCH', headers: await session(), body: JSON.stringify(corps) }, ENV);

beforeEach(() => {
  db = { communes: [{ id: 'tourly', nom: 'Tourly', slug: 'tourly' }], journal_activite: [] };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('référent·e de la commune', () => {
  it('enregistre le référent (vide = effacé) et le relit dans la fiche', async () => {
    const res = await patcher({ referent_nom: ' Delphine Martin ', referent_fonction: 'Secrétaire de mairie', referent_email: 'secretariat@tourly.fr', referent_telephone: '' });
    expect(res.status).toBe(200);
    expect(db.communes[0]).toMatchObject({ referent_nom: 'Delphine Martin', referent_fonction: 'Secrétaire de mairie', referent_email: 'secretariat@tourly.fr', referent_telephone: null });
    const fiche = await (await administration.request('/communes/tourly', { headers: await session() }, ENV)).json() as any;
    expect(fiche.commune).toMatchObject({ referent_nom: 'Delphine Martin', referent_email: 'secretariat@tourly.fr' });
  });

  it('refuse un email invalide avec un message lisible, sans rien écrire', async () => {
    const res = await patcher({ referent_nom: 'Delphine Martin', referent_email: 'pas-un-email' });
    expect(res.status).toBe(400);
    expect((await res.json() as any).erreur).toBe('Email du référent invalide.');
    expect(db.communes[0].referent_nom).toBeUndefined();
  });

  it('refuse sans session du backoffice', async () => {
    const res = await administration.request('/communes/tourly/configuration', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"referent_nom":"X"}' }, ENV);
    expect(res.status).toBe(401);
  });

  it('n’est lu par aucune route de l’application (backoffice et export seulement)', () => {
    const sources = import.meta.glob('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    const lecteurs = Object.entries(sources).filter(([, code]) => code.includes('referent_')).map(([f]) => f.replace('../src/', '')).sort();
    expect(lecteurs).toEqual(['backoffice/administration.ts', 'backoffice/export-commune.ts']);
  });
});
