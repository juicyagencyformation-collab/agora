// worker/test/export-commune.test.ts
// Restitution des données d'une commune : réservée au staff, limitée à la commune, sans aucun
// secret (le faux Supabase applique le select, comme le vrai : seule la liste de colonnes protège).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import exportCommune, { TABLES, TABLES_A_PART, NON_INCLUS, DESCRIPTIONS } from '../src/backoffice/export-commune';
import { crc32 } from '../src/lib/zip';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key', JWT_SECRET };

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  if ((init?.method || 'GET') === 'POST') { (db[table] ??= []).push(JSON.parse(String(init.body))); return Promise.resolve(new Response('[]', { status: 201 })); }
  // select à plat ou avec tables embarquées « table(col,col) », reliées par commune_id comme en vrai
  const champs = (url.searchParams.get('select') || '').match(/\w+\([^)]*\)|\w+/g) || [];
  const projeter = (l: Ligne, cols: string[]) => Object.fromEntries(cols.filter((c) => c in l).map((c) => [c, l[c]]));
  const lignes = (db[table] || [])
    .filter((l) => [...url.searchParams.entries()].every(([k, v]) => ['select', 'order', 'limit', 'offset'].includes(k) || String(l[k]) === v.replace(/^eq\./, '')))
    .map((l) => Object.fromEntries(champs.flatMap((ch) => {
      const m = ch.match(/^(\w+)\(([^)]*)\)$/);
      if (!m) return ch in l ? [[ch, l[ch]]] : [];
      return [[m[1], (db[m[1]] || []).filter((e) => e.commune_id === l.id).map((e) => projeter(e, m[2].split(',')))]];
    })));
  return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
}
const session = async () => ({ Cookie: `agora_bo=${await sign({ staff_id: 's1', scope: 'backoffice', exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET)}` });

