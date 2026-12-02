// worker/test/communes-suivies.test.ts
// « Communes clientes » du backoffice (état des lieux du 2026-12-02) : seulement les communes avec de
// vrais utilisateurs ou un forfait payant/Fondateur — jamais les ~35 000 espaces ouverts et vides —
// et des chiffres d'aperçu qui excluent la démo et les communes de test.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { chargerCommunesSuivies, apercuCommunes } from '../src/backoffice/administration';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key' };

// Filtres PostgREST utilisés par chargerCommunesSuivies : eq., neq., is.null, not.is.true, in.(), not.in.().
function correspond(ligne: Ligne, cle: string, v: string): boolean {
  const val = ligne[cle];
  if (v.startsWith('eq.')) return String(val) === v.slice(3);
  if (v.startsWith('neq.')) return String(val) !== v.slice(4);
  if (v === 'is.null') return val === null || val === undefined;
  if (v === 'not.is.true') return val !== true;
  const liste = (s: string) => s.slice(s.indexOf('(') + 1, -1).split(',');
  if (v.startsWith('not.in.')) return val !== null && val !== undefined && !liste(v).includes(String(val));
  if (v.startsWith('in.')) return liste(v).includes(String(val));
  return true;
}
function fetchFake(input: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const lignes = (db[table] || []).filter((l) => [...url.searchParams.entries()]
    .every(([k, v]) => ['select', 'order', 'limit', 'offset'].includes(k) || correspond(l, k, v)));
  return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
}

beforeEach(() => {
  db = {
    communes: [
      { id: 'c-hab', slug: 'avec-habitants', nom: 'Avec habitants', forfait: 'Gratuit' },
      { id: 'c-pay', slug: 'payante', nom: 'Payante sans habitant', forfait: 'Version complète' },
      { id: 'c-fon', slug: 'fondatrice', nom: 'Fondatrice', forfait: 'Fondateur' },
      { id: 'c-vide', slug: 'vide', nom: 'Espace vide', forfait: 'Gratuit' },
      { id: 'c-null', slug: 'sans-forfait', nom: 'Sans forfait', forfait: null },
      { id: 'c-nat', slug: 'plateforme-agora', nom: 'Nationale', forfait: 'Version complète', niveau_national: true },
      { id: 'c-demo', slug: 'bonvivre', nom: 'Bonvivre', forfait: 'Gratuit', acces_libre: true },
      { id: 'c-test', slug: 'eaucourt-sur-somme', nom: 'Essai', forfait: 'Gratuit' },
    ],
    users: [
      { commune_id: 'c-hab', role: 'citoyen' }, { commune_id: 'c-hab', role: 'admin' }, { commune_id: 'c-hab', role: 'elu' },
      { commune_id: 'c-hab', role: 'citoyen', compte_supprime_le: '2026-11-01' }, // anonymisé : ne compte pas
      { commune_id: 'c-vide', role: 'admin', compte_provisionne: true },          // compte générique : ne compte pas
      { commune_id: 'c-null', role: 'superadmin' },                                // superadmin : pas un citoyen
      { commune_id: 'c-demo', role: 'citoyen' }, { commune_id: 'c-demo', role: 'citoyen' },
      { commune_id: 'c-test', role: 'citoyen' },
    ],
    avis_application: [
      { commune_id: 'c-hab', note: 5 }, { commune_id: 'c-hab', note: 3 }, { commune_id: 'c-demo', note: 1 },
    ],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('communes suivies du backoffice', () => {
  it('garde les communes avec de vrais utilisateurs ou un forfait payant/Fondateur, rien d’autre', async () => {
    const liste = await chargerCommunesSuivies(ENV);
    expect(liste.map((c: any) => c.id).sort()).toEqual(['c-demo', 'c-fon', 'c-hab', 'c-pay', 'c-test']);
  });

  it('compte citoyens, admins et élus réels (pas les anonymisés ni les comptes provisionnés)', async () => {
    const hab = (await chargerCommunesSuivies(ENV)).find((c: any) => c.id === 'c-hab');
    expect(hab).toMatchObject({ nb_citoyens: 3, nb_admin: 1, nb_elu: 1, note_moyenne: 4, nb_avis: 2, technique: false });
  });

  it('marque la démo et les communes de test comme techniques, sans les cacher', async () => {
    const liste = await chargerCommunesSuivies(ENV);
    expect(liste.filter((c: any) => c.technique).map((c: any) => c.id).sort()).toEqual(['c-demo', 'c-test']);
    expect(liste[0]).not.toHaveProperty('acces_libre');
  });

  it('calcule l’aperçu hors démo et test', async () => {
    const apercu = apercuCommunes(await chargerCommunesSuivies(ENV));
    expect(apercu).toEqual({ nb_communes: 3, nb_citoyens: 3, note_moyenne: 4, nb_avis: 2 });
  });
});
