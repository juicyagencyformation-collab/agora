// worker/test/lois.test.ts
// Couvre l'isolation inter-commune de worker/src/routes/lois.ts, en particulier
// POST /commentaires/:id/signaler (faille IDOR corrigée le 2026-10-09 : le signalement
// masquait n'importe quel commentaire par son UUID, sans vérifier qu'il appartenait à la
// commune de l'appelant). Même esprit de faux fetch() que test/decouverte.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import lois from '../src/routes/lois';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;

const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = {
  SUPABASE_URL: 'https://fake.supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'fake-key',
  JWT_SECRET,
};

function reinitialiser() {
  db = { lois_commentaires: [], lois_signalements: [] };
}

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  return true;
}

function appliquerRequete(table: Ligne[], params: URLSearchParams): Ligne[] {
  let lignes = [...table];
  for (const [cle, valeur] of params.entries()) {
    if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
    lignes = lignes.filter((l) => correspond(l[cle], valeur));
  }
  const offset = Number(params.get('offset') || 0);
  const limit = params.has('limit') ? Number(params.get('limit')) : lignes.length;
  return lignes.slice(offset, offset + limit);
}

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';

  if (methode === 'GET') {
    const lignes = appliquerRequete(db[table] || [], url.searchParams);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  }
  if (methode === 'POST') {
    const corps = JSON.parse(String(init.body));
    const inserees = (Array.isArray(corps) ? corps : [corps]).map((l: Ligne) => ({ id: crypto.randomUUID(), ...l }));
    (db[table] ??= []).push(...inserees);
    return Promise.resolve(new Response(JSON.stringify(inserees), { status: 201 }));
  }
  if (methode === 'PATCH') {
    const corps = JSON.parse(String(init.body));
    const lignes = appliquerRequete(db[table] || [], url.searchParams);
    for (const l of lignes) Object.assign(l, corps);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  }
  return Promise.reject(new Error('méthode non gérée dans le mock : ' + methode));
}

async function cookiePour(commune_id: string, user_id = 'u1') {
  const token = await sign({ user_id, commune_id, role: 'citoyen', exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET);
  return { headers: { Cookie: `agora_access=${token}` } };
}

beforeEach(() => {
  reinitialiser();
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET / : liste par pages', () => {
  function semerLois(n: number) {
    db.lois = Array.from({ length: n }, (_, i) => ({
      id: `loi-${i}`, titre: `Texte ${i}`, description: 'd', source: i % 2 ? 'senat' : 'assemblee_nationale',
      statut: 'depose', url_source: 'https://exemple.fr', created_at: new Date(2026, 0, 1 + i).toISOString(),
    }));
    db.lois_votes = [];
  }

  it('renvoie 30 textes et signale qu\'il y en a d\'autres, puis la page suivante', async () => {
    semerLois(45);
    const p0 = await (await lois.request('/', await cookiePour('c1'), ENV)).json() as any;
    expect(p0.lois).toHaveLength(30);
    expect(p0.suite).toBe(true);
    const p1 = await (await lois.request('/?page=1', await cookiePour('c1'), ENV)).json() as any;
    expect(p1.lois).toHaveLength(15);
    expect(p1.suite).toBe(false);
  });

  it('filtre par source et refuse une source inconnue', async () => {
    semerLois(10);
    const r = await (await lois.request('/?source=senat', await cookiePour('c1'), ENV)).json() as any;
    expect(r.lois.every((l: any) => l.source === 'senat')).toBe(true);
    expect(r.lois).toHaveLength(5);
    const refus = await lois.request('/?source=nimporte', await cookiePour('c1'), ENV);
    expect(refus.status).toBe(400);
  });
});

describe('POST /commentaires/:id/signaler', () => {
  it('refuse (404) de signaler le commentaire d\'une autre commune, et ne le masque pas', async () => {
    db.lois_commentaires.push({ id: 'com-1', loi_id: 'loi-1', commune_id: 'commune-A', user_id: 'auteur', contenu: 'x', masque: false });

    const res = await lois.request('/commentaires/com-1/signaler', {
      method: 'POST', ...(await cookiePour('commune-B')),
    }, ENV);

    expect(res.status).toBe(404);
    expect(db.lois_commentaires[0].masque).toBe(false);
    expect(db.lois_signalements).toHaveLength(0);
  });

  it('masque bien le commentaire quand il appartient à la commune de l\'appelant', async () => {
    db.lois_commentaires.push({ id: 'com-1', loi_id: 'loi-1', commune_id: 'commune-A', user_id: 'auteur', contenu: 'x', masque: false });

    const res = await lois.request('/commentaires/com-1/signaler', {
      method: 'POST', ...(await cookiePour('commune-A')),
    }, ENV);

    expect(res.status).toBe(200);
    expect(db.lois_commentaires[0].masque).toBe(true);
    expect(db.lois_signalements).toHaveLength(1);
  });
});

describe('Synchro des lois : codes de caractères décodés', () => {
  it('« n&#xB0; » et « l&#x2019; » deviennent « n° » et « l’ », sans double décodage', async () => {
    const { decoderEntites } = await import('../src/lib/sync-lois');
    expect(decoderEntites('LOI n&#xB0; 2026-1097 visant &#xE0; lutter contre la vie ch&#xE8;re, l&#x2019;outre-mer'))
      .toBe('LOI n° 2026-1097 visant à lutter contre la vie chère, l’outre-mer');
    expect(decoderEntites('Rapport n&#176; 3496 &amp; annexes')).toBe('Rapport n° 3496 & annexes');
    expect(decoderEntites('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;');
  });
});