beforeEach(() => {
  db = {
    communes: [{ id: 'fay', nom: 'Fay-les-Étangs', slug: 'faylesetangs', prix_annuel_ttc: 1, forfait: 'Fondateur' }],
    users: [
      { id: 'u1', commune_id: 'fay', nom: 'Dupont', prenom: 'Marie', email: 'm@fay.fr', role: 'maire', password_hash: 'SECRET', photo_profil_r2_key: 'cle' },
      { id: 'u2', commune_id: 'autre', nom: 'Autre', prenom: 'X', email: 'x@y.fr', role: 'citoyen', password_hash: 'SECRET2' },
    ],
    articles: [{ id: 'a1', commune_id: 'fay', titre: 'Bienvenue', contenu_html: '<p>Bonjour</p>' }],
    events: [{ id: 'e1', commune_id: 'fay', titre: 'Loto', qr_token: 'QR-SECRET' }],
    journal_activite: [],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('GET /export-commune/:id', () => {
  it('refuse sans session staff', async () => {
    expect((await exportCommune.request('/fay', {}, ENV)).status).toBe(401);
  });

  it("restitue les données de la commune, et seulement d'elle, sans aucun secret", async () => {
    const res = await exportCommune.request('/fay', { headers: await session() }, ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toContain('donnees-faylesetangs-');
    const texte = await res.text();
    const d = JSON.parse(texte);
    expect(d.tables.users).toHaveLength(1);
    expect(d.tables.users[0]).toMatchObject({ prenom: 'Marie', email: 'm@fay.fr', role: 'maire' });
    expect(d.tables.articles[0].titre).toBe('Bienvenue');
    expect(d.nombre_lignes.events).toBe(1);
    expect(texte).not.toContain('SECRET');
    expect(texte).not.toContain('r2_key');
    expect(d.commune.prix_annuel_ttc).toBeUndefined();
    expect(Object.keys(d.non_inclus).length).toBeGreaterThan(0);
    expect(db.journal_activite[0]).toMatchObject({ action: 'export_donnees_commune' });
  });

  it("n'exporte jamais une colonne de secret ni de clé de stockage", () => {
    for (const [table, colonnes] of Object.entries({ ...TABLES, ...TABLES_A_PART })) {
      expect(colonnes, table).not.toMatch(/password|token|r2_key|jeton|_hash|p256dh|endpoint|code_parrainage|(^|,)auth(,|$)/);
    }
    expect(NON_INCLUS['secrets de sécurité']).toContain('password_reset_tokens');
  });

  it("parrainages : jamais l'identité ni la commune du proche invité (règle 2, exception parrainage)", async () => {
    expect(TABLES_A_PART.parrainages).not.toMatch(/filleul/);
    db.parrainages = [{ id: 'p1', commune_id: 'fay', parrain_id: 'u1', filleul_id: 'u2', filleul_commune_id: 'autre', statut: 'valide' }];
    const d = await (await exportCommune.request('/fay', { headers: await session() }, ENV)).json() as any;
    expect(d.tables.parrainages).toEqual([{ id: 'p1', parrain_id: 'u1', statut: 'valide' }]);
  });

  it("les conversations privées de l'Entraide ne sont jamais remises à la mairie", async () => {
    db.coups_de_main_messages = [{ id: 'm1', commune_id: 'fay', texte: 'MESSAGE-PRIVE' }];
    const texte = await (await exportCommune.request('/fay', { headers: await session() }, ENV)).text();
    expect(texte).not.toContain('MESSAGE-PRIVE');
    expect(Object.keys(TABLES)).not.toContain('coups_de_main_messages');
  });
});

// Inventaire : toute table créée avec commune_id dans db/migrations doit être exportée ou nommée
// dans NON_INCLUS avec sa raison. Une table oubliée fait échouer ce test, donc le déploiement.
describe('inventaire des tables liées à une commune', () => {
  const migrations = import.meta.glob('../../db/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

  function tablesAvecCommuneId(): string[] {
    const avec = new Set<string>();
    const supprimees = new Set<string>();
    for (const brut of Object.values(migrations)) {
      const sql = brut.replace(/--.*$/gm, '');
      for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?\s*\(/gi)) {
        let i = m.index! + m[0].length;
        let profondeur = 1;
        const debut = i;
        while (i < sql.length && profondeur) { if (sql[i] === '(') profondeur++; else if (sql[i] === ')') profondeur--; i++; }
        if (/\bcommune_id\b/i.test(sql.slice(debut, i))) avec.add(m[1].toLowerCase());
      }
      for (const m of sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?"?(\w+)"?([^;]*);/gi)) {
        if (/add\s+(column\s+)?(if\s+not\s+exists\s+)?commune_id/i.test(m[2])) avec.add(m[1].toLowerCase());
      }
      for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?(\w+)/gi)) supprimees.add(m[1].toLowerCase());
    }
    return [...avec].filter((t) => t !== 'communes' && !supprimees.has(t));
  }

  it('lit bien les migrations', () => {
    expect(Object.keys(migrations).length).toBeGreaterThan(100);
    expect(tablesAvecCommuneId()).toContain('coups_de_main_messages');
  });

  it('chaque table est exportée ou exclue en le disant', () => {
    const exclues = Object.values(NON_INCLUS).join(' ');
    const oubliees = tablesAvecCommuneId().filter((t) =>
      !(t in TABLES) && !(t in TABLES_A_PART) && !new RegExp(`\\b${t}\\b`).test(exclues));
    expect(oubliees, 'à ajouter dans TABLES ou NON_INCLUS (worker/src/backoffice/export-commune.ts)').toEqual([]);
  });

  it('chaque table exportée a sa description dans le LISEZ-MOI', () => {
    for (const t of Object.keys({ ...TABLES, ...TABLES_A_PART })) expect(DESCRIPTIONS[t], t).toBeTruthy();
  });
});

// Lecture minimale d'un ZIP (répertoire central) pour vérifier ce que reçoit la mairie.
async function lireZip(octets: Uint8Array): Promise<Record<string, string>> {
  const vue = new DataView(octets.buffer, octets.byteOffset, octets.byteLength);
  let fin = octets.length - 22;
  while (vue.getUint32(fin, true) !== 0x06054b50) fin--;
  const nb = vue.getUint16(fin + 10, true);
  let pos = vue.getUint32(fin + 16, true);
  const fichiers: Record<string, string> = {};
  for (let i = 0; i < nb; i++) {
    const methode = vue.getUint16(pos + 10, true);
    const taille = vue.getUint32(pos + 20, true);
    const crc = vue.getUint32(pos + 16, true);
    const lnom = vue.getUint16(pos + 28, true);
    const local = vue.getUint32(pos + 42, true);
    const nom = new TextDecoder().decode(octets.subarray(pos + 46, pos + 46 + lnom));
    const debut = local + 30 + vue.getUint16(local + 26, true) + vue.getUint16(local + 28, true);
    let brut = octets.subarray(debut, debut + taille);
    if (methode === 8) {
      const flux = new Blob([brut]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      brut = new Uint8Array(await new Response(flux).arrayBuffer());
    }
    expect(crc32(brut), nom).toBe(crc);
    fichiers[nom] = new TextDecoder().decode(brut);
    pos += 46 + lnom;
  }
  return fichiers;
}

describe('GET /export-commune/:id?format=zip', () => {
  it('un CSV par table lisible dans Excel, le LISEZ-MOI et le JSON complet, sans secret', async () => {
    db.posts = [{ id: 'p1', commune_id: 'fay', user_id: 'u1', contenu: '=HYPERLINK("http://x")', masque_auto: false }];
    const res = await exportCommune.request('/fay?format=zip', { headers: await session() }, ENV);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('application/zip');
    expect(res.headers.get('Content-Disposition')).toMatch(/donnees-faylesetangs-\d{4}-\d{2}-\d{2}\.zip/);
    const f = await lireZip(new Uint8Array(await res.arrayBuffer()));

    expect(Object.keys(f)).toEqual(expect.arrayContaining(['LISEZ-MOI.txt', 'commune.csv', 'tables/users.csv', 'tables/parrainages.csv', 'donnees-completes.json']));
    expect(Object.keys(f)).toHaveLength(3 + Object.keys(TABLES).length + Object.keys(TABLES_A_PART).length);
    expect(f['LISEZ-MOI.txt']).toContain('Fay-les-Étangs');
    expect(f['LISEZ-MOI.txt']).toContain('correspondance privée entre habitants');
    expect(f['tables/users.csv']).toContain('Marie');
    expect(f['tables/users.csv']).not.toContain('Autre');
    // Formule neutralisée, booléen lisible
    expect(f['tables/posts.csv']).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(f['tables/posts.csv']).toContain(';non;');
    expect(JSON.parse(f['donnees-completes.json']).tables.posts).toHaveLength(1);
    expect(Object.values(f).join('')).not.toContain('SECRET');
    expect(db.journal_activite[0].details).toContain('ZIP');
  });
});

describe('GET /export-commune/:id — erreur lisible', () => {
  it('renvoie la cause donnée par Supabase (noms de colonnes seulement) au lieu d’un 500 muet', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{"code":"42703","message":"column users_1.quiz_serie does not exist"}', { status: 400 })));
    const res = await exportCommune.request('/fay?format=zip', { headers: await session() }, ENV);
    expect(res.status).toBe(500);
    const d = await res.json() as any;
    expect(d.erreur).toBe('Export impossible');
    expect(d.detail).toContain('quiz_serie does not exist');
  });
});
