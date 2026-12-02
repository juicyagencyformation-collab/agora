// worker/test/activite-types.test.ts
// Fil « Activité » du backoffice complété (état des lieux du 2026-12-02, point 4c) : perdu/trouvé,
// énigmes, chasses, annuaire, parrainages (le parrain seulement) et rituels regroupés par commune et
// par jour ; ni les parrainages ni les rituels ne comptent comme des publications.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import administration, { regrouperRituels } from '../src/backoffice/administration';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let tablesLues: string[];
const env: any = { JWT_SECRET: 'secret-de-test', SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const ilYa = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

function correspond(ligne: Ligne, cle: string, v: string): boolean {
  const val = ligne[cle];
  if (v.startsWith('eq.')) return String(val) === v.slice(3);
  if (v.startsWith('neq.')) return String(val) !== v.slice(4);
  if (v.startsWith('gte.')) return val != null && String(val) >= v.slice(4);
  if (v === 'is.null') return val == null;
  if (v === 'not.is.true') return val !== true;
  const liste = (s: string) => s.slice(s.indexOf('(') + 1, -1).split(',');
  if (v.startsWith('not.in.')) return val != null && !liste(v).includes(String(val));
  if (v.startsWith('in.')) return liste(v).includes(String(val));
  return true;
}
function fetchFake(input: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  tablesLues.push(table);
  const select = (url.searchParams.get('select') || '').split(',');
  const lignes = (db[table] || [])
    .filter((l) => [...url.searchParams.entries()].every(([k, v]) => ['select', 'order', 'limit', 'offset'].includes(k) || correspond(l, k, v)))
    .map((l) => Object.fromEntries(select.filter((c) => c in l).map((c) => [c, l[c]])));
  return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
}

async function lireActivite(query = '') {
  const jeton = await sign({ staff_id: 's1', scope: 'backoffice', exp: Math.floor(Date.now() / 1000) + 600 }, env.JWT_SECRET);
  const res = await administration.request('/activite?depuis=7' + query, { headers: { Cookie: `agora_bo=${jeton}` } }, env);
  expect(res.status).toBe(200);
  return res.json() as Promise<any>;
}

beforeEach(() => {
  tablesLues = [];
  db = {
    communes: [{ id: 'c1', slug: 'alpha', nom: 'Alpha', forfait: 'Gratuit' }],
    users: [
      { id: 'u1', commune_id: 'c1', role: 'citoyen', prenom: 'Marie', nom: 'Dupont', created_at: ilYa(500) },
      { id: 'u2', commune_id: 'c1', role: 'citoyen', prenom: 'Proche', nom: 'Secret', created_at: ilYa(400) },
    ],
    avis_application: [],
    alertes: [
      { id: 'a1', commune_id: 'c1', user_id: 'u1', titre: 'Nid-de-poule', urgent: false, nature: 'signalement', created_at: ilYa(1) },
      { id: 'a2', commune_id: 'c1', user_id: 'u1', titre: 'Chat roux', urgent: false, nature: 'perdu', created_at: ilYa(2) },
      { id: 'a3', commune_id: 'c1', user_id: 'u1', titre: 'Clés trouvées', urgent: false, nature: 'trouve', created_at: ilYa(3) },
    ],
    photos_enigmes: [{ id: 'e1', commune_id: 'c1', user_id: 'u1', indice: 'Près du lavoir', created_at: ilYa(4) }],
    chasses_tresor: [{ id: 'ch1', commune_id: 'c1', user_id: 'u1', titre: 'Balade des moulins', brouillon: true, created_at: ilYa(5) }],
    annuaire: [{ id: 'f1', commune_id: 'c1', user_id: 'u1', nom: 'Comité des fêtes', categorie: 'association', created_at: ilYa(6) }],
    parrainages: [{ commune_id: 'c1', parrain_id: 'u1', filleul_id: 'u2', meme_commune: true, statut: 'valide', created_at: ilYa(7) }],
    reponses_question_jour: [
      { commune_id: 'c1', user_id: 'u1', jour: '2026-12-01', created_at: ilYa(8) },
      { commune_id: 'c1', user_id: 'u2', jour: '2026-12-01', created_at: ilYa(9) },
    ],
    quiz_parties: [{ commune_id: 'c1', user_id: 'u1', jour: '2026-12-01', created_at: ilYa(10) }],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('fil d’Activité complété', () => {
  it('sépare signalements et perdu/trouvé', async () => {
    const r = await lireActivite('&types=alerte,perdu');
    expect(r.evenements.map((e: any) => [e.type, e.badge])).toEqual([['alerte', null], ['perdu', 'perdu'], ['perdu', 'trouvé']]);
    expect(tablesLues.filter((t) => t === 'alertes')).toHaveLength(1); // une seule lecture pour les deux types
  });

  it('montre énigmes, chasses, fiches d’annuaire et parrainages, avec l’auteur', async () => {
    const r = await lireActivite('&types=enigme,chasse,annuaire,parrainage');
    expect(r.evenements).toEqual([
      expect.objectContaining({ type: 'enigme', titre: 'Indice : Près du lavoir', auteur_nom: 'Marie Dupont', commune_nom: 'Alpha' }),
      expect.objectContaining({ type: 'chasse', titre: 'Balade des moulins', badge: 'brouillon' }),
      expect.objectContaining({ type: 'annuaire', titre: 'Comité des fêtes', badge: 'association' }),
      expect.objectContaining({ type: 'parrainage', badge: 'même commune', auteur_nom: 'Marie Dupont' }),
    ]);
    expect(JSON.stringify(r)).not.toContain('Secret'); // jamais le proche parrainé
  });

  it('regroupe les rituels par commune et par jour, sans nommer personne', async () => {
    const r = await lireActivite('&types=rituel');
    expect(r.evenements).toEqual([expect.objectContaining({
      type: 'rituel', titre: '2 réponse(s) à la question du jour · 1 partie(s) de quiz', auteur_nom: null, commune_nom: 'Alpha',
    })]);
  });

  it('parrainages et rituels ne comptent pas comme des publications', async () => {
    const r = await lireActivite('&types=parrainage,rituel,enigme');
    expect(r.resume).toMatchObject({ publications_7j: 1, auteurs_distincts: 1 });
  });

  it('regrouperRituels garde l’heure la plus récente du jour', () => {
    const g = regrouperRituels(
      [{ commune_id: 'c1', jour: '2026-12-01', created_at: '2026-12-01T08:00:00Z' }],
      [{ commune_id: 'c1', jour: '2026-12-01', created_at: '2026-12-01T19:00:00Z' }, { commune_id: 'c2', jour: '2026-12-01', created_at: '2026-12-01T07:00:00Z' }],
    );
    expect(g).toEqual([
      { commune_id: 'c1', created_at: '2026-12-01T19:00:00Z', titre: '1 réponse(s) à la question du jour · 1 partie(s) de quiz' },
      { commune_id: 'c2', created_at: '2026-12-01T07:00:00Z', titre: '1 partie(s) de quiz' },
    ]);
  });
});
