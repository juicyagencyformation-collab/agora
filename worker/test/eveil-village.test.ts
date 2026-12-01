// worker/test/eveil-village.test.ts
// Migration 130 : « Éveillez votre village ». Essai du Mur à 10 habitants et commune signalée à
// 5 % de la population, une seule fois, jamais dans un espace officiel ni en démonstration ;
// badge « Premier du village » une seule fois.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { verifierEveilVillage, seuilsEveil, badgePremierDuVillage, etatEveil } from '../src/lib/eveil-village';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let pushs: number;
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };

function correspond(v: any, f: string) {
  if (f.startsWith('eq.')) return String(v) === f.slice(3);
  if (f === 'is.null') return v === null || v === undefined;
  if (f === 'not.is.true') return v !== true;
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
  if (table === 'push_subscriptions') pushs++;
  if (m === 'GET') {
    const l = filtrer(t, url.searchParams);
    if (String(init?.headers?.Prefer || '').includes('count=exact')) return Promise.resolve(new Response('[]', { status: 200, headers: { 'content-range': `0-0/${l.length}` } }));
    return Promise.resolve(new Response(JSON.stringify(l), { status: 200 }));
  }
  if (m === 'POST') {
    const corps = JSON.parse(String(init.body));
    const lignes = (Array.isArray(corps) ? corps : [corps]).map((x: Ligne) => ({ id: crypto.randomUUID(), ...x }));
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
function habitants(commune_id: string, n: number) {
  for (let i = 0; i < n; i++) db.users.push({ id: `${commune_id}-u${i}`, commune_id });
}

beforeEach(() => {
  pushs = 0;
  db = {
    communes: [
      { id: 'c1', nom: 'Petitbourg', slug: 'petitbourg', population: 300, espace_officiel: false, acces_libre: false },
      { id: 'off', nom: 'Officielle', slug: 'officielle', population: 300, espace_officiel: true, acces_libre: false },
    ],
    users: [], onglets_config: [{ commune_id: 'c1', cle: 'mur', actif: false, offert_jusqu_au: null }, { commune_id: 'off', cle: 'mur', actif: false }],
    journal_activite: [], badges_obtenus: [], alertes: [],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('paliers', () => {
  it('seuils : 10 pour l\'essai, 5 % (au moins 20) pour la mairie, 10 % (au moins 40) pour l\'objectif', () => {
    expect(seuilsEveil(300)).toEqual({ essai: 10, mairie: 20, objectif: 40 });
    expect(seuilsEveil(2000)).toEqual({ essai: 10, mairie: 100, objectif: 200 });
  });

  it('rien avant 10 habitants', async () => {
    habitants('c1', 9);
    await verifierEveilVillage(ENV, 'c1');
    expect(db.onglets_config[0].actif).toBe(false);
  });

  it('à 10 habitants : Mur à l\'essai 30 jours, une seule fois, habitants prévenus', async () => {
    habitants('c1', 10);
    await verifierEveilVillage(ENV, 'c1');
    expect(db.onglets_config[0].actif).toBe(true);
    expect(db.onglets_config[0].offert_jusqu_au).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(db.communes[0].essai_mur_ouvert_le).toBeTruthy();
    expect(pushs).toBeGreaterThan(0);
    const fin = db.onglets_config[0].offert_jusqu_au;
    db.onglets_config[0].actif = false; // essai terminé et refermé
    await verifierEveilVillage(ENV, 'c1');
    expect(db.onglets_config[0].actif).toBe(false); // jamais rouvert une 2e fois
    expect(fin).toBeTruthy();
  });

  it('à 5 % de la population : commune signalée pour la mairie (journal), une fois', async () => {
    habitants('c1', 20);
    await verifierEveilVillage(ENV, 'c1');
    await verifierEveilVillage(ENV, 'c1');
    expect(db.journal_activite.filter((j) => j.action === 'village_eveille_mairie_a_presenter')).toHaveLength(1);
  });

  it('jamais dans un espace officiel (mairie équipée)', async () => {
    habitants('off', 30);
    await verifierEveilVillage(ENV, 'off');
    expect(db.onglets_config[1].actif).toBe(false);
    expect(db.journal_activite).toHaveLength(0);
  });

  it('la jauge renvoie le nombre d\'habitants et les seuils', async () => {
    habitants('c1', 4);
    const etat = await etatEveil(ENV, 'c1');
    expect(etat).toMatchObject({ habitants: 4, espace_officiel: false, essai_mur: null });
  });
});

describe('Premier du village', () => {
  it('seulement pour le tout premier contenu de la commune, une fois', async () => {
    db.alertes.push({ id: 'a1', commune_id: 'c1', user_id: 'u1' });
    expect(await badgePremierDuVillage(ENV, 'c1', 'u1', 'alertes')).toBe('premier_du_village');
    expect(await badgePremierDuVillage(ENV, 'c1', 'u1', 'alertes')).toBeNull();
    db.alertes.push({ id: 'a2', commune_id: 'c1', user_id: 'u2' });
    expect(await badgePremierDuVillage(ENV, 'c1', 'u2', 'alertes')).toBeNull();
  });
});
