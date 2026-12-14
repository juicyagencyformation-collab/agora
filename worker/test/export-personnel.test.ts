// worker/test/export-personnel.test.ts
// « Mes données » (RGPD art. 15 et 20, worker/src/lib/export-personnel.ts) : tout ce qui est
// rattaché au compte, et seulement à lui ; jamais un secret, jamais une autre personne (messages
// reçus, proche invité, modérateur) ; les jeux joués ailleurs inclus ; 7 requêtes Supabase au plus
// (limite de 50 sous-requêtes du Worker) ; un thème en panne est relu table par table et ce qui
// manque est NOMMÉ. Le faux Supabase embarque les tables comme le vrai (« table!colonne(…) »).
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import auth from '../src/auth';
import { SOURCES, AUTRES_PERSONNES, NON_INCLUS_PERSONNEL, COLONNES_PROFIL, colonnesDe } from '../src/lib/export-personnel';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let tablesEnPanne: Set<string>;
let requetes: string[];

const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key', JWT_SECRET };

// Découpe un select PostgREST au premier niveau : « a,b!c(d,e(f)) » → ['a', 'b!c(d,e(f))']
function decouper(sel: string): string[] {
  const morceaux: string[] = [];
  let profondeur = 0, courant = '';
  for (const ch of sel) {
    if (ch === ',' && !profondeur) { morceaux.push(courant); courant = ''; continue; }
    if (ch === '(') profondeur++;
    if (ch === ')') profondeur--;
    courant += ch;
  }
  if (courant) morceaux.push(courant);
  return morceaux;
}
// Relations « vers une seule ligne » (clé étrangère portée par la ligne) utilisées par l'export.
const VERS_UN: Record<string, string> = { communes: 'commune_id', badges_citoyens: 'badge_id' };

function projeter(table: string, ligne: Ligne, sel: string): Ligne {
  return Object.fromEntries(decouper(sel).flatMap((ch) => {
    const m = ch.match(/^(\w+)(?:!(\w+))?\((.*)\)$/s);
    if (!m) return ch in ligne ? [[ch, ligne[ch]]] : [];
    const [, cible, indice, sous] = m;
    if (tablesEnPanne.has(cible)) throw new Error(`column ${cible}_1.x does not exist`);
    if (indice) return [[cible, (db[cible] || []).filter((e) => e[indice] === ligne.id).map((e) => projeter(cible, e, sous))]];
    const lie = (db[cible] || []).find((e) => e.id === ligne[VERS_UN[cible]]);
    return [[cible, lie ? projeter(cible, lie, sous) : null]];
  }));
}

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  requetes.push(table);
  if ((init?.method || 'GET') === 'POST') { (db[table] ??= []).push(JSON.parse(String(init.body))); return Promise.resolve(new Response('[]', { status: 201 })); }
  if (tablesEnPanne.has(table)) return Promise.resolve(new Response('{"code":"42703"}', { status: 400 }));
  try {
    const lignes = (db[table] || [])
      .filter((l) => [...url.searchParams.entries()].every(([k, v]) => ['select', 'order', 'limit', 'offset'].includes(k) || String(l[k]) === v.replace(/^eq\./, '')))
      .map((l) => projeter(table, l, url.searchParams.get('select') || ''));
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  } catch (e) {
    return Promise.resolve(new Response(JSON.stringify({ code: '42703', message: String(e) }), { status: 400 }));
  }
}

const session = async (user_id = 'u1', commune_id = 'fay') =>
  ({ Cookie: `agora_access=${await sign({ user_id, commune_id, role: 'citoyen', exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET)}` });
const exporter = async () => (await auth.request('/mes-donnees', { headers: await session() }, ENV));

