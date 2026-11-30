// worker/test/parrainage.test.ts
// Parrainage (migration 126, worker/src/lib/parrainage.ts) : EXCEPTION ENCADRÉE à l'isolation entre
// communes (CLAUDE.md, règle n°2). Ces tests doivent rester verts : parrainage entre deux communes,
// jamais soi-même, jamais Explorateurs/démo, points seulement au 3e jour de connexion, une seule
// fois, plafond mensuel, et rien d'autre que des nombres renvoyés au parrain.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { enregistrerParrainage, validerParrainageSiPret, statsParrainage, obtenirCodeParrainage, PLAFOND_PARRAINAGES_30J } from '../src/lib/parrainage';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  if (filtre.startsWith('neq.')) return String(valeur) !== filtre.slice(4);
  if (filtre === 'is.null') return valeur === null || valeur === undefined;
  if (filtre === 'not.is.true') return valeur !== true;
  if (filtre.startsWith('gte.')) return String(valeur) >= filtre.slice(4);
  if (filtre.startsWith('ilike.')) return String(valeur).toLowerCase() === filtre.slice(6).toLowerCase();
  if (filtre.startsWith('in.(')) return filtre.slice(4, -1).split(',').includes(String(valeur));
  return true;
}
function filtrer(table: Ligne[], params: URLSearchParams): Ligne[] {
  let lignes = [...table];
  for (const [cle, valeur] of params.entries()) {
    if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
    lignes = lignes.filter((l) => correspond(l[cle], valeur));
  }
  return params.has('limit') ? lignes.slice(0, Number(params.get('limit'))) : lignes;
}
function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';
  const t = (db[table] ??= []);
  if (methode === 'GET') {
    const lignes = filtrer(t, url.searchParams);
    if (String(init?.headers?.Prefer || '').includes('count=exact')) {
      return Promise.resolve(new Response('[]', { status: 200, headers: { 'content-range': `0-0/${lignes.length}` } }));
    }
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  }
  if (methode === 'POST') {
    const corps = JSON.parse(String(init.body));
    const lignes = (Array.isArray(corps) ? corps : [corps]).map((l: Ligne) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), statut: 'en_attente', xp_attribue: false, ...l }));
    if (table === 'parrainages' && lignes.some((l) => t.some((x) => x.filleul_id === l.filleul_id))) {
      return Promise.resolve(new Response('doublon', { status: 409 }));
    }
    t.push(...lignes);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 201 }));
  }
  if (methode === 'PATCH') {
    const corps = JSON.parse(String(init.body));
    if (table === 'users' && corps.code_parrainage && t.some((u) => u.code_parrainage === corps.code_parrainage)) {
      return Promise.resolve(new Response('doublon', { status: 409 }));
    }
    const lignes = filtrer(t, url.searchParams);
    for (const l of lignes) Object.assign(l, corps);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  }
  return Promise.reject(new Error('méthode non gérée : ' + methode));
}

const A = 'commune-a';
const B = 'commune-b';
function semer() {
  db = {
    communes: [
      { id: A, slug: 'eaucourt', acces_libre: false, nom: 'Eaucourt' },
      { id: B, slug: 'abbeville', acces_libre: false, nom: 'Abbeville' },
      { id: 'explo', slug: 'explorateurs', acces_libre: false },
      { id: 'demo', slug: 'bonvivre', acces_libre: true },
    ],
    users: [
      { id: 'parrain', commune_id: A, email: 'lea@exemple.fr', code_parrainage: 'K7P2QX', xp: 0, niveau: 1, compte_supprime_le: null },
      { id: 'voisin', commune_id: A, email: 'paul@exemple.fr', xp: 0, niveau: 1, compte_supprime_le: null },
      { id: 'ami', commune_id: B, email: 'ami@exemple.fr', xp: 0, niveau: 1, compte_supprime_le: null },
    ],
    parrainages: [], connexions_journalieres: [], badges_obtenus: [],
  };
}
function connexions(user_id: string, commune_id: string, n: number) {
  for (let i = 0; i < n; i++) db.connexions_journalieres.push({ id: crypto.randomUUID(), user_id, commune_id, jour: `2026-12-0${i + 1}` });
}
const user = (id: string) => db.users.find((u) => u.id === id)!;

beforeEach(() => { semer(); vi.stubGlobal('fetch', fetchFake); });
afterEach(() => vi.unstubAllGlobals());

