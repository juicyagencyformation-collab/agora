// worker/test/geocachettes.test.ts
// Géocachettes (lot 1, migration 138). Ce qu'on verrouille :
// - le code de l'étiquette ne sort JAMAIS vers un joueur (seulement l'étiquette, pour l'auteur ou la mairie) ;
// - trouver = bon code ET position à moins de RAYON_GEOCACHETTE_M ; une seule fois ; jamais la sienne ;
// - création : validation mairie (espace officiel) ou Plateforme-Agora (espace citoyen), publiée
//   d'emblée pour un gestionnaire ; engagement obligatoire ; 50 m entre deux cachettes ; 3 en attente ;
// - signalement « inadaptée » = masquage immédiat (règle 4) ; « disparue » ×3 = pause ;
// - autres communes et Explorateurs (exception règle 2 validée le 2026-12-15) : seulement les cachettes
//   actives des communes visitables ; trouvaille chez la commune visitée, XP sur le compte du joueur ;
// - RGPD : un compte supprimé disparaît du registre.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import geocachettes from '../src/routes/geocachettes';
import jeuxAilleurs from '../src/routes/jeux_ailleurs';
import profil from '../src/routes/profil';
import geocachettesBackoffice from '../src/backoffice/geocachettes';
import { anonymiserComptes } from '../src/auth';
import { codeSchema, emojiBadgeSchema, RAYON_GEOCACHETTE_M, derniersMois, moisParis } from '../src/lib/geocachettes';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let taches: Promise<any>[];
let destinatairesPush: string[]; // comptes visés par une notification (lecture des abonnements push)

const ENV: any = {
  SUPABASE_URL: 'https://fake.supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'fake-key',
  JWT_SECRET: 'fake-jwt-secret-suffisamment-long',
  R2_PUBLIC_BASE: 'https://cdn.plateforme-agora.fr',
  FRONTEND_URL: 'https://plateforme-agora.fr',
};

const LAVOIR = '11111111-1111-4111-8111-111111111111'; // active à Fay, cachée par Marie
const MOULIN = '22222222-2222-4222-8222-222222222222'; // active à Tourly, cachée par Jean
const FERME = '33333333-3333-4333-8333-333333333333';  // active à Fermeville (module coupé)
const DEMO = '44444444-4444-4444-8444-444444444444';   // active dans la démo
const SUR_PLACE_LAVOIR = { lat: 49.5002, lng: 1.9 };  // ~22 m
const LOIN_LAVOIR = { lat: 49.502, lng: 1.9 };        // ~220 m

function reinitialiser() {
  taches = [];
  destinatairesPush = [];
  db = {
    communes: [
      { id: 'c-tourly', nom: 'Tourly', slug: 'tourly', statut_client: 'active', espace_officiel: true },
      { id: 'c-fay', nom: 'Fay-les-Étangs', slug: 'fay', statut_client: 'active', espace_officiel: true },
      { id: 'c-libre', nom: 'Librecourt', slug: 'librecourt', statut_client: 'active', espace_officiel: false },
      { id: 'c-demo', nom: 'Bonvivre', slug: 'bonvivre', statut_client: 'active', acces_libre: true },
      { id: 'c-ferme', nom: 'Fermeville', slug: 'fermeville', statut_client: 'active' },
      { id: 'c-explo', nom: 'Explorateurs', slug: 'explorateurs', statut_client: 'active', niveau_national: true },
    ],
    onglets_config: [{ commune_id: 'c-ferme', cle: 'chasse_tresor', actif: false }],
    users: [
      { id: 'jean', commune_id: 'c-tourly', prenom: 'Jean', nom: 'Dupont', affichage_nom: 'initiale', role: 'citoyen', xp: 0, notif_chasses: true },
      { id: 'maire-tourly', commune_id: 'c-tourly', prenom: 'Anne', nom: 'Maire', role: 'maire', xp: 0 },
      { id: 'marie', commune_id: 'c-fay', prenom: 'Marie', nom: 'Martin', affichage_nom: 'initiale', role: 'citoyen', xp: 0, notif_chasses: true },
      { id: 'paul', commune_id: 'c-fay', prenom: 'Paul', nom: 'Petit', affichage_nom: 'initiale', role: 'citoyen', xp: 0 },
      { id: 'lea', commune_id: 'c-libre', prenom: 'Léa', nom: 'Libre', role: 'citoyen', xp: 0 },
      { id: 'touriste', commune_id: 'c-explo', prenom: 'Tom', nom: 'Touriste', affichage_nom: 'initiale', role: 'citoyen', xp: 0 },
    ],
    geocachettes: [
      cachette(LAVOIR, 'c-fay', 'marie', 'Le vieux lavoir', 'LAV234', 49.5, 1.9),
      cachette(MOULIN, 'c-tourly', 'jean', 'Le moulin', 'MOU234', 49.1, 1.1),
      cachette(FERME, 'c-ferme', 'x', 'La ferme', 'FER234', 49.51, 1.91),
      cachette(DEMO, 'c-demo', 'x', 'La démo', 'DEM234', 49.52, 1.92),
    ],
    geocachettes_trouvailles: [],
    geocachettes_signalements: [],
    geocachettes_objets: [],
    geocachettes_objets_etapes: [],
    geocachettes_objets_signalements: [],
    badges_obtenus: [],
    push_subscriptions: [],
    progressions_chasse: [],
    enigme_reussites: [],
    staff_backoffice: [{ id: 's1', role: 'admin' }],
  };
}

function cachette(id: string, commune_id: string, user_id: string, nom: string, code: string, lat: number, lng: number): Ligne {
  return {
    id, commune_id, user_id, nom, code, lat, lng, histoire: 'Une histoire', indice: 'Sous la pierre', taille: 'petite', difficulte: 1,
    en_famille: true, accessible: false, courte: true, badge_emoji: '🧺', statut: 'active', validation: 'mairie', created_at: '2026-12-01T10:00:00Z',
  };
}

function correspond(valeur: any, filtre: string): boolean {
  if (filtre === 'is.null') return valeur === null || valeur === undefined;
  if (filtre === 'not.is.true') return valeur !== true;
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  if (filtre.startsWith('neq.')) return String(valeur) !== filtre.slice(4);
  if (filtre.startsWith('gte.')) return typeof valeur === 'number' ? valeur >= Number(filtre.slice(4)) : String(valeur) >= filtre.slice(4);
  if (filtre.startsWith('lte.')) return typeof valeur === 'number' ? valeur <= Number(filtre.slice(4)) : String(valeur) <= filtre.slice(4);
  if (filtre.startsWith('in.(')) return filtre.slice(4, -1).split(',').includes(String(valeur));
  if (filtre.startsWith('not.in.(')) return !filtre.slice(8, -1).split(',').includes(String(valeur));
  return true;
}