beforeEach(() => {
  tablesEnPanne = new Set();
  requetes = [];
  db = {
    communes: [{ id: 'fay', nom: 'Fay-les-Étangs' }, { id: 'loin', nom: 'Village-Lointain' }],
    users: [
      { id: 'u1', commune_id: 'fay', nom: 'Dupont', prenom: 'Marie', email: 'm@fay.fr', role: 'citoyen', xp: 120,
        password_hash: 'SECRET-MDP', personne_id: 'PERSONNE-LIEE', notif_mur: true },
      { id: 'u2', commune_id: 'fay', nom: 'Martin', prenom: 'Paul', email: 'p@fay.fr', role: 'citoyen' },
      { id: 'e1', commune_id: 'fay', nom: 'Élue', prenom: 'Anne', role: 'elu' },
    ],
    articles: [{ id: 'a1', commune_id: 'fay', auteur_id: 'u1', titre: 'Mon article' }, { id: 'a2', commune_id: 'fay', auteur_id: 'u2', titre: 'Article de Paul' }],
    alertes: [{ id: 'al1', commune_id: 'fay', user_id: 'u1', titre: 'Nid-de-poule', reponse_officielle: 'Réparé', reponse_par: 'e1' }],
    coups_de_main_messages: [
      { id: 'm1', commune_id: 'fay', user_id: 'u1', interet_id: 'i1', texte: 'MESSAGE-ENVOYE', created_at: '2026-12-01' },
      { id: 'm2', commune_id: 'fay', user_id: 'u2', interet_id: 'i1', texte: 'MESSAGE-RECU', created_at: '2026-12-02' },
    ],
    lois_commentaires: [{ id: 'lc1', commune_id: 'fay', user_id: 'u1', contenu: 'Bonne loi' }],
    quiz_parties: [{ id: 'q1', commune_id: 'fay', user_id: 'u1', jour: '2026-12-14', score: 4 }],
    reponses_question_jour: [{ id: 'r1', commune_id: 'fay', user_id: 'u1', jour: '2026-12-14', choix: 2 }, { id: 'r2', commune_id: 'fay', user_id: 'u2', jour: '2026-12-14', choix: 1 }],
    progressions_chasse: [{ id: 'pc1', commune_id: 'loin', user_id: 'u1', chasse_id: 'ch9', etape_id: 'et1', validee_at: '2026-11-30' }],
    parrainages: [{ id: 'p1', commune_id: 'fay', parrain_id: 'u1', filleul_id: 'u2', filleul_commune_id: 'loin', statut: 'valide' }],
    moderation_decisions: [{ id: 'md1', commune_id: 'fay', habitant_id: 'u1', decide_par: 'e1', type: 'retrait', motif: 'propos_injurieux' }],
    user_badges_citoyens: [{ id: 'ub1', commune_id: 'fay', user_id: 'u1', badge_id: 'b1', debloque_le: '2026-10-01' }],
    badges_citoyens: [{ id: 'b1', commune_id: 'fay', nom: 'Bénévole du mois', cree_par: 'e1' }],
    connexions_journalieres: [
      { id: 'cj1', commune_id: 'fay', user_id: 'u1', jour: '2026-12-01', created_at: '2026-12-01T08:00' },
      { id: 'cj2', commune_id: 'fay', user_id: 'u1', jour: '2026-12-03', created_at: '2026-12-03T08:00' },
    ],
    login_tokens: [{ id: 't1', user_id: 'u1', token: 'JETON-SECRET' }],
    exports_rgpd_donnees: [],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('GET /auth/mes-donnees', () => {
  it('refuse sans session', async () => {
    expect((await auth.request('/mes-donnees', {}, ENV)).status).toBe(401);
  });

  it("remet tout ce qui est rattaché au compte, et seulement à lui, sans secret", async () => {
    const res = await exporter();
    expect(res.status).toBe(200);
    const texte = await res.text();
    const d = JSON.parse(texte);
    expect(d.commune).toBe('Fay-les-Étangs');
    expect(d.profil).toMatchObject({ prenom: 'Marie', email: 'm@fay.fr', xp: 120, notif_mur: true });
    expect(d.profil.personne_id).toBeUndefined();
    expect(JSON.stringify({ ...d, non_inclus: null })).not.toMatch(/SECRET|JETON|PERSONNE-LIEE|password/);
    // articles retrouvés par auteur_id (l'ancien export les cherchait par user_id : toujours vide)
    expect(d.contenus_publies.articles).toEqual([{ id: 'a1', titre: 'Mon article' }]);
    expect(texte).not.toContain('Article de Paul');
    // ce que l'ancien export oubliait
    expect(d.contenus_publies.lois_commentaires[0].contenu).toBe('Bonne loi');
    expect(d.participation.quiz_parties[0].score).toBe(4);
    expect(d.participation.reponses_question_jour).toEqual([{ id: 'r1', jour: '2026-12-14', choix: 2 }]);
    expect(d.legende.quiz_parties).toBeTruthy();
    expect(d.non_inclus['secrets de sécurité']).toContain('login_tokens');
    expect(d.incomplet).toBeUndefined();
    expect(db.exports_rgpd_donnees).toEqual([{ commune_id: 'fay', user_id: 'u1' }]);
  });

  it("Entraide : seulement les messages envoyés, jamais ceux écrits par le correspondant", async () => {
    const d = await (await exporter()).json() as any;
    expect(d.contenus_publies.coups_de_main_messages).toEqual([{ id: 'm1', interet_id: 'i1', texte: 'MESSAGE-ENVOYE', created_at: '2026-12-01' }]);
    expect(JSON.stringify(d)).not.toContain('MESSAGE-RECU');
  });

  it("jamais une autre personne : ni le proche invité, ni l'élu qui a répondu ou modéré", async () => {
    const d = await (await exporter()).json() as any;
    expect(d.jeux_et_recompenses.parrainages).toEqual([{ id: 'p1', statut: 'valide' }]);
    expect(d.contenus_publies.alertes[0]).toMatchObject({ titre: 'Nid-de-poule', reponse_officielle: 'Réparé' });
    expect(d.contenus_publies.alertes[0].reponse_par).toBeUndefined();
    expect(d.moderation_vous_concernant.moderation_decisions).toEqual([{ id: 'md1', type: 'retrait', motif: 'propos_injurieux' }]);
    const texte = JSON.stringify(d);
    expect(texte).not.toContain('"e1"');
    expect(texte).not.toMatch(/filleul|decide_par|cree_par/);
  });

  it("jeux joués dans une autre commune inclus, avec le nom du village ; contexte lisible", async () => {
    const d = await (await exporter()).json() as any;
    expect(d.jeux_et_recompenses.progressions_chasse).toEqual([
      { id: 'pc1', chasse_id: 'ch9', etape_id: 'et1', validee_at: '2026-11-30', communes: { nom: 'Village-Lointain' } },
    ]);
    expect(d.jeux_et_recompenses.user_badges_citoyens[0].badges_citoyens).toEqual({ nom: 'Bénévole du mois' });
  });

  it('les lignes sont triées de la plus récente à la plus ancienne', async () => {
    const d = await (await exporter()).json() as any;
    expect(d.traces_et_consentements.connexions_journalieres.map((l: any) => l.jour)).toEqual(['2026-12-03', '2026-12-01']);
  });

  it('tient dans la limite de sous-requêtes : 1 journal + 1 profil + 6 thèmes', async () => {
    await exporter();
    expect(requetes.length).toBeLessThanOrEqual(8);
  });

  it("un thème en panne est relu table par table, et ce qui manque est nommé (jamais un vide muet)", async () => {
    tablesEnPanne.add('quiz_parties');
    const d = await (await exporter()).json() as any;
    expect(d.incomplet.rubriques).toEqual(['quiz_parties']);
    expect(d.participation.quiz_parties).toEqual([]);
    // le reste du même thème est bien là, et les autres thèmes aussi
    expect(d.participation.reponses_question_jour).toHaveLength(1);
    expect(d.contenus_publies.articles).toHaveLength(1);
    expect(requetes.length).toBeLessThan(50);
  });

  it("ne déborde jamais la limite de sous-requêtes, même si tout est en panne", async () => {
    for (const t of Object.keys(SOURCES)) tablesEnPanne.add(t);
    const res = await exporter();
    expect(res.status).toBe(200);
    const d = await res.json() as any;
    expect(d.incomplet.rubriques).toHaveLength(Object.keys(SOURCES).length);
    expect(requetes.length).toBeLessThan(50);
  });
});

describe("contenu de l'export personnel", () => {
  it("aucune colonne de secret, de clé de stockage ni désignant une autre personne", () => {
    for (const t of Object.keys(SOURCES)) {
      const cols = colonnesDe(t);
      expect(cols, t).not.toMatch(/password|token|r2_key|jeton|_hash|p256dh|endpoint|code_parrainage|filleul/);
      for (const c of cols.split(',')) expect(AUTRES_PERSONNES.has(c), `${t}.${c}`).toBe(false);
      expect(SOURCES[t].libelle, t).toBeTruthy();
    }
    expect(COLONNES_PROFIL).not.toMatch(/password|personne_id/);
  });

  // Inventaire : toute colonne « REFERENCES users » d'une migration désigne soit le propriétaire
  // (table exportée), soit une autre personne (AUTRES_PERSONNES), soit une table non remise et
  // nommée avec sa raison. Une nouvelle table oubliée fait échouer ce test, donc le déploiement.
  const migrations = import.meta.glob('../../db/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  function colonnesVersUsers(): string[] {
    const paires = new Set<string>();
    const supprimees = new Set<string>();
    const ref = /(\w+)\s+UUID\b[^,;]*?REFERENCES\s+(?:public\.)?users\s*\(/gi;
    for (const brut of Object.values(migrations)) {
      const sql = brut.replace(/--.*$/gm, '');
      for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?\s*\(/gi)) {
        let i = m.index! + m[0].length;
        let profondeur = 1;
        const debut = i;
        while (i < sql.length && profondeur) { if (sql[i] === '(') profondeur++; else if (sql[i] === ')') profondeur--; i++; }
        for (const r of sql.slice(debut, i).matchAll(ref)) paires.add(`${m[1].toLowerCase()}.${r[1].toLowerCase()}`);
      }
      for (const m of sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?"?(\w+)"?([^;]*);/gi)) {
        for (const r of m[2].matchAll(/add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(\w+)\s+UUID\b[^,;]*?REFERENCES\s+(?:public\.)?users\s*\(/gi)) {
          paires.add(`${m[1].toLowerCase()}.${r[1].toLowerCase()}`);
        }
      }
      for (const m of sql.matchAll(/drop\s+table\s+(?:if\s+exists\s+)?(?:public\.)?"?(\w+)/gi)) supprimees.add(m[1].toLowerCase());
    }
    return [...paires].filter((p) => !supprimees.has(p.split('.')[0]) && !p.startsWith('users.'));
  }

  it('lit bien les migrations', () => {
    const paires = colonnesVersUsers();
    expect(paires).toContain('coups_de_main_messages.user_id');
    expect(paires).toContain('parrainages.filleul_id');
  });

  it('chaque colonne reliée à un compte est remise, ou écartée en le disant', () => {
    const exclues = Object.values(NON_INCLUS_PERSONNEL).join(' ');
    const oubliees = colonnesVersUsers().filter((p) => {
      const [t, c] = p.split('.');
      if (SOURCES[t]?.proprietaire === c) return false;
      if (AUTRES_PERSONNES.has(c)) return false;
      return !new RegExp(`\\b${t}\\b`).test(exclues);
    });
    expect(oubliees, 'à ajouter dans SOURCES, AUTRES_PERSONNES ou NON_INCLUS_PERSONNEL (worker/src/lib/export-personnel.ts)').toEqual([]);
  });
});
