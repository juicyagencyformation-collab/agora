// worker/test/agenda-tourisme.test.ts
// Migration 133 : événements des offices de tourisme (DATAtourisme) dans « Autour de moi ».
// Conversion robuste, clé jamais exposée, position de la commune côté serveur, cache 6 h.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { versEvenement, texte, premiereImage, evenementsTourisme } from '../src/lib/agenda-tourisme';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let appelsDatatourisme: { url: string; cle: string | null }[];
const POI = {
  uuid: 'abc-123',
  label: { fr: 'Marché de Noël' },
  takesPlaceAt: [{ startDate: '2026-12-12', endDate: '2026-12-13', startTime: '10:00:00' }],
  isLocatedAt: [{ geo: { latitude: '50.10', longitude: '1.84' }, address: [{ streetAddress: 'Place de l’Amiral Courbet', hasAddressCity: { label: 'Abbeville' } }] }],
  hasDescription: [{ shortDescription: { fr: 'Chalets, vin chaud et artisans.' } }],
  hasMainRepresentation: [{ hasRelatedResource: [{ locator: ['https://cdn.exemple.fr/marche.jpg'] }] }],
};

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  if (url.host === 'api.datatourisme.fr') {
    appelsDatatourisme.push({ url: url.toString(), cle: init?.headers?.['X-API-Key'] ?? null });
    return Promise.resolve(new Response(JSON.stringify({ objects: [POI], meta: { total: 1 } }), { status: 200 }));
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

const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', DATATOURISME_API_KEY: 'cle-secrete' };
beforeEach(() => {
  appelsDatatourisme = [];
  db = { communes: [{ id: 'c1', slug: 'eaucourt', lat: 50.06, lng: 1.88 }], evenements_tourisme_cache: [] };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('conversion d\'un événement DATAtourisme', () => {
  it('titre, dates, heure, lieu, image, distance', () => {
    const e = versEvenement(POI, { lat: 50.06, lng: 1.88 }, '2026-12-01')!;
    expect(e).toMatchObject({
      id: 'dt-abc-123', source: 'datatourisme', titre: 'Marché de Noël', date_debut: '2026-12-12T10:00:00',
      date_fin: '2026-12-13T23:59:00', toute_la_journee: false, en_cours: false, commune_nom: 'Abbeville',
      photo_url: 'https://cdn.exemple.fr/marche.jpg', description: 'Chalets, vin chaud et artisans.',
    });
    expect(e.lieu).toContain('Abbeville');
    expect(e.commune_distance_km).toBeGreaterThan(3);
  });

  it('ignore un événement terminé ou sans titre', () => {
    expect(versEvenement({ ...POI, takesPlaceAt: [{ startDate: '2026-01-01', endDate: '2026-01-02' }] }, { lat: 50, lng: 1 }, '2026-12-01')).toBeNull();
    expect(versEvenement({ ...POI, label: '' }, { lat: 50, lng: 1 }, '2026-12-01')).toBeNull();
  });

  it('événement déjà commencé : marqué « en cours »', () => {
    const e = versEvenement({ ...POI, takesPlaceAt: [{ startDate: '2026-11-20', endDate: '2027-01-05' }] }, { lat: 50, lng: 1 }, '2026-12-01')!;
    expect(e.en_cours).toBe(true);
    expect(e.toute_la_journee).toBe(true);
  });

  it('titre débarrassé des étiquettes entre accolades', () => {
    const e = versEvenement({ ...POI, label: '{Noël} {Famille} Casse noisette' }, { lat: 50, lng: 1 }, '2026-12-01')!;
    expect(e.titre).toBe('Casse noisette');
  });

  it('image sans extension acceptée sous « locator »', () => {
    expect(premiereImage({ hasRelatedResource: [{ locator: ['https://medias.office.fr/image/12345'] }] })).toBe('https://medias.office.fr/image/12345');
    expect(premiereImage({ url: 'https://office.fr/page' })).toBeNull();
  });

  it('textes multilingues ; image en http passée en https', () => {
    expect(texte([{ fr: 'Bonjour' }])).toBe('Bonjour');
    expect(premiereImage({ a: 'http://non-securise.fr/x.jpg' })).toBe('https://non-securise.fr/x.jpg');
  });
});

describe('appel et cache', () => {
  it('clé envoyée en en-tête (jamais dans l\'URL), position de la commune, cache réutilisé', async () => {
    const r1 = await evenementsTourisme(ENV, 'eaucourt', 20);
    expect(r1).toHaveLength(1);
    expect(appelsDatatourisme).toHaveLength(1);
    expect(appelsDatatourisme[0].cle).toBe('cle-secrete');
    expect(appelsDatatourisme[0].url).not.toContain('cle-secrete');
    expect(appelsDatatourisme[0].url).toContain(encodeURIComponent('50.06,1.88,20km'));
    await evenementsTourisme(ENV, 'eaucourt', 20);
    expect(appelsDatatourisme).toHaveLength(1); // servi par le cache
  });

  it('cache d\'un ancien format : rafraîchi tout de suite', async () => {
    db.evenements_tourisme_cache.push({ commune_id: 'c1', rayon_km: 20, evenements: [{ id: 'dt-old', titre: '{Noël} Vieux' }], maj_le: new Date().toISOString() });
    const r = await evenementsTourisme(ENV, 'eaucourt', 20);
    expect(appelsDatatourisme).toHaveLength(1);
    expect(r[0].titre).toBe('Marché de Noël');
  });

  it('rayon hors liste ramené à 20 km ; sans clé ou commune inconnue : rien', async () => {
    await evenementsTourisme(ENV, 'eaucourt', 999);
    expect(appelsDatatourisme[0].url).toContain(encodeURIComponent(',20km'));
    expect(await evenementsTourisme({ ...ENV, DATATOURISME_API_KEY: undefined }, 'eaucourt', 20)).toEqual([]);
    expect(await evenementsTourisme(ENV, 'inconnue', 20)).toEqual([]);
  });
});
