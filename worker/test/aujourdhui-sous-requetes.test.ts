// worker/test/aujourdhui-sous-requetes.test.ts
// « Aujourd'hui » du backoffice en 500 le 2026-12-14 (suivi des communes, statistiques des
// variantes) : une boucle « requêtes par commune » et des lectures complètes de ~14 000 comptes
// faisaient sauter la limite de 50 sous-requêtes par appel du Worker (offre gratuite Cloudflare).
// Ces tests vérifient deux choses : (1) le nombre de requêtes ne dépend plus du nombre de
// communes, (2) les calculs groupés donnent EXACTEMENT le même résultat que commune par commune.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import suiviCommunes, { calculerDemarrage, calculerDemarrages } from '../src/backoffice/suivi-communes';
import { infosContratDpa, infosContratDpaPlusieurs } from '../src/backoffice/facturation';
import { calculerStatsVariantes } from '../src/backoffice/prospection';
import { compterHabitants, compterHabitantsPlusieurs } from '../src/lib/eveil-village';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let requetes: number;
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', JWT_SECRET };
const LIMITE_WORKER = 50;

// Faux PostgREST : les filtres réellement utilisés par ces routes.
function correspond(l: Ligne, cle: string, v: string): boolean {
  if (cle === 'or') return v === '(section.is.null,section.eq.actualites)' ? (l.section == null || l.section === 'actualites') : true;
  const val = l[cle];
  const liste = (s: string) => s.slice(s.indexOf('(') + 1, -1).split(',');
  if (v.startsWith('eq.')) return String(val) === v.slice(3);
  if (v.startsWith('neq.')) return val != null && String(val) !== v.slice(4);
  if (v === 'is.null') return val == null;
  if (v === 'not.is.null') return val != null;
  if (v === 'not.is.true') return val !== true;
  if (v.startsWith('not.in.')) return val != null && !liste(v).includes(String(val));
  if (v.startsWith('in.')) return liste(v).includes(String(val));
  return true;
}
function fetchFake(input: any, init?: any): Promise<Response> {
  requetes++;
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const p = url.searchParams;
  let lignes = (db[table] || []).filter((l) => [...p.entries()].every(([k, v]) => ['select', 'order', 'limit', 'offset'].includes(k) || correspond(l, k, v)));
  const ordre = p.get('order');
  if (ordre) {
    const [col, sens] = ordre.split('.');
    lignes = [...lignes].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (sens === 'desc' ? -1 : 1));
  }
  if (init?.headers?.Prefer === 'count=exact') {
    return Promise.resolve(new Response('[]', { status: 200, headers: { 'content-range': `0-0/${lignes.length}` } }));
  }
  const offset = Number(p.get('offset') || 0);
  lignes = lignes.slice(offset, offset + Math.min(Number(p.get('limit') || 1000), 1000));
  const cols = (p.get('select') || '').split(',');
  return Promise.resolve(new Response(JSON.stringify(lignes.map((l) => Object.fromEntries(cols.filter((c) => c in l).map((c) => [c, l[c]])))), { status: 200 }));
}