function filtrer(table: Ligne[], params: URLSearchParams): Ligne[] {
  let lignes = [...table];
  for (const [cle, valeur] of params.entries()) {
    if (['select', 'order', 'limit', 'offset'].includes(cle)) continue;
    if (cle === 'and') {
      // and=(lat.gte.1,lat.lte.2,…)
      for (const cond of valeur.slice(1, -1).split(',')) {
        const [col, op, ...reste] = cond.split('.');
        lignes = lignes.filter((l) => correspond(l[col], `${op}.${reste.join('.')}`));
      }
      continue;
    }
    lignes = lignes.filter((l) => correspond(l[cle], valeur));
  }
  return lignes;
}

function projeter(lignes: Ligne[], params: URLSearchParams) {
  const select = params.get('select');
  if (!select || select === '*') return lignes;
  const champs = select.split(',');
  return lignes.map((l) => Object.fromEntries(champs.map((ch) => [ch, l[ch]])));
}

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';
  if (table === 'push_subscriptions' && methode === 'GET') destinatairesPush.push(url.searchParams.get('user_id') || '');
  const lignes = filtrer(db[table] || [], url.searchParams);
  if (methode === 'GET') {
    if (init?.headers?.Prefer === 'count=exact') {
      return Promise.resolve(new Response('[]', { status: 200, headers: { 'content-range': `0-0/${lignes.length}` } }));
    }
    let triees = lignes;
    const ordre = url.searchParams.get('order');
    if (ordre) {
      const [col, sens] = ordre.split('.');
      triees = [...lignes].sort((a, b) => (String(a[col] ?? '') < String(b[col] ?? '') ? -1 : String(a[col] ?? '') > String(b[col] ?? '') ? 1 : 0) * (sens === 'desc' ? -1 : 1));
    }
    const debut = Number(url.searchParams.get('offset') || 0);
    const limite = url.searchParams.get('limit');
    triees = triees.slice(debut, limite ? debut + Number(limite) : undefined);
    return Promise.resolve(new Response(JSON.stringify(projeter(triees, url.searchParams)), { status: 200 }));
  }
  if (methode === 'POST') {
    const corps = JSON.parse(String(init.body));
    const inserees = (Array.isArray(corps) ? corps : [corps]).map((l: Ligne) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...l }));
    if (table === 'geocachettes_objets_etapes') {
      for (const l of inserees) {
        if (l.recompense && db[table].some((t) => t.recompense && t.objet_id === l.objet_id && t.geocachette_id === l.geocachette_id && t.user_id === l.user_id)) {
          return Promise.resolve(new Response('{"code":"23505"}', { status: 409 }));
        }
      }
    }
    if (table === 'geocachettes_trouvailles') {
      for (const l of inserees) {
        if (db[table].some((t) => t.geocachette_id === l.geocachette_id && t.user_id === l.user_id)) {
          return Promise.resolve(new Response('{"code":"23505"}', { status: 409 }));
        }
      }
    }
    (db[table] ??= []).push(...inserees);
    return Promise.resolve(new Response(JSON.stringify(inserees), { status: 201 }));
  }
  if (methode === 'PATCH') {
    const corps = JSON.parse(String(init.body));
    for (const l of lignes) Object.assign(l, corps);
    return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
  }
  if (methode === 'DELETE') {
    db[table] = (db[table] || []).filter((l) => !lignes.includes(l));
    return Promise.resolve(new Response(null, { status: 204 }));
  }
  return Promise.reject(new Error('méthode non gérée : ' + methode));
}

const CTX: any = { waitUntil: (p: Promise<any>) => { taches.push(p); }, passThroughOnException: () => {} };

async function jeton(user_id: string) {
  const u = db.users.find((x) => x.id === user_id)!;
  return sign({ user_id, commune_id: u.commune_id, role: u.role, exp: Math.floor(Date.now() / 1000) + 600 }, ENV.JWT_SECRET);
}
async function appeler(app: any, user_id: string, chemin: string, methode = 'GET', corps?: any) {
  const res = await app.request(chemin, {
    method: methode,
    headers: { Cookie: `agora_access=${await jeton(user_id)}`, 'Content-Type': 'application/json' },
    ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
  }, ENV, CTX);
  await Promise.all(taches);
  return res;
}
const chezMoi = (user_id: string, chemin: string, methode?: string, corps?: any) => appeler(geocachettes, user_id, chemin, methode, corps);
const ailleurs = (user_id: string, chemin: string, methode?: string, corps?: any) => appeler(jeuxAilleurs, user_id, chemin, methode, corps);

const NOUVELLE = {
  nom: 'La cabane du garde', histoire: 'Le garde-chasse y dormait.', indice: 'Derrière le banc', taille: 'petite', difficulte: 2,
  en_famille: true, accessible: false, courte: true, badge_emoji: '🦊', lat: 49.2, lng: 1.2, precision_metres: 6, engagement: true,
};