describe('enregistrerParrainage', () => {
  it('enregistre un parrainage ENTRE DEUX COMMUNES, en attente, et marque le compte du proche', async () => {
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' });
    expect(db.parrainages).toHaveLength(1);
    expect(db.parrainages[0]).toMatchObject({ commune_id: A, parrain_id: 'parrain', filleul_commune_id: B, meme_commune: false, statut: 'en_attente' });
    expect(user('ami').parrainage_en_attente).toBe(true);
    expect(user('parrain').xp).toBe(0); // aucun point à l'inscription
  });

  it('repère le premier habitant d\'une commune', async () => {
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' });
    expect(db.parrainages[0].premier_habitant).toBe(true);
  });

  it('ignore : soi-même (même email), code inconnu ou mal formé, Explorateurs, démonstration', async () => {
    db.users.push({ id: 'moi-ailleurs', commune_id: B, email: 'LEA@exemple.fr' });
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'moi-ailleurs', commune_id: B, email: 'LEA@exemple.fr' });
    await enregistrerParrainage(ENV, 'ZZZZZZ', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' });
    await enregistrerParrainage(ENV, 'abc', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' });
    db.users.push({ id: 'touriste', commune_id: 'explo', email: 't@exemple.fr' }, { id: 'visiteur', commune_id: 'demo', email: 'v@exemple.fr' });
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'touriste', commune_id: 'explo', email: 't@exemple.fr' });
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'visiteur', commune_id: 'demo', email: 'v@exemple.fr' });
    expect(db.parrainages).toHaveLength(0);
  });

  it('un seul parrain par compte, sans jamais bloquer l\'inscription', async () => {
    db.users.push({ id: 'autre-parrain', commune_id: A, email: 'x@exemple.fr', code_parrainage: 'ABCDEF' });
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' });
    await expect(enregistrerParrainage(ENV, 'ABCDEF', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' })).resolves.toBeUndefined();
    expect(db.parrainages).toHaveLength(1);
  });
});

describe('validerParrainageSiPret', () => {
  beforeEach(async () => {
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' });
  });

  it('rien avant le 3e jour de connexion', async () => {
    connexions('ami', B, 2);
    await validerParrainageSiPret(ENV, B, 'ami');
    expect(db.parrainages[0].statut).toBe('en_attente');
    expect(user('parrain').xp).toBe(0);
  });

  it('au 3e jour : validé, +30 XP au parrain (autre commune), +10 au proche, compteurs et badges', async () => {
    connexions('ami', B, 3);
    await validerParrainageSiPret(ENV, B, 'ami');
    expect(db.parrainages[0]).toMatchObject({ statut: 'valide', xp_attribue: true });
    expect(user('parrain').xp).toBe(30);
    expect(user('ami').xp).toBe(10);
    expect(user('ami').parrainage_en_attente).toBe(false);
    expect(user('parrain')).toMatchObject({ parrainages_valides: 1, parrainages_communes: 1, parrainages_pionniers: 1 });
    const badges = db.badges_obtenus.filter((b) => b.user_id === 'parrain').map((b) => b.cle_badge);
    expect(badges).toEqual(expect.arrayContaining(['ambassadeur', 'pionnier']));
    expect(db.badges_obtenus.every((b) => b.user_id !== 'parrain' || b.commune_id === A)).toBe(true);
  });

  it('une seule fois : une 2e validation ne rapporte rien', async () => {
    connexions('ami', B, 3);
    await validerParrainageSiPret(ENV, B, 'ami');
    await validerParrainageSiPret(ENV, B, 'ami');
    expect(user('parrain').xp).toBe(30);
  });

  it('plafond : au-delà de 10 parrainages payés en 30 jours, validé mais sans points', async () => {
    for (let i = 0; i < PLAFOND_PARRAINAGES_30J; i++) {
      db.parrainages.push({ id: `p${i}`, commune_id: A, parrain_id: 'parrain', filleul_id: `f${i}`, filleul_commune_id: A, statut: 'valide', xp_attribue: true, valide_le: new Date().toISOString() });
    }
    connexions('ami', B, 3);
    await validerParrainageSiPret(ENV, B, 'ami');
    const p = db.parrainages.find((x) => x.filleul_id === 'ami')!;
    expect(p).toMatchObject({ statut: 'valide', xp_attribue: false });
    expect(user('parrain').xp).toBe(0);
    expect(user('ami').xp).toBe(0);
    expect(user('parrain').parrainages_valides).toBe(11); // le badge compte quand même
  });

  it('parrain supprimé entre-temps : parrainage annulé, aucun point', async () => {
    user('parrain').compte_supprime_le = '2026-12-01';
    connexions('ami', B, 3);
    await validerParrainageSiPret(ENV, B, 'ami');
    expect(db.parrainages[0].statut).toBe('annule');
    expect(user('ami').xp).toBe(0);
  });
});

describe('ce que voit le parrain', () => {
  it('des nombres seulement, jamais d\'identité ni de commune', async () => {
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'ami', commune_id: B, email: 'ami@exemple.fr' });
    await enregistrerParrainage(ENV, 'K7P2QX', { id: 'voisin', commune_id: A, email: 'paul@exemple.fr' });
    connexions('ami', B, 3);
    await validerParrainageSiPret(ENV, B, 'ami');
    const stats = await statsParrainage(ENV, A, 'parrain');
    expect(stats).toEqual({ valides: 1, dans_mon_village: 0, ailleurs: 1, en_attente: 1 });
  });

  it('code personnel créé une fois, au bon format, puis réutilisé', async () => {
    const code = await obtenirCodeParrainage(ENV, A, 'voisin');
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(await obtenirCodeParrainage(ENV, A, 'voisin')).toBe(code);
    expect(await obtenirCodeParrainage(ENV, B, 'voisin')).toBeNull(); // jamais le compte d'une autre commune
  });
});
