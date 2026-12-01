// worker/test/rituels-quotidiens.test.ts
// Migration 128 : rappel des poubelles la veille à 19 h (heure de Paris) et avis « perdu / trouvé »
// dans les Alertes (pas d'XP, clôture par l'auteur seulement, jamais sur un signalement mairie).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import { collectesDuLendemain, envoyerRappelsDechets } from '../src/lib/rappel-dechets';
import alertes from '../src/routes/alertes';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let requetes: string[];
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', JWT_SECRET, R2_PUBLIC_BASE: 'https://cdn.test' };

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  if (filtre.startsWith('neq.')) return String(valeur) !== filtre.slice(4);
  if (filtre === 'is.null') return valeur === null || valeur === undefined;
  if (filtre.startsWith('gte.')) return String(valeur) >= filtre.slice(4);
  if (filtre.startsWith('in.(')) return filtre.slice(4, -1).split(',').includes(String(valeur));
  return true;
}
function filtrer(t: Ligne[], p: URLSearchParams) {
  let l = [...t];
  for (const [k, v] of p.entries()) if (!['select', 'order', 'limit', 'offset'].includes(k)) l = l.filter((x) => correspond(x[k], v));
  return l;
}
function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  requetes.push(`${init?.method || 'GET'} ${url.pathname}`);
  const table = url.pathname.replace('/rest/v1/', '');
  const t = (db[table] ??= []);
  const m = init?.method || 'GET';
  if (m === 'GET') {
    const offset = Number(url.searchParams.get('offset') || 0);
    return Promise.resolve(new Response(JSON.stringify(filtrer(t, url.searchParams).slice(offset)), { status: 200 }));
  }
  if (m === 'POST') {
    const corps = JSON.parse(String(init.body));
    const lignes = (Array.isArray(corps) ? corps : [corps]).map((l: Ligne) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...l }));
    t.push(...lignes);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 201 }));
  }
  if (m === 'PATCH') {
    const corps = JSON.parse(String(init.body));
    const lignes = filtrer(t, url.searchParams);
    lignes.forEach((l) => Object.assign(l, corps));
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  }
  return Promise.reject(new Error(m));
}
const ctx = () => { const taches: Promise<any>[] = []; return { taches, waitUntil: (p: Promise<any>) => taches.push(p), passThroughOnException() {} }; };
async function requete(chemin: string, init: any, user_id = 'u1', role = 'citoyen') {
  const token = await sign({ user_id, commune_id: 'c1', role, exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET);
  const c = ctx();
  const res = await alertes.request(chemin, { ...init, headers: { ...(init.headers || {}), Cookie: `agora_access=${token}`, 'Content-Type': 'application/json' } }, ENV, c as any);
  await Promise.all(c.taches);
  return res;
}

beforeEach(() => {
  requetes = [];
  db = { users: [{ id: 'u1', commune_id: 'c1', xp: 0, niveau: 1 }, { id: 'u2', commune_id: 'c1', xp: 0, niveau: 1, notif_perdus: true }], alertes: [], badges_obtenus: [], push_subscriptions: [] };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('rappel des poubelles', () => {
  it('trouve les collectes du lendemain (jour, semaines paires/impaires, exceptions)', () => {
    // 2026-12-02 est un mercredi (3), semaine ISO 49 (impaire).
    const configs = [
      { commune_id: 'a', type: 'tri_selectif', jour_semaine: 3, frequence: 'chaque_semaine' },
      { commune_id: 'a', type: 'verre', jour_semaine: 3, frequence: 'semaines_impaires' },
      { commune_id: 'b', type: 'verre', jour_semaine: 3, frequence: 'semaines_paires' },
      { commune_id: 'c', type: 'ordures_menageres', jour_semaine: 4, frequence: 'chaque_semaine' },
    ];
    const parCommune = collectesDuLendemain(configs, [{ commune_id: 'd', date: '2026-12-02', libelle: 'Encombrants' }], '2026-12-02');
    expect(parCommune.get('a')).toEqual(['tri sélectif', 'verre']);
    expect(parCommune.has('b')).toBe(false);
    expect(parCommune.has('c')).toBe(false);
    expect(parCommune.get('d')).toEqual(['Encombrants']);
  });

  it('ne fait rien hors de 19 h, heure de Paris', async () => {
    await envoyerRappelsDechets(ENV, new Date('2026-12-01T12:00:00Z')); // 13 h à Paris
    expect(requetes).toHaveLength(0);
  });

  it('à 19 h (18 h UTC en hiver), lit les collectes', async () => {
    await envoyerRappelsDechets(ENV, new Date('2026-12-01T18:05:00Z'));
    expect(requetes.some((r) => r.includes('dechets_config'))).toBe(true);
  });
});

describe('avis « perdu / trouvé »', () => {
  it('se publie sans XP (anti-farming) et reste visible avec sa nature', async () => {
    const res = await requete('/', { method: 'POST', body: JSON.stringify({ titre: 'Chat roux', description: 'Perdu rue des Lilas', nature: 'perdu', urgent: true }) });
    expect(res.status).toBe(201);
    expect(db.alertes[0]).toMatchObject({ nature: 'perdu', urgent: false });
    expect(db.users.find((u) => u.id === 'u1')!.xp).toBe(0);
  });

  it('un signalement classique rapporte toujours ses XP', async () => {
    await requete('/', { method: 'POST', body: JSON.stringify({ titre: 'Lampadaire', description: 'En panne' }) });
    expect(db.alertes[0].nature).toBe('signalement');
    expect(db.users.find((u) => u.id === 'u1')!.xp).toBeGreaterThan(0);
  });

  it('seul l\'auteur clôt son avis, jamais un signalement à la mairie', async () => {
    db.alertes.push({ id: 'p1', commune_id: 'c1', user_id: 'u1', nature: 'perdu', statut: 'ouverte' },
      { id: 's1', commune_id: 'c1', user_id: 'u1', nature: 'signalement', statut: 'ouverte' });
    expect((await requete('/p1/retrouve', { method: 'PATCH' }, 'u2')).status).toBe(404);
    expect((await requete('/s1/retrouve', { method: 'PATCH' }, 'u1')).status).toBe(404);
    expect((await requete('/p1/retrouve', { method: 'PATCH' }, 'u1')).status).toBe(200);
    expect(db.alertes.find((a) => a.id === 'p1')!.statut).toBe('resolue');
    expect(db.alertes.find((a) => a.id === 's1')!.statut).toBe('ouverte');
  });
});