beforeEach(() => { reinitialiser(); vi.stubGlobal('fetch', fetchFake); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('code et dessin du badge', () => {
  it('lit le code tapé à la main ou dans l’adresse du QR', () => {
    expect(codeSchema.parse(' lav 234 ')).toBe('LAV234');
    expect(codeSchema.parse('https://plateforme-agora.fr/fay/jouer?cachette=lav234')).toBe('LAV234');
    expect(codeSchema.safeParse('LAV23O').success).toBe(false); // O exclu (confusion avec 0)
  });
  it('accepte un seul dessin, drapeaux compris', () => {
    for (const ok of ['🦊', '🇫🇷', '🏳️‍🌈', '🏴‍☠️', '⛪']) expect(emojiBadgeSchema.safeParse(ok).success, ok).toBe(true);
    for (const ko of ['🦊🦊', 'A', 'ab', '']) expect(emojiBadgeSchema.safeParse(ko).success, ko).toBe(false);
  });
});

describe('créer une géocachette', () => {
  it('habitant en espace officiel : en attente de la mairie, avec un code d’étiquette', async () => {
    const res = await chezMoi('jean', '/', 'POST', NOUVELLE);
    expect(res.status).toBe(201);
    const d = await res.json();
    expect(d).toMatchObject({ statut: 'en_attente', validation: 'mairie' });
    const ligne = db.geocachettes.find((g) => g.id === d.id)!;
    expect(ligne.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(ligne.commune_id).toBe('c-tourly');
    expect(ligne.engagement_le).toBeTruthy();
    expect(JSON.stringify(d)).not.toContain(ligne.code);
  });

  it('notifications : la mairie (superadmin compris) à l’envoi, l’habitant à la décision', async () => {
    db.users.push({ id: 'leandre', commune_id: 'c-tourly', prenom: 'Léandre', nom: 'S', role: 'superadmin', xp: 0 });
    const d = await (await chezMoi('jean', '/', 'POST', NOUVELLE)).json();
    expect(destinatairesPush.join(' ')).toContain('leandre');
    destinatairesPush = [];
    expect((await chezMoi('leandre', `/${d.id}/decision`, 'PATCH', { decision: 'publier' })).status).toBe(200);
    expect(destinatairesPush[0]).toBe('in.(jean)');
  });

  it('espace citoyen (sans mairie équipée) : validée par Plateforme-Agora', async () => {
    const d = await (await chezMoi('lea', '/', 'POST', NOUVELLE)).json();
    expect(d).toMatchObject({ statut: 'en_attente', validation: 'plateforme' });
  });

  it('la mairie publie d’emblée', async () => {
    const d = await (await chezMoi('maire-tourly', '/', 'POST', NOUVELLE)).json();
    expect(d.statut).toBe('active');
  });

  it('refuse sans engagement, trop près d’une autre, ou au-delà de 3 en attente', async () => {
    expect((await chezMoi('jean', '/', 'POST', { ...NOUVELLE, engagement: false })).status).toBe(400);
    expect((await chezMoi('jean', '/', 'POST', { ...NOUVELLE, lat: 49.1002, lng: 1.1 })).status).toBe(409); // 22 m du moulin
    for (let i = 0; i < 3; i++) {
      expect((await chezMoi('jean', '/', 'POST', { ...NOUVELLE, lat: 49.2 + i * 0.01 })).status).toBe(201);
    }
    expect((await chezMoi('jean', '/', 'POST', { ...NOUVELLE, lat: 49.3 })).status).toBe(429);
  });

  it('refuse une photo d’une autre commune', async () => {
    expect((await chezMoi('jean', '/', 'POST', { ...NOUVELLE, photo_r2_key: 'c-fay/geocachettes/x.jpg' })).status).toBe(400);
  });
});

describe('brouillons (migration 140) : au chaud, position relevée sur place, envoi de n’importe où', () => {
  const { lat, lng, engagement: _e, ...TEXTES } = NOUVELLE;
  const RELEVE = { lat: 49.2, lng: 1.2, releve_lat: 49.2, releve_lng: 1.2, precision_metres: 5 };

  it('un brouillon sans position, visible de son seul auteur', async () => {
    const res = await chezMoi('jean', '/', 'POST', { brouillon: true, nom: 'Le vieux pont' });
    expect(res.status).toBe(201);
    const { id, statut } = await res.json();
    expect(statut).toBe('brouillon');
    expect(db.geocachettes.find((g) => g.id === id)).toMatchObject({ statut: 'brouillon', lat: null, engagement_le: null, taille: 'petite', difficulte: 1 });
    const moi = await (await chezMoi('jean', '/')).json();
    expect(moi.mes_cachettes.find((x: any) => x.id === id)).toMatchObject({ statut: 'brouillon', lat: null });
    expect((await chezMoi('jean', `/${id}/brouillon`)).status).toBe(200);
    // Ni la mairie, ni la carte, ni la file de validation.
    expect((await chezMoi('maire-tourly', `/${id}`)).status).toBe(404);
    expect((await chezMoi('maire-tourly', `/${id}/brouillon`)).status).toBe(404);
    expect(JSON.stringify(await (await chezMoi('maire-tourly', '/')).json())).not.toContain(id);
    expect(JSON.stringify(await (await chezMoi('maire-tourly', '/gestion')).json())).not.toContain(id);
    expect((await chezMoi('maire-tourly', `/${id}/etat`, 'PATCH', { action: 'archiver' })).status).toBe(404);
  });

  it('relevé sur place, épingle ajustable de 30 m au plus, puis envoi de chez soi', async () => {
    const { id } = await (await chezMoi('jean', '/', 'POST', { brouillon: true, ...TEXTES })).json();
    // Sur place : le relevé s'enregistre.
    expect((await chezMoi('jean', `/${id}/brouillon`, 'PUT', { ...TEXTES, ...RELEVE })).status).toBe(200);
    // Chez soi : l'épingle bouge de 20 m (accepté), pas de 100 m (refusé, sans nouveau relevé).
    expect((await chezMoi('jean', `/${id}/brouillon`, 'PUT', { ...TEXTES, lat: 49.20018, lng: 1.2 })).status).toBe(200);
    const loin = await chezMoi('jean', `/${id}/brouillon`, 'PUT', { ...TEXTES, lat: 49.2009, lng: 1.2 });
    expect(loin.status).toBe(400);
    expect((await loin.json()).champ).toBe('position');
    expect(db.geocachettes.find((g) => g.id === id)).toMatchObject({ lat: 49.20018, releve_lat: 49.2 });
    // Envoi : l'engagement est exigé, puis la mairie est prévenue et la date est celle de l'envoi.
    expect((await chezMoi('jean', `/${id}/brouillon`, 'PUT', { envoyer: true, ...TEXTES, lat: 49.20018, lng: 1.2 })).status).toBe(400);
    destinatairesPush = [];
    const envoi = await chezMoi('jean', `/${id}/brouillon`, 'PUT', { envoyer: true, ...TEXTES, lat: 49.20018, lng: 1.2, engagement: true });
    expect(envoi.status).toBe(200);
    expect(await envoi.json()).toMatchObject({ statut: 'en_attente', validation: 'mairie' });
    const ligne = db.geocachettes.find((g) => g.id === id)!;
    expect(ligne.engagement_le).toBeTruthy();
    expect(Date.now() - Date.parse(ligne.created_at)).toBeLessThan(60_000);
    expect(destinatairesPush.join(' ')).toContain('maire-tourly');
    // Envoyé : ce n'est plus un brouillon (ni modifiable, ni supprimable par cette porte).
    expect((await chezMoi('jean', `/${id}/brouillon`, 'PUT', { ...TEXTES })).status).toBe(404);
    expect((await chezMoi('jean', `/${id}/brouillon`, 'DELETE')).status).toBe(404);
  });

  it('envoyer sans position est refusé ; 5 brouillons au plus ; suppression', async () => {
    const { id } = await (await chezMoi('jean', '/', 'POST', { brouillon: true, ...TEXTES })).json();
    expect((await chezMoi('jean', `/${id}/brouillon`, 'PUT', { envoyer: true, ...TEXTES, engagement: true })).status).toBe(400);
    for (let i = 0; i < 4; i++) expect((await chezMoi('jean', '/', 'POST', { brouillon: true, nom: `Brouillon ${i}` })).status).toBe(201);
    expect((await chezMoi('jean', '/', 'POST', { brouillon: true, nom: 'Un de trop' })).status).toBe(429);
    expect((await chezMoi('paul', `/${id}/brouillon`, 'DELETE')).status).toBe(404); // jamais le brouillon d'un autre
    expect((await chezMoi('jean', `/${id}/brouillon`, 'DELETE')).status).toBe(200);
    expect(db.geocachettes.find((g) => g.id === id)).toBeUndefined();
  });

  it('création directe sur place : l’épingle reste à 30 m du relevé', async () => {
    const res = await chezMoi('jean', '/', 'POST', { ...NOUVELLE, lat: 49.201, releve_lat: 49.2, releve_lng: 1.2 });
    expect(res.status).toBe(400);
    expect((await chezMoi('jean', '/', 'POST', { ...NOUVELLE, releve_lat: 49.2, releve_lng: 1.2 })).status).toBe(201);
  });

  it('compte supprimé : ses brouillons disparaissent', async () => {
    await chezMoi('jean', '/', 'POST', { brouillon: true, nom: 'Le vieux pont' });
    await anonymiserComptes(ENV, 'c-tourly', ['jean']);
    expect(db.geocachettes.filter((g) => g.user_id === 'jean' && g.statut === 'brouillon')).toEqual([]);
  });
});

describe('dans sa commune', () => {
  it('la carte ne livre jamais le code', async () => {
    db.geocachettes.push(cachette('55555555-5555-4555-8555-555555555555', 'c-fay', 'paul', 'La croix', 'CRO234', 49.6, 1.95));
    const res = await chezMoi('marie', '/');
    expect(res.status).toBe(200);
    const d = await res.json();
    const texte = JSON.stringify(d);
    expect(texte).not.toContain('LAV234');
    expect(texte).not.toContain('CRO234');
    expect(texte).not.toContain('"user_id"');
    expect(d.cachettes.map((c: any) => c.nom).sort()).toEqual(['La croix', 'Le vieux lavoir']);
    expect(d.cachettes.find((c: any) => c.nom === 'Le vieux lavoir').est_moi).toBe(true);
    expect(d.mes_cachettes).toHaveLength(1);
  });

  it('trouver : trop loin puis sur place, une seule fois, points et premier trouveur', async () => {
    const loin = await (await chezMoi('paul', '/trouver', 'POST', { code: 'LAV234', ...LOIN_LAVOIR })).json();
    expect(loin).toMatchObject({ reussi: false, rayon_metres: RAYON_GEOCACHETTE_M });
    expect(db.geocachettes_trouvailles).toHaveLength(0);

    const res = await chezMoi('paul', '/trouver', 'POST', { code: 'lav234', ...SUR_PLACE_LAVOIR });
    const d = await res.json();
    expect(d).toMatchObject({ reussi: true, rang: 1, premier: true, xp_gagne: 30 });
    expect(d.nouveaux_badges).toContain('premier_trouveur');
    expect(db.geocachettes_trouvailles[0]).toMatchObject({ commune_id: 'c-fay', commune_joueur_id: 'c-fay', user_id: 'paul', nom_registre: 'Paul P.' });
    expect(db.geocachettes_trouvailles[0]).not.toHaveProperty('lat'); // position du joueur jamais gardée
    expect(db.users.find((u) => u.id === 'marie')!.xp).toBe(5);       // la personne qui l'a cachée

    expect((await chezMoi('paul', '/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR })).status).toBe(409);
    expect(db.users.find((u) => u.id === 'paul')!.xp).toBe(30);
  });

  it('jamais sa propre cachette', async () => {
    expect((await chezMoi('marie', '/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR })).status).toBe(400);
  });

  it('une boîte d’un autre village renvoie vers la bonne porte, sans rien valider', async () => {
    const res = await chezMoi('jean', '/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR });
    expect(res.status).toBe(409);
    expect((await res.json()).autre_commune).toBe('fay');
    expect(db.geocachettes_trouvailles).toHaveLength(0);
  });

  it('fiche : registre avec le nom choisi par chacun, sans le code', async () => {
    await chezMoi('paul', '/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR });
    const d = await (await chezMoi('paul', `/${LAVOIR}`)).json();
    expect(d.cachee_par).toBe('Marie M.');
    expect(d.registre.total).toBe(1);
    expect(d.registre.derniers[0]).toMatchObject({ nom: 'Paul P.', moi: true });
    expect(d.peut_imprimer).toBe(false);
    expect(JSON.stringify(d)).not.toContain('LAV234');
  });

  it('étiquette : seulement pour l’auteur ou la mairie', async () => {
    expect((await chezMoi('paul', `/${LAVOIR}/etiquette`)).status).toBe(403);
    const d = await (await chezMoi('marie', `/${LAVOIR}/etiquette`)).json();
    expect(d.code).toBe('LAV234');
    expect(d.adresse).toBe('https://plateforme-agora.fr/fay/jouer?cachette=LAV234');
    expect(d.qr_svg).toContain('<svg');
  });

  it('signaler « inadaptée » masque aussitôt ; « disparue » ×3 met en pause', async () => {
    expect((await chezMoi('paul', `/${LAVOIR}/signaler`, 'POST', { type: 'inadaptee' })).status).toBe(200);
    expect(db.geocachettes.find((g) => g.id === LAVOIR)!.statut).toBe('masquee');

    db.geocachettes.find((g) => g.id === LAVOIR)!.statut = 'active';
    db.geocachettes_signalements = [];
    db.geocachettes_signalements.push(
      { id: 'a', geocachette_id: LAVOIR, user_id: 'v1', type: 'disparue', commune_id: 'c-fay' },
      { id: 'b', geocachette_id: LAVOIR, user_id: 'v2', type: 'disparue', commune_id: 'c-fay' },
    );
    const d = await (await chezMoi('paul', `/${LAVOIR}/signaler`, 'POST', { type: 'disparue' })).json();
    expect(d.statut).toBe('pause');
    // L'auteur l'a vérifiée : il la remet en ligne, les signalements repartent de zéro.
    expect((await chezMoi('marie', `/${LAVOIR}/etat`, 'PATCH', { action: 'remettre' })).status).toBe(200);
    expect(db.geocachettes.find((g) => g.id === LAVOIR)!.statut).toBe('active');
    expect(db.geocachettes_signalements).toHaveLength(0);
  });

  it('l’auteur ne rétablit pas une cachette masquée ; la mairie décide avec un motif', async () => {
    db.geocachettes.find((g) => g.id === LAVOIR)!.statut = 'masquee';
    expect((await chezMoi('marie', `/${LAVOIR}/etat`, 'PATCH', { action: 'remettre' })).status).toBe(403);

    const id = (await (await chezMoi('jean', '/', 'POST', NOUVELLE)).json()).id;
    expect((await chezMoi('jean', `/${id}/decision`, 'PATCH', { decision: 'publier' })).status).toBe(403);
    expect((await chezMoi('maire-tourly', `/${id}/decision`, 'PATCH', { decision: 'refuser' })).status).toBe(400);
    expect((await chezMoi('maire-tourly', `/${id}/decision`, 'PATCH', { decision: 'refuser', motif: 'lieu' })).status).toBe(200);
    const mes = (await (await chezMoi('jean', '/')).json()).mes_cachettes;
    expect(mes.find((m: any) => m.id === id)).toMatchObject({ statut: 'refusee', motif_refus: 'Lieu privé, dangereux ou fragile' });
  });
});

describe('dans un autre village (exception règle 2) et Explorateurs', () => {
  it('autour de soi : seulement les cachettes actives des communes visitables, sans code', async () => {
    const res = await ailleurs('jean', `/geocachettes?lat=49.5&lng=1.9`);
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.cachettes.map((c: any) => c.nom)).toEqual(['Le vieux lavoir']); // ni démo, ni module coupé, ni chez soi
    expect(d.cachettes[0]).toMatchObject({ commune_nom: 'Fay-les-Étangs', commune_slug: 'fay', distance_metres: 0 });
    expect(JSON.stringify(d)).not.toContain('LAV234');
  });

  it('trouver ailleurs : enregistré chez la commune visitée, points sur le compte du joueur', async () => {
    const d = await (await ailleurs('jean', '/geocachettes/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR })).json();
    expect(d).toMatchObject({ reussi: true, xp_gagne: 30 });
    expect(d.cachette.commune_nom).toBe('Fay-les-Étangs');
    expect(db.geocachettes_trouvailles[0]).toMatchObject({ commune_id: 'c-fay', commune_joueur_id: 'c-tourly', nom_registre: 'Jean D.' });
    expect(db.users.find((u) => u.id === 'jean')!.xp).toBe(30);
  });

  it('un Explorateur trouve partout ; sa propre commune passe par la porte normale', async () => {
    expect((await (await ailleurs('touriste', '/geocachettes/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR })).json()).reussi).toBe(true);
    expect(db.users.find((u) => u.id === 'touriste')!.xp).toBe(30);
    expect((await ailleurs('marie', '/geocachettes/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR })).status).toBe(409);
    // Commune au module coupé : même réponse qu'un code inconnu.
    expect((await ailleurs('jean', '/geocachettes/trouver', 'POST', { code: 'FER234', lat: 49.51, lng: 1.91 })).status).toBe(404);
  });

  it('signaler depuis ailleurs : seulement après un jeu réussi', async () => {
    expect((await ailleurs('touriste', `/geocachettes/${LAVOIR}/signaler`, 'POST', { type: 'inadaptee' })).status).toBe(403);
    expect(db.geocachettes.find((g) => g.id === LAVOIR)!.statut).toBe('active');
    db.geocachettes_trouvailles.push({ id: 't', geocachette_id: MOULIN, user_id: 'touriste', commune_id: 'c-tourly' });
    expect((await ailleurs('touriste', `/geocachettes/${LAVOIR}/signaler`, 'POST', { type: 'inadaptee' })).status).toBe(200);
    expect(db.geocachettes.find((g) => g.id === LAVOIR)!.statut).toBe('masquee');
  });

  it('changer son nom ou passer « anonyme » s’applique aussi au registre et aux trajets passés', async () => {
    await ailleurs('jean', '/geocachettes/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR });
    db.geocachettes_objets_etapes = [
      { id: 'e1', commune_id: 'c-fay', objet_id: 'o', geocachette_id: LAVOIR, user_id: 'jean', commune_joueur_id: 'c-tourly', nom_porteur: 'Jean D.' },
      { id: 'e2', commune_id: 'c-fay', objet_id: 'o', geocachette_id: LAVOIR, user_id: 'marie', commune_joueur_id: 'c-fay', nom_porteur: 'Marie M.' },
    ];
    expect(db.geocachettes_trouvailles[0].nom_registre).toBe('Jean D.');
    expect((await appeler(profil, 'jean', '/affichage-nom', 'PUT', { affichage_nom: 'anonyme' })).status).toBe(200);
    expect(db.geocachettes_trouvailles[0].nom_registre).toBe('Anonyme');
    expect(db.geocachettes_objets_etapes.map((e: any) => e.nom_porteur)).toEqual(['Anonyme', 'Marie M.']); // jamais les lignes des autres
    expect((await appeler(profil, 'jean', '/affichage-nom', 'PUT', { affichage_nom: 'initiale' })).status).toBe(200);
    expect((await appeler(profil, 'jean', '/identite', 'PUT', { prenom: 'Jeannot', nom: 'Lapin' })).status).toBe(200);
    expect(db.geocachettes_trouvailles[0].nom_registre).toBe('Jeannot L.');
    expect(db.geocachettes_objets_etapes[0].nom_porteur).toBe('Jeannot L.');
  });

  it('fiche d’ailleurs sans le code ni l’identifiant de l’auteur ; ma collection', async () => {
    await ailleurs('touriste', '/geocachettes/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR });
    const fiche = await (await ailleurs('touriste', `/geocachettes/fiche/${LAVOIR}`)).json();
    expect(fiche).toMatchObject({ nom: 'Le vieux lavoir', deja_trouvee: true, commune_nom: 'Fay-les-Étangs' });
    expect(JSON.stringify(fiche)).not.toContain('LAV234');
    expect(JSON.stringify(fiche)).not.toContain('marie');
    const col = await (await ailleurs('touriste', '/geocachettes/ma-collection')).json();
    expect(col.collection).toEqual([expect.objectContaining({ nom: 'Le vieux lavoir', badge_emoji: '🧺', commune_nom: 'Fay-les-Étangs', premier: true })]);
  });
});

describe('Plateforme-Agora (backoffice) et RGPD', () => {
  async function bo(chemin: string, methode = 'GET', corps?: any) {
    const j = await sign({ staff_id: 's1', scope: 'backoffice', exp: Math.floor(Date.now() / 1000) + 600 }, ENV.JWT_SECRET);
    const res = await geocachettesBackoffice.request(chemin, {
      method: methode, headers: { Cookie: `agora_bo=${j}`, 'Content-Type': 'application/json' },
      ...(corps !== undefined ? { body: JSON.stringify(corps) } : {}),
    }, ENV, CTX);
    await Promise.all(taches);
    return res;
  }

  it('objets voyageurs signalés : seulement ceux des espaces citoyens, sans le nom de leur créateur', async () => {
    const ligne = (id: string, commune_id: string, user_id: string, nom: string) => ({
      id, commune_id, user_id, nom, mission: null, emoji: '🦊', code: 'OBJ' + id.slice(0, 3).toUpperCase(), statut: 'masque',
      geocachette_id: null, porteur_id: user_id, distance_metres: 0, nb_depots: 0, created_at: '2026-12-10T10:00:00Z', updated_at: '2026-12-10T10:00:00Z',
    });
    const citoyen = '88888888-8888-4888-8888-888888888888';
    db.geocachettes_objets.push(ligne(citoyen, 'c-libre', 'lea', 'La toupie'), ligne('99999999-9999-4999-8999-999999999999', 'c-fay', 'paul', 'Le renard'));
    db.communes.find((cm) => cm.id === 'c-fay')!.espace_officiel = true;
    db.geocachettes_objets_signalements.push({ id: 's', commune_id: 'c-libre', objet_id: citoyen, user_id: 'jean', commune_joueur_id: 'c-tourly' });
    const liste = await (await bo('/')).json();
    expect(liste.objets).toEqual([expect.objectContaining({ id: citoyen, nom: 'La toupie', signalements: 1, commune: expect.objectContaining({ nom: 'Librecourt' }) })]);
    expect(JSON.stringify(liste.objets)).not.toMatch(/Léa|cree_par/);
    expect((await bo('/objets/99999999-9999-4999-8999-999999999999/etat', 'PATCH', { action: 'remettre' })).status).toBe(404);
    expect((await bo(`/objets/${citoyen}/etat`, 'PATCH', { action: 'remettre' })).status).toBe(200);
    expect(db.geocachettes_objets.find((o) => o.id === citoyen)!.statut).toBe('dans_sac');
  });

  it('ne voit que les cachettes des espaces citoyens, et les publie', async () => {
    await chezMoi('jean', '/', 'POST', NOUVELLE);                                   // validation mairie
    const id = (await (await chezMoi('lea', '/', 'POST', NOUVELLE)).json()).id;   // validation plateforme
    const liste = await (await bo('/')).json();
    expect(liste.cachettes.map((c: any) => c.id)).toEqual([id]);
    expect(liste.cachettes[0].commune.nom).toBe('Librecourt');
    expect(JSON.stringify(liste)).not.toContain('Léa');
    expect((await bo(`/${id}/decision`, 'PATCH', { decision: 'publier' })).status).toBe(200);
    expect(db.geocachettes.find((g) => g.id === id)!.statut).toBe('active');
  });

  it('un compte supprimé disparaît du registre', async () => {
    await chezMoi('paul', '/trouver', 'POST', { code: 'LAV234', ...SUR_PLACE_LAVOIR });
    await anonymiserComptes(ENV, 'c-fay', ['paul']);
    expect(db.geocachettes_trouvailles[0].nom_registre).toBe('Compte supprimé');
  });
});

describe('statistiques (lot 3) : des nombres, jamais un nom', () => {
  const ilYa = (jours: number) => new Date(Date.now() - jours * 86_400_000).toISOString();
  const CROIX = '55555555-5555-4555-8555-555555555555';
  const trouvaille = (geocachette_id: string, user_id: string, commune_joueur_id: string, jours: number) =>
    db.geocachettes_trouvailles.push({ id: crypto.randomUUID(), commune_id: 'c-fay', geocachette_id, user_id, commune_joueur_id, nom_registre: `Nom ${user_id}`, premier: false, created_at: ilYa(jours) });

  beforeEach(() => {
    db.users.push({ id: 'maire-fay', commune_id: 'c-fay', prenom: 'Fanny', nom: 'Maire', role: 'maire', xp: 0 });
    db.geocachettes[0].created_at = ilYa(200);
    db.geocachettes.push({ ...cachette(CROIX, 'c-fay', 'paul', 'La croix', 'CRO234', 49.6, 1.95), created_at: ilYa(120) });
    db.geocachettes.push({ ...cachette('66666666-6666-4666-8666-666666666666', 'c-fay', 'paul', 'Le puits', 'PUI234', 49.7, 1.96), created_at: ilYa(10) });
    db.geocachettes.push({ ...cachette('77777777-7777-4777-8777-777777777777', 'c-fay', 'paul', 'La grange', 'GRA234', 49.8, 1.97), statut: 'en_attente' });
    trouvaille(LAVOIR, 'paul', 'c-fay', 3);       // habitant
    trouvaille(LAVOIR, 'jean', 'c-tourly', 20);   // autre village
    trouvaille(LAVOIR, 'touriste', 'c-explo', 45); // de passage
    trouvaille(LAVOIR, 'ancien', 'c-fay', 400);    // hors fenêtre, compte quand même dans les totaux
    trouvaille(CROIX, 'jean', 'c-tourly', 90);     // la croix : plus rien depuis 90 jours
  });

  it('les mois de la fenêtre sont ceux de Paris, le mois en cours compris', () => {
    const mois = derniersMois(new Date('2026-12-31T23:30:00Z')); // déjà le 1er janvier à Paris
    expect(mois).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
    expect(moisParis('2026-06-30T22:30:00Z')).toBe('2026-07');
  });

  it('la mairie : totaux, origines, plus trouvées et boîtes à vérifier', async () => {
    const res = await chezMoi('maire-fay', '/stats');
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.cachettes).toMatchObject({ active: 3, en_attente: 1 });
    expect(d.trouvailles).toEqual({ total: 5, trente_jours: 2, trente_jours_avant: 1 });
    expect(d.joueurs).toEqual({ habitants: 1, visiteurs: 1, explorateurs: 1 }); // jean compté une fois
    expect(d.par_mois).toHaveLength(6);
    expect(d.par_mois.reduce((n: number, m: any) => n + m.nb, 0)).toBe(4);
    expect(d.plus_trouvees[0]).toMatchObject({ nom: 'Le vieux lavoir', nb: 3 });
    // La croix : rien depuis 90 jours. Le puits : en ligne depuis 10 jours seulement, pas encore à vérifier.
    expect(d.a_verifier.map((x: any) => x.nom)).toEqual(['La croix']);
    expect(d.a_verifier[0].derniere).toBeTruthy();
    const texte = JSON.stringify(d);
    for (const interdit of ['Nom paul', 'Nom jean', 'paul', 'jean', 'touriste', 'LAV234', 'c-tourly', 'user_id']) expect(texte).not.toContain(interdit);
  });

  it('les chiffres du village sont réservés à la mairie', async () => {
    expect((await chezMoi('paul', '/stats')).status).toBe(403);
  });

  it('la personne qui l’a cachée voit les statistiques de sa boîte, pas les autres joueurs', async () => {
    const d = await (await chezMoi('marie', `/${LAVOIR}`)).json();
    expect(d.stats).toMatchObject({ total: 4, trente_jours: 2, origines: { habitants: 2, visiteurs: 1, explorateurs: 1 } });
    expect(d.stats.par_mois).toHaveLength(6);
    expect(d.stats.derniere).toBe(db.geocachettes_trouvailles[0].created_at);
    expect(JSON.stringify(d.stats)).not.toContain('c-tourly');

    expect((await (await chezMoi('paul', `/${LAVOIR}`)).json()).stats).toBeUndefined();
    expect((await (await chezMoi('maire-fay', `/${LAVOIR}`)).json()).stats.total).toBe(4);
  });

  it('pas de statistiques tant que la boîte attend sa validation', async () => {
    expect((await (await chezMoi('paul', '/77777777-7777-4777-8777-777777777777')).json()).stats).toBeUndefined();
  });
});

describe('objets voyageurs (lot 4, exception règle 2 étendue le 2026-12-15)', () => {
  const SUR_PLACE_MOULIN = { lat: 49.1002, lng: 1.1 };
  const objet = () => db.geocachettes_objets[0];
  const creer = async (qui = 'paul', nom = 'Le petit renard') => (await chezMoi(qui, '/objets', 'POST', { nom, mission: 'Je veux voir la mer', emoji: '🦊' })).json();
  const deposerChezMoi = (qui: string, id: string, code: string, pos: any) => chezMoi(qui, `/objets/${id}/deposer`, 'POST', { code, ...pos });
  const deposerAilleurs = (qui: string, id: string, code: string, pos: any) => ailleurs(qui, `/geocachettes/objets/${id}/deposer`, 'POST', { code, ...pos });
  const prendreChezMoi = (qui: string, pos: any) => chezMoi(qui, '/objets/prendre', 'POST', { code: objet().code, ...pos });
  const prendreAilleurs = (qui: string, pos: any, code = objet().code) => ailleurs(qui, '/geocachettes/objets/prendre', 'POST', { code: `https://plateforme-agora.fr/fay/jouer?objet=${code}`, ...pos });

  beforeEach(() => {
    db.users.push({ id: 'maire-fay', commune_id: 'c-fay', prenom: 'Fanny', nom: 'Maire', role: 'maire', xp: 0 });
    db.geocachettes.find((g) => g.id === MOULIN)!.code = 'MLN234'; // « MOU234 » : le O n'existe pas sur les étiquettes
  });

  it('créer : l’objet naît dans le sac, sans jamais livrer son code ; étiquette pour son créateur seul', async () => {
    const d = await creer();
    expect(d.objet).toMatchObject({ nom: 'Le petit renard', statut: 'dans_sac', est_createur: true, est_porteur: true });
    expect(objet()).toMatchObject({ commune_id: 'c-fay', user_id: 'paul', porteur_id: 'paul', statut: 'dans_sac' });
    expect(JSON.stringify(d)).not.toContain(objet().code);
    expect((await chezMoi('marie', `/objets/${d.objet.id}/etiquette`)).status).toBe(403);
    const e = await (await chezMoi('paul', `/objets/${d.objet.id}/etiquette`)).json();
    expect(e.adresse).toBe(`https://plateforme-agora.fr/fay/jouer?objet=${objet().code}`);
    expect(e.qr_svg).toContain('<svg');
    const accueil = await (await chezMoi('paul', '/')).json();
    expect(accueil.sac.map((o: any) => o.nom)).toEqual(['Le petit renard']);
    expect(accueil.mes_objets[0].lieu).toMatchObject({ type: 'sac', moi: true });
  });

  it('départ dans son village, sur place, sans points', async () => {
    const { objet: o } = await creer();
    expect((await deposerAilleurs('paul', o.id, 'MLN234', SUR_PLACE_MOULIN)).status).toBe(409); // Tourly : pas son village
    expect((await (await deposerChezMoi('paul', o.id, 'LAV234', LOIN_LAVOIR)).json()).reussi).toBe(false);
    const d = await (await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR)).json();
    expect(d).toMatchObject({ reussi: true, depart: true, xp_gagne: 0, nb_depots: 1 });
    expect(objet()).toMatchObject({ statut: 'dans_cachette', geocachette_id: LAVOIR, porteur_id: null });
    expect(db.geocachettes_objets_etapes[0]).toMatchObject({ depart: true, nom_porteur: 'Paul P.', nom_cachette: 'Le vieux lavoir', commune_nom: 'Fay-les-Étangs', recompense: false });
    const fiche = await (await chezMoi('marie', `/${LAVOIR}`)).json();
    expect(fiche.objets).toEqual([{ id: o.id, nom: 'Le petit renard', emoji: '🦊', mission: 'Je veux voir la mer' }]);
  });

  it('voyage entre villages : prendre et déposer ailleurs, points une fois par objet, cachette et joueur', async () => {
    const { objet: o } = await creer();
    await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR);

    // Jean (Tourly) frappe chez lui : renvoyé vers Fay ; puis le prend sur place, en passant par « ailleurs ».
    expect((await (await prendreChezMoi('jean', SUR_PLACE_LAVOIR)).json()).autre_commune).toBe('fay');
    expect((await (await prendreAilleurs('jean', LOIN_LAVOIR)).json()).reussi).toBe(false);
    const pris = await (await prendreAilleurs('jean', SUR_PLACE_LAVOIR)).json();
    expect(pris).toMatchObject({ reussi: true, retrouve: false });
    expect(objet()).toMatchObject({ statut: 'dans_sac', porteur_id: 'jean', porteur_commune_id: 'c-tourly' });
    expect((await prendreAilleurs('touriste', SUR_PLACE_LAVOIR)).status).toBe(409); // déjà dans un sac

    // Déposé dans le moulin, chez Jean : +10 XP pour lui, +3 pour Paul qui l'a créé.
    const d = await (await deposerChezMoi('jean', o.id, 'MLN234', SUR_PLACE_MOULIN)).json();
    expect(d).toMatchObject({ reussi: true, depart: false, xp_gagne: 10, nb_depots: 2 });
    expect(d.distance_etape_metres).toBeGreaterThan(60_000);
    expect(db.users.find((u) => u.id === 'jean')!.xp).toBe(10);
    expect(db.users.find((u) => u.id === 'paul')!.xp).toBe(3);

    // Il ne repart pas dans la boîte d'où il sort ; reposé ailleurs puis revenu : plus de points au moulin.
    await prendreChezMoi('jean', SUR_PLACE_MOULIN);
    expect((await deposerChezMoi('jean', o.id, 'MLN234', SUR_PLACE_MOULIN)).status).toBe(409);
    expect((await (await deposerAilleurs('jean', o.id, 'LAV234', SUR_PLACE_LAVOIR)).json()).xp_gagne).toBe(10);
    await prendreAilleurs('jean', SUR_PLACE_LAVOIR);
    expect((await (await deposerChezMoi('jean', o.id, 'MLN234', SUR_PLACE_MOULIN)).json()).xp_gagne).toBe(0);
    expect(db.users.find((u) => u.id === 'jean')!.xp).toBe(20);

    // Plus de 100 km parcourus : badge « Grand voyage » pour Paul.
    expect(Number(objet().distance_metres)).toBeGreaterThan(100_000);
    expect(db.badges_obtenus.some((b) => b.user_id === 'paul' && b.cle_badge === 'grand_voyage')).toBe(true);

    // La fiche vue d'ailleurs : le trajet, les noms choisis, jamais un code ni un identifiant de compte.
    const fiche = await (await ailleurs('touriste', `/geocachettes/objets/${o.id}`)).json();
    expect(fiche.trajet.map((e: any) => e.cachette)).toEqual(['Le vieux lavoir', 'Le moulin', 'Le vieux lavoir', 'Le moulin']);
    expect(fiche.trajet[0]).toMatchObject({ depart: true, nom: 'Paul P.' });
    expect(fiche.lieu).toMatchObject({ type: 'cachette', nom: 'Le moulin', commune_nom: 'Tourly' });
    expect(fiche.cree_par).toBe('Paul P.');
    const texte = JSON.stringify(fiche);
    for (const interdit of [objet().code, '"paul"', '"jean"', 'LAV234', 'MLN234', 'user_id', 'porteur_id']) expect(texte).not.toContain(interdit);
    expect(fiche.trajet[1].lat).toBe(49.1); // arrondi à ~100 m
  });

  it('un sac porte 3 objets au plus', async () => {
    const { objet: o } = await creer();
    await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR);
    for (const n of ['un', 'deux', 'trois']) {
      db.geocachettes_objets.push({ id: crypto.randomUUID(), commune_id: 'c-tourly', user_id: 'x', nom: `Objet ${n}`, emoji: '🦊', code: 'ABC23' + n.length, statut: 'dans_sac', porteur_id: 'jean', distance_metres: 0, nb_depots: 1 });
    }
    const res = await prendreAilleurs('jean', SUR_PLACE_LAVOIR);
    expect(res.status).toBe(409);
    expect((await res.json()).erreur).toMatch(/sac est plein/);
    expect(objet().statut).toBe('dans_cachette');
  });

  it('un Explorateur le porte et le dépose, sans en créer ici', async () => {
    const { objet: o } = await creer();
    await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR);
    expect((await (await prendreAilleurs('touriste', SUR_PLACE_LAVOIR)).json()).reussi).toBe(true);
    const sac = await (await ailleurs('touriste', '/geocachettes/objets')).json();
    expect(sac.sac.map((x: any) => x.nom)).toEqual(['Le petit renard']);
    const d = await (await deposerAilleurs('touriste', o.id, 'MLN234', SUR_PLACE_MOULIN)).json();
    expect(d).toMatchObject({ reussi: true, xp_gagne: 10 });
    expect(db.geocachettes_objets_etapes[1]).toMatchObject({ commune_id: 'c-tourly', commune_joueur_id: 'c-explo', nom_porteur: 'Tom T.' });
  });

  it('supprimer : seulement par son créateur et tant qu’il n’a jamais voyagé, sinon archiver', async () => {
    const { objet: o } = await creer();
    objet().nb_depots = 0; // défaut de la colonne (migration 139)
    expect((await (await chezMoi('paul', `/objets/${o.id}`)).json()).peut_supprimer).toBe(true);
    expect((await chezMoi('marie', `/objets/${o.id}`, 'DELETE')).status).toBe(403);       // pas le sien
    expect((await chezMoi('maire-fay', `/objets/${o.id}`, 'DELETE')).status).toBe(403);   // la mairie archive, ne supprime pas
    expect((await chezMoi('jean', `/objets/${o.id}`, 'DELETE')).status).toBe(404);        // autre commune

    // Une fois déposé (départ), il a un trajet : plus de suppression.
    await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR);
    expect((await (await chezMoi('paul', `/objets/${o.id}`)).json()).peut_supprimer).toBe(false);
    expect((await chezMoi('paul', `/objets/${o.id}`, 'DELETE')).status).toBe(409);
    expect(db.geocachettes_objets).toHaveLength(1);
    expect(db.geocachettes_objets_etapes).toHaveLength(1);

    // Un second objet, jamais déposé : effacé pour de bon, et sa place libérée.
    const { objet: o2 } = await creer('paul', 'Le galet peint');
    db.geocachettes_objets.find((x) => x.id === o2.id)!.nb_depots = 0;
    expect((await chezMoi('paul', `/objets/${o2.id}`, 'DELETE')).status).toBe(200);
    expect(db.geocachettes_objets.map((x) => x.id)).toEqual([o.id]);
    expect((await chezMoi('paul', `/objets/${o2.id}`)).status).toBe(404);
  });

  it('signalé : masqué aussitôt, revu par la mairie de son créateur', async () => {
    const { objet: o } = await creer();
    await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR);
    expect((await chezMoi('marie', `/objets/${o.id}/signaler`, 'POST')).status).toBe(200);
    expect(objet().statut).toBe('masque');
    expect((await (await chezMoi('marie', `/${LAVOIR}`)).json()).objets).toEqual([]);
    expect((await chezMoi('marie', `/objets/${o.id}`)).status).toBe(404);
    expect((await prendreAilleurs('jean', SUR_PLACE_LAVOIR)).status).toBe(404);
    const gestion = await (await chezMoi('maire-fay', '/gestion')).json();
    expect(gestion.objets).toEqual([expect.objectContaining({ nom: 'Le petit renard', cree_par: 'Paul P.', signalements: 1 })]);
    expect((await chezMoi('marie', `/objets/${o.id}/etat`, 'PATCH', { action: 'remettre' })).status).toBe(403);
    expect((await chezMoi('maire-fay', `/objets/${o.id}/etat`, 'PATCH', { action: 'remettre' })).status).toBe(200);
    expect(objet()).toMatchObject({ statut: 'dans_cachette', geocachette_id: LAVOIR });
  });

  it('perdu puis retrouvé : celui qui a l’étiquette en main le reprend', async () => {
    const { objet: o } = await creer();
    await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR);
    expect((await chezMoi('marie', `/objets/${o.id}/etat`, 'PATCH', { action: 'perdu' })).status).toBe(403);
    expect((await chezMoi('paul', `/objets/${o.id}/etat`, 'PATCH', { action: 'perdu' })).status).toBe(200);
    expect(objet()).toMatchObject({ statut: 'perdu', geocachette_id: null });
    const d = await (await prendreAilleurs('jean', { lat: 45, lng: 3 })).json(); // loin de tout : pas de position exigée
    expect(d).toMatchObject({ reussi: true, retrouve: true });
  });

  it('RGPD : un compte supprimé disparaît des trajets, les objets qu’il portait sont perdus', async () => {
    const { objet: o } = await creer();
    await deposerChezMoi('paul', o.id, 'LAV234', SUR_PLACE_LAVOIR);
    await prendreChezMoi('marie', SUR_PLACE_LAVOIR);
    await anonymiserComptes(ENV, 'c-fay', ['paul', 'marie']);
    expect(db.geocachettes_objets_etapes[0].nom_porteur).toBe('Compte supprimé');
    expect(objet()).toMatchObject({ statut: 'perdu', porteur_id: null });
  });
});