const NB_FONDATRICES = 6;
const NB_GRATUITES = 14;
beforeEach(() => {
  requetes = 0;
  db = { communes: [], users: [], dechets_config: [], articles: [], events: [], alertes: [], conventions: [], factures: [],
    dpa_communes: [], prospects: [], parametres_facturation: [], staff_backoffice: [{ id: 's1', nom: 'Léandre', email: 'l@x.fr', actif: true }],
    taches_suivi: [], envois_prospection: [] };
  for (let i = 0; i < NB_FONDATRICES + NB_GRATUITES; i++) {
    const id = `c${i}`;
    const fondatrice = i < NB_FONDATRICES;
    db.communes.push({ id, nom: `Commune ${i}`, slug: `commune-${i}`, forfait: fondatrice ? 'Fondateur' : 'Gratuit', formule: i % 3 ? 'autonomie' : null,
      statut_client: 'active', logo_url: i % 2 ? 'https://cdn/logo.png' : null, horaires_ouverture: i % 4 ? 'lun' : null, telephone_mairie: '03', population: 300 });
    for (let h = 0; h < (i * 3) % 13; h++) db.users.push({ id: `${id}-h${h}`, commune_id: id, role: 'citoyen', prenom: 'P', nom: 'N' });
    if (i % 2) db.users.push({ id: `${id}-adm`, commune_id: id, role: 'admin', derniere_connexion_streak: '2026-12-01' });
    if (i % 5 === 0) db.users.push({ id: `${id}-maire`, commune_id: id, role: 'maire', prenom: 'Marie', nom: `Maire${i}` });
    for (let a = 0; a < i % 4; a++) db.articles.push({ id: `${id}-a${a}`, commune_id: id, section: a === 2 ? 'conseil' : null });
    if (i % 3 === 0) db.dechets_config.push({ id: `${id}-d`, commune_id: id });
    for (let e = 0; e < i % 3; e++) db.events.push({ id: `${id}-e${e}`, commune_id: id });
    if (i % 4 === 1) db.alertes.push({ id: `${id}-al`, commune_id: id, statut: 'resolue' });
    if (fondatrice) {
      db.conventions.push({ id: `${id}-cv1`, commune_id: id, statut: i % 2 ? 'signee' : 'brouillon', created_at: '2026-11-01', signataire_nom: i % 2 ? 'Jean Signe' : null });
      if (i % 2) db.factures.push({ id: `${id}-f`, commune_id: id });
      if (i % 3 === 0) db.dpa_communes.push({ commune_id: id, adresse_mairie: '1 place de la Mairie', siret_commune: '21800000000000' });
      db.prospects.push({ id: `p${i}`, commune_id: id, nom_maire: `Maire Annuaire ${i}`, adresse: i % 2 ? '2 rue' : null, contact_telephone: '03' });
    }
  }
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

const ids = () => db.communes.map((c) => c.id);

describe('liste de démarrage des communes', () => {
  it('calcul groupé = calcul commune par commune, pour chaque commune', async () => {
    const groupes = await calculerDemarrages(ENV, ids());
    expect(groupes.size).toBe(ids().length);
    for (const id of ids()) expect(groupes.get(id), id).toEqual(await calculerDemarrage(ENV, id));
  });

  it("nombre de requêtes fixe, loin de la limite du Worker, quel que soit le nombre de communes", async () => {
    requetes = 0;
    await calculerDemarrages(ENV, ids());
    expect(requetes).toBeLessThanOrEqual(16);
    // Pour mémoire, l'ancienne boucle : 7 requêtes par commune gratuite, 16 par fondatrice.
    requetes = 0;
    for (const id of ids()) await calculerDemarrage(ENV, id);
    expect(requetes).toBeGreaterThan(LIMITE_WORKER);
  });

  it('GET /communes-suivies répond, sous la limite de sous-requêtes', async () => {
    requetes = 0;
    const cookie = `agora_bo=${await sign({ staff_id: 's1', scope: 'backoffice', exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET)}`;
    const res = await suiviCommunes.request('/communes-suivies', { headers: { Cookie: cookie } }, ENV);
    expect(res.status).toBe(200);
    const d = await res.json() as any;
    expect(d.communes).toHaveLength(NB_FONDATRICES + db.communes.slice(NB_FONDATRICES).filter((c) => db.users.some((u) => u.commune_id === c.id)).length);
    expect(requetes).toBeLessThan(LIMITE_WORKER / 2);
  });
});

describe('contrat DPA de plusieurs communes', () => {
  it('même résultat que commune par commune, en 6 requêtes', async () => {
    const fondatrices = ids().slice(0, NB_FONDATRICES);
    requetes = 0;
    const groupes = await infosContratDpaPlusieurs(ENV, fondatrices);
    expect(requetes).toBe(6);
    for (const id of fondatrices) expect(groupes.get(id), id).toEqual(await infosContratDpa(ENV, id));
  });
});

describe('statistiques des variantes de prospection', () => {
  it('compte les communes où la mairie s’est connectée, sans relire tous les comptes', async () => {
    // 3 000 comptes génériques jamais connectés (prospection d'août) : ne doivent plus être relus.
    for (let i = 0; i < 3000; i++) db.users.push({ id: `gen${i}`, commune_id: `g${i}`, role: 'admin', compte_provisionne: true });
    for (let i = 0; i < 3000; i++) db.prospects.push({ id: `pg${i}`, commune_id: `g${i}` });
    db.envois_prospection = [
      { prospect_id: 'p1', variante: 'A', envoye_le: '2026-08-01', ouvert_le: '2026-08-02', est_test: false }, // c1 : admin connecté
      { prospect_id: 'p2', variante: 'A', envoye_le: '2026-08-01', est_test: false },                         // c2 : personne
      { prospect_id: 'pg7', variante: 'B', envoye_le: '2026-08-01', clique_le: '2026-08-03', est_test: false },
    ];
    requetes = 0;
    const stats = await calculerStatsVariantes(ENV);
    expect(requetes).toBeLessThanOrEqual(4);
    expect(stats.find((v) => v.nom === 'A')).toMatchObject({ envoyes: 2, ouverts: 1, connectes: 1 });
    expect(stats.find((v) => v.nom === 'B')).toMatchObject({ envoyes: 1, cliques: 1, connectes: 0 });
  });
});

describe('« Mairie à présenter » : habitants comptés pour tous les villages d’un coup', () => {
  it('même compte que village par village, en une requête', async () => {
    db.users.push({ id: 'prov', commune_id: 'c3', role: 'admin', compte_provisionne: true }, { id: 'sup', commune_id: 'c3', role: 'citoyen', compte_supprime_le: '2026-11-01' });
    requetes = 0;
    const groupes = await compterHabitantsPlusieurs(ENV, ids());
    expect(requetes).toBe(1);
    for (const id of ids()) expect(groupes.get(id) ?? 0, id).toBe(await compterHabitants(ENV, id));
  });
});
