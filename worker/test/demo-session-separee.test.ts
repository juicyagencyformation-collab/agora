// worker/test/demo-session-separee.test.ts
// Session de démo à côté de la vraie session (2026-11-30) : sur une commune de démonstration
// (acces_libre), les cookies de session sont limités à ses adresses (/api/<slug>) ; le
// renouvellement ne touche jamais la session d'une autre commune ; la déconnexion de la démo
// n'efface jamais les cookies du site entier. Une commune normale garde ses cookies sur « / ».
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Hono } from 'hono';
import auth, { hasherToken } from '../src/auth';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let accesLibre: boolean;

const app = new Hono();
app.use('/:slug/auth/*', async (c, next) => {
  c.set('commune_id_resolue' as never, (accesLibre ? 'c-demo' : 'c-normale') as never);
  c.set('slug_commune' as never, c.req.param('slug') as never);
  c.set('acces_libre' as never, accesLibre as never);
  await next();
});
app.route('/:slug/auth', auth);

const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key', JWT_SECRET: 'secret-de-test-suffisamment-long' };
const ctx: any = { waitUntil: () => {}, passThroughOnException: () => {} };

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  return true;
}
const filtrer = (t: Ligne[], p: URLSearchParams) => t.filter((l) => [...p.entries()].every(([k, v]) => ['select', 'order', 'limit'].includes(k) || correspond(l[k], v)));

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';
  const json = (x: any, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status }));
  if (methode === 'GET') return json(filtrer(db[table] || [], url.searchParams));
  if (methode === 'POST') {
    const l = { id: crypto.randomUUID(), revoked: false, ...JSON.parse(String(init.body)) };
    (db[table] ??= []).push(l);
    return json([l], 201);
  }
  if (methode === 'PATCH') {
    const visees = filtrer(db[table] || [], url.searchParams);
    visees.forEach((l) => Object.assign(l, JSON.parse(String(init.body))));
    return json(visees);
  }
  return json([]);
}

const cookies = (res: Response) => res.headers.getSetCookie();
const chemin = (cookie: string) => /Path=([^;]+)/i.exec(cookie)?.[1];

beforeEach(() => {
  db = {
    communes: [{ id: 'c-demo', acces_libre: true }, { id: 'c-normale', acces_libre: false }],
    users: [
      { id: 'u-visiteur', commune_id: 'c-demo', role: 'citoyen', compte_visiteur_demo: true },
      { id: 'u-elu', commune_id: 'c-normale', role: 'elu' },
    ],
    refresh_tokens: [],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

async function jetonRefresh(user_id: string, commune_id: string, valeur: string) {
  db.refresh_tokens.push({ id: crypto.randomUUID(), user_id, commune_id, token_hash: await hasherToken(valeur), revoked: false, expires_at: new Date(Date.now() + 86400000).toISOString() });
}

describe('Session de démo limitée aux adresses de la démo', () => {
  it('entrer-demo pose ses cookies sur /api/<slug>, jamais sur tout le site', async () => {
    accesLibre = true;
    const res = await app.request('/bonvivre/auth/entrer-demo', { method: 'POST' }, ENV, ctx);
    expect(res.status).toBe(200);
    const poses = cookies(res);
    expect(poses).toHaveLength(2);
    poses.forEach((c) => expect(chemin(c)).toBe('/api/bonvivre'));
  });

  it('sur la démo, la session d\'un élu d\'une autre commune n\'est ni renouvelée ni révoquée ni effacée', async () => {
    accesLibre = true;
    await jetonRefresh('u-elu', 'c-normale', 'jeton-elu');
    const res = await app.request('/bonvivre/auth/refresh', { method: 'POST', headers: { Cookie: 'agora_refresh=jeton-elu' } }, ENV, ctx);
    expect(res.status).toBe(401);
    expect(cookies(res)).toEqual([]);
    expect(db.refresh_tokens[0].revoked).toBe(false);
    expect(db.refresh_tokens).toHaveLength(1);
  });

  it('le renouvellement de la session de démo reste sur /api/<slug>', async () => {
    accesLibre = true;
    await jetonRefresh('u-visiteur', 'c-demo', 'jeton-demo');
    const res = await app.request('/bonvivre/auth/refresh', { method: 'POST', headers: { Cookie: 'agora_refresh=jeton-demo' } }, ENV, ctx);
    expect(res.status).toBe(200);
    cookies(res).forEach((c) => expect(chemin(c)).toBe('/api/bonvivre'));
  });

  it('se déconnecter de la démo n\'efface que les cookies de la démo', async () => {
    accesLibre = true;
    const res = await app.request('/bonvivre/auth/logout', { method: 'POST' }, ENV, ctx);
    cookies(res).forEach((c) => expect(chemin(c)).toBe('/api/bonvivre'));
  });

  it('une commune normale garde ses cookies sur tout le site', async () => {
    accesLibre = false;
    await jetonRefresh('u-elu', 'c-normale', 'jeton-elu');
    const res = await app.request('/eaucourt/auth/refresh', { method: 'POST', headers: { Cookie: 'agora_refresh=jeton-elu' } }, ENV, ctx);
    expect(res.status).toBe(200);
    cookies(res).forEach((c) => expect(chemin(c)).toBe('/'));
  });
});
