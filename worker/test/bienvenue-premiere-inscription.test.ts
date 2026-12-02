// worker/test/bienvenue-premiere-inscription.test.ts
// Email de bienvenue à la 1re inscription d'un habitant : COUPÉ le 2026-12-02 (décision de Léandre).
// L'inscription reste notée (pastille 🔥 de la Prospection, note dans l'historique du prospect),
// sans aucun envoi et sans nom ni email de l'habitant dans la note.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { declencherBienvenuePremiereInscription } from '../src/backoffice/onboarding';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let hotesAppeles: string[];
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', RESEND_API_KEY: 're_test', FRONTEND_URL: 'https://exemple.test' };
const HABITANT = { id: 'u1', email: 'habitant@exemple.fr', nom: 'Martin', prenom: 'Lou' };

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  hotesAppeles.push(url.host);
  if (url.host !== 'fake.supabase.test') return Promise.resolve(new Response('{}', { status: 200 }));
  const table = url.pathname.replace('/rest/v1/', '');
  const t = (db[table] ??= []);
  const m = init?.method || 'GET';
  const filtres = [...url.searchParams.entries()].filter(([k]) => !['select', 'limit', 'order'].includes(k));
  const garde = (x: Ligne) => filtres.every(([k, v]) => (v.startsWith('neq.') ? String(x[k]) !== v.slice(4) : String(x[k]) === v.replace(/^eq\./, '')));
  if (m === 'GET') return Promise.resolve(new Response(JSON.stringify(t.filter(garde)), { status: 200 }));
  if (m === 'POST') { const l = JSON.parse(String(init.body)); t.push(l); return Promise.resolve(new Response(JSON.stringify([l]), { status: 201 })); }
  if (m === 'PATCH') { const l = t.filter(garde); l.forEach((x) => Object.assign(x, JSON.parse(String(init.body)))); return Promise.resolve(new Response(JSON.stringify(l), { status: 200 })); }
  return Promise.reject(new Error(m));
}

beforeEach(() => {
  hotesAppeles = [];
  db = {
    communes: [{ id: 'c1', nom: 'Alpha', slug: 'alpha', premiere_inscription_citoyen_le: null }],
    users: [{ id: 'u1', commune_id: 'c1', role: 'citoyen' }],
    prospects: [{ id: 'p1', commune_id: 'c1' }],
    prospect_interactions: [],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('1re inscription d’un habitant dans une commune prospectée', () => {
  it('note l’inscription sans envoyer d’email ni garder l’identité de l’habitant', async () => {
    await declencherBienvenuePremiereInscription(ENV, 'c1', HABITANT);
    expect(db.communes[0].premiere_inscription_citoyen_le).toBeTruthy(); // pastille 🔥 de la Prospection
    expect(hotesAppeles.every((h) => h === 'fake.supabase.test')).toBe(true); // aucun appel à Resend
    expect(db.prospect_interactions).toHaveLength(1);
    const note = db.prospect_interactions[0];
    expect(note).toMatchObject({ prospect_id: 'p1', type: 'note' });
    expect(note.contenu).not.toContain(HABITANT.email);
    expect(note.contenu).not.toContain(HABITANT.nom);
  });

  it('une seule fois par commune', async () => {
    await declencherBienvenuePremiereInscription(ENV, 'c1', HABITANT);
    await declencherBienvenuePremiereInscription(ENV, 'c1', HABITANT);
    expect(db.prospect_interactions).toHaveLength(1);
  });
});
