// worker/test/alertes-notifications.test.ts
// Notifications des alertes (2026-11-29) : une alerte publiée par la mairie avec « Prévenir tous les
// habitants » part chez les habitants abonnés (préférence notif_vigilance), jamais chez l'auteur ;
// un habitant ne peut pas s'en servir (son signalement va seulement aux gestionnaires) ; et
// POST /push/test renvoie un bilan d'envoi pour le diagnostic depuis Mon profil.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import alertes from '../src/routes/alertes';
import push from '../src/routes/push';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let destinataires: string[][];
let attentes: Promise<any>[];
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key', JWT_SECRET };
const CTX = { waitUntil: (p: Promise<any>) => { attentes.push(p.catch(() => {})); }, passThroughOnException: () => {} };

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  if (filtre.startsWith('in.(')) return filtre.slice(4, -1).split(',').includes(String(valeur));
  return true;
}
const filtrer = (table: Ligne[], p: URLSearchParams) => table.filter((l) => [...p.entries()].every(([k, v]) =>
  ['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k) || correspond(l[k], v)));

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';
  const json = (x: any, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status }));
  if (table === 'push_subscriptions' && methode === 'GET') {
    destinataires.push((url.searchParams.get('user_id') ?? '').replace(/^in\.\(|\)$/g, '').split(',').filter(Boolean).sort());
  }
  if (methode === 'GET') return json(filtrer(db[table] || [], url.searchParams));
  if (methode === 'POST') {
    const corps = JSON.parse(String(init.body));
    const lignes = (Array.isArray(corps) ? corps : [corps]).map((l) => {
      const nouvelle = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...l };
      (db[table] ??= []).push(nouvelle);
      return nouvelle;
    });
    return json(lignes, 201);
  }
  if (methode === 'PATCH') {
    const visees = filtrer(db[table] || [], url.searchParams);
    visees.forEach((l) => Object.assign(l, JSON.parse(String(init.body))));
    return json(visees);
  }
  if (methode === 'DELETE') {
    const visees = new Set(filtrer(db[table] || [], url.searchParams));
    db[table] = (db[table] || []).filter((l) => !visees.has(l));
    return json([]);
  }
  return Promise.reject(new Error('méthode non gérée : ' + methode));
}

const cookie = async (role: string) => ({
  Cookie: `agora_access=${await sign({ user_id: 'u-' + role, commune_id: 'c1', role, exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET)}`,
});
async function creerAlerte(role: string, corps: object) {
  const res = await alertes.request('/', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(await cookie(role)) },
    body: JSON.stringify({ titre: 'Coupure d\'eau rue de l\'Église', description: 'Demain de 8 h à 12 h', ...corps }),
  }, ENV, CTX);
  await Promise.all(attentes);
  return res;
}

beforeEach(() => {
  destinataires = [];
  attentes = [];
  db = {
    alertes: [], alerte_images: [], push_subscriptions: [], xp_historique: [], badges_obtenus: [], badges: [],
    users: [
      { id: 'u-maire', commune_id: 'c1', role: 'maire', notif_vigilance: true, notif_signalements: true, xp: 0 },
      { id: 'u-admin', commune_id: 'c1', role: 'admin', notif_vigilance: false, notif_signalements: true, xp: 0 },
      { id: 'u-citoyen', commune_id: 'c1', role: 'citoyen', notif_vigilance: true, notif_signalements: false, xp: 0 },
      { id: 'u-h1', commune_id: 'c1', role: 'citoyen', notif_vigilance: true, xp: 0 },
      { id: 'u-h2', commune_id: 'c1', role: 'citoyen', notif_vigilance: false, xp: 0 },
      { id: 'u-autre', commune_id: 'c2', role: 'citoyen', notif_vigilance: true, xp: 0 },
    ],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('Alerte de la mairie : « Prévenir tous les habitants »', () => {
  it('part chez les habitants abonnés de la commune, jamais chez l\'auteur ni hors commune', async () => {
    expect((await creerAlerte('maire', { notifier_habitants: true })).status).toBe(201);
    expect(destinataires).toEqual([['u-citoyen', 'u-h1']]);
  });

  it('sans la case, seuls les gestionnaires abonnés aux signalements sont prévenus (comme avant)', async () => {
    await creerAlerte('maire', {});
    expect(destinataires).toEqual([['u-admin']]);
  });

  it('un habitant ne peut pas prévenir tout le village : son signalement va à la mairie seulement', async () => {
    await creerAlerte('citoyen', { notifier_habitants: true });
    expect(destinataires).toEqual([['u-admin', 'u-maire']]);
  });
});

describe('POST /push/test', () => {
  it('renvoie un bilan : aucun appareil abonné', async () => {
    const res = await push.request('/test', { method: 'POST', headers: await cookie('citoyen') }, ENV, CTX);
    expect(await res.json()).toEqual({ appareils: 0, reussis: 0, statuts: [] });
    expect(destinataires).toEqual([['u-citoyen']]);
  });

  it('compte l\'appareil abonné et signale l\'échec d\'envoi au lieu de le taire', async () => {
    db.push_subscriptions.push({ id: 's1', commune_id: 'c1', user_id: 'u-citoyen', endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: 'p', auth: 'a' });
    const erreurs = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await push.request('/test', { method: 'POST', headers: await cookie('citoyen') }, ENV, CTX);
    const bilan: any = await res.json();
    expect(bilan.appareils).toBe(1);
    expect(bilan.reussis).toBe(0);
    expect(erreurs).toHaveBeenCalled();
    erreurs.mockRestore();
  });
});
