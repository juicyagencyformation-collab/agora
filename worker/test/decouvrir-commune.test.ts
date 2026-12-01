// worker/test/decouvrir-commune.test.ts
// Migration 131 : « Découvrir ma commune ». Découpage de l'article Wikipédia, cache de 30 jours,
// et aucune erreur pour l'habitant si une source extérieure est en panne.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { extraireSections, couperTexte, decouvrirCommune } from '../src/lib/decouvrir-commune';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let appelsExterieurs: string[];
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  if (url.host !== 'fake.supabase.test') {
    appelsExterieurs.push(url.host);
    return Promise.resolve(new Response('panne', { status: 503 })); // sources extérieures en panne
  }
  const table = url.pathname.replace('/rest/v1/', '');
  const t = (db[table] ??= []);
  const m = init?.method || 'GET';
  const filtrer = () => t.filter((x) => [...url.searchParams.entries()].every(([k, v]) => ['select', 'limit'].includes(k) || String(x[k]) === v.replace(/^eq\./, '')));
  if (m === 'GET') return Promise.resolve(new Response(JSON.stringify(filtrer()), { status: 200 }));
  if (m === 'POST') { const l = { id: 'x', ...JSON.parse(String(init.body)) }; t.push(l); return Promise.resolve(new Response(JSON.stringify([l]), { status: 201 })); }
  if (m === 'PATCH') { const l = filtrer(); l.forEach((x) => Object.assign(x, JSON.parse(String(init.body)))); return Promise.resolve(new Response(JSON.stringify(l), { status: 200 })); }
  return Promise.reject(new Error(m));
}

beforeEach(() => {
  appelsExterieurs = [];
  db = { decouvertes_communes: [], prospects: [{ commune_id: 'c1', code_insee: '80258' }] };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('article Wikipédia', () => {
  it('sépare l\'introduction et la section Histoire (avec ses sous-sections)', () => {
    const texte = 'Village de la Somme.\n\n== Géographie ==\nPlaine.\n\n== Histoire ==\nVilla gallo-romaine retrouvée près de l’église.\n\n=== Moyen Âge ===\nUn château fort.\n\n== Politique ==\nMaire.';
    const { intro, histoire } = extraireSections(texte);
    expect(intro).toBe('Village de la Somme.');
    expect(histoire).toContain('Villa gallo-romaine retrouvée');
    expect(histoire).toContain('§Moyen Âge\nUn château fort.');
    expect(histoire).not.toContain('Maire');
  });

  it('écarte les intertitres sans texte, y compris en fin de texte', () => {
    const { histoire } = extraireSections('Intro.\n\n== Histoire ==\nDébut de l’histoire du village, assez long pour compter.\n\n=== Moyen Âge ===\n\n==== Haut Moyen Âge ====\nUne abbaye.\n\n=== Époque moderne ===\n');
    expect(histoire).not.toContain('§Moyen Âge\n');
    expect(histoire).toContain('§Haut Moyen Âge\nUne abbaye.');
    expect(histoire).not.toContain('Époque moderne');
  });

  it('pas de section Histoire : null', () => {
    expect(extraireSections('Intro.\n\n== Géographie ==\nPlaine.').histoire).toBeNull();
  });

  it('coupe à la fin d\'une phrase', () => {
    const r = couperTexte('Première phrase assez longue. Deuxième phrase encore plus longue que la première.', 50);
    expect(r).toEqual({ texte: 'Première phrase assez longue.', coupe: true });
  });
});

describe('cache et pannes', () => {
  it('sources en panne : pas d\'erreur, contenu vide', async () => {
    const r = await decouvrirCommune(ENV, 'c1');
    expect(r).toEqual({ wikipedia: null, monuments: [] });
  });

  it('cache récent : aucune requête extérieure', async () => {
    db.decouvertes_communes.push({ commune_id: 'c1', wikipedia: { titre: 'Driencourt' }, monuments: [{ reference: 'PA1' }], maj_le: new Date().toISOString() });
    const r = await decouvrirCommune(ENV, 'c1');
    expect(r.wikipedia.titre).toBe('Driencourt');
    expect(appelsExterieurs).toHaveLength(0);
  });

  it('cache ancien et sources en panne : on garde l\'ancien contenu', async () => {
    db.decouvertes_communes.push({ commune_id: 'c1', wikipedia: { titre: 'Driencourt' }, monuments: [{ reference: 'PA1' }], maj_le: '2026-01-01T00:00:00Z' });
    const r = await decouvrirCommune(ENV, 'c1');
    expect(appelsExterieurs.length).toBeGreaterThan(0);
    expect(r.wikipedia.titre).toBe('Driencourt');
    expect(r.monuments).toHaveLength(1);
  });
});
