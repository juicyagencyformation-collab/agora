// worker/test/chasses-brouillon.test.ts
// Brouillon → test → publication des parcours (2026-11-13). Ce qu'on verrouille : une chasse
// créée n'est ni visible ni jouable ni notifiée avant « Publier » ; le mode test n'écrit rien
// (ni progression ni XP — anti-farming) ; un brouillon se restructure librement en gardant les
// qr_token ; la publication refait le contrôle, ne notifie qu'une fois, et « Réactiver » ne la
// contourne pas. Fausse base Supabase pilotée par fetch(), même esprit que jeux-ailleurs.test.ts.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';

const push = vi.hoisted(() => ({ envoyes: [] as string[] }));
vi.mock('../src/lib/push', () => ({
  utilisateursAbonnesA: async () => ['abonne-1'],
  envoyerNotificationAUtilisateurs: async (_e: any, _c: string, _ids: string[], _t: string, corps: string) => { push.envoyes.push(corps); },
}));
const r2 = vi.hoisted(() => ({ effaces: [] as string[] }));
vi.mock('../src/storage', () => ({
  uploaderFichier: async () => 'https://cdn.test/x.jpg',
  deleteObject: async (_e: any, cle: string) => { r2.effaces.push(cle); },
}));

import chasses, { verifierAvantPublication } from '../src/routes/chasses_tresor';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', JWT_SECRET: 'fake-jwt-secret-suffisamment-long', R2_PUBLIC_BASE: 'https://cdn.test' };

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  if (filtre.startsWith('lt.')) return Number(valeur) < Number(filtre.slice(3));
  if (filtre.startsWith('in.(')) return filtre.slice(4, -1).split(',').includes(String(valeur));
  if (filtre === 'not.is.null') return valeur !== null && valeur !== undefined;
  return true;
}
function filtrer(table: Ligne[], params: URLSearchParams) {
  let lignes = [...table];
  for (const [cle, v] of params.entries()) if (!['select', 'order', 'limit', 'offset'].includes(cle)) lignes = lignes.filter((l) => correspond(l[cle], v));
  return lignes;
}
function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';
  const ok = (corps: any, status = 200) => Promise.resolve(new Response(JSON.stringify(corps), { status }));
  if (methode === 'GET') {
    const select = url.searchParams.get('select');
    const lignes = filtrer(db[table] || [], url.searchParams);
    return ok(select ? lignes.map((l) => Object.fromEntries(select.split(',').map((ch) => [ch, l[ch]]))) : lignes);
  }
  if (methode === 'POST') {
    const corps = JSON.parse(String(init.body));
    const inserees = (Array.isArray(corps) ? corps : [corps]).map((l: Ligne) => ({ id: crypto.randomUUID(), ...l }));
    (db[table] ??= []).push(...inserees);
    return ok(inserees, 201);
  }
  if (methode === 'PATCH') {
    const lignes = filtrer(db[table] || [], url.searchParams);
    for (const l of lignes) Object.assign(l, JSON.parse(String(init.body)));
    return ok(lignes);
  }
  if (methode === 'DELETE') {
    const aEffacer = new Set(filtrer(db[table] || [], url.searchParams));
    db[table] = (db[table] || []).filter((l) => !aEffacer.has(l));
    return Promise.resolve(new Response(null, { status: 204 }));
  }
  return Promise.reject(new Error('méthode non gérée : ' + methode));
}

async function requete(chemin: string, init: RequestInit = {}, role = 'admin', user_id = 'maire-1') {
  const jeton = await sign({ user_id, commune_id: 'c-1', role, exp: Math.floor(Date.now() / 1000) + 600 }, ENV.JWT_SECRET);
  const attentes: Promise<any>[] = [];
  const res = await chasses.request(chemin, { ...init, headers: { ...(init.headers as any), Cookie: `agora_access=${jeton}` } }, ENV,
    { waitUntil: (p: Promise<any>) => attentes.push(p), passThroughOnException: () => {} } as any);
  await Promise.all(attentes);
  return res;
}
const envoyer = (methode: string, chemin: string, corps: any, role = 'admin', user_id = 'maire-1') =>
  requete(chemin, { method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }, role, user_id);

const LAT = 50.06;
const etape = (titre: string, lat: number, extra: Ligne = {}) => ({ titre, indice: 'Par là', lat, lng: 1.88, type_contenu: 'texte', contenu: `Texte ${titre}`, ...extra });
const PARCOURS = {
  titre: 'Du clocher au moulin', description: 'Une balade', mode: 'balade', rayon_metres: 40,
  etapes: [etape('Mairie', LAT), etape('Église', LAT + 0.003, { type_contenu: 'enigme', contenu: 'Les États … ?', enigme_reponse: 'généraux' }), etape('Moulin', LAT + 0.01)],
};

async function creerBrouillon() {
  const res = await envoyer('POST', '/', PARCOURS);
  expect(res.status).toBe(201);
  return (await res.json()).chasse_id as string;
}

beforeEach(() => {
  db = {
    chasses_tresor: [{ id: 'ch-publiee', commune_id: 'c-1', titre: 'Ancienne', actif: true, brouillon: false, mode: 'chasse', rayon_metres: 50, created_at: '2026-11-01' }],
    etapes_chasse: [], progressions_chasse: [], users: [{ id: 'maire-1', commune_id: 'c-1', xp: 0 }],
  };
  push.envoyes = [];
  r2.effaces = [];
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('brouillon de parcours', () => {
  it('création = brouillon : invisible des habitants, sans notification, listé pour la mairie', async () => {
    const id = await creerBrouillon();
    expect(push.envoyes).toEqual([]);
    expect(db.chasses_tresor.find((c) => c.id === id)).toMatchObject({ actif: false, brouillon: true });

    const habitant = await (await requete('/', {}, 'citoyen', 'habitant')).json();
    expect(habitant.chasses.map((c: any) => c.id)).toEqual(['ch-publiee']);
    expect(habitant).not.toHaveProperty('brouillons');

    const mairie = await (await requete('/')).json();
    expect(mairie.brouillons.map((c: any) => c.id)).toEqual([id]);
    // Un brouillon n'est pas une archive (sinon « Réactiver » le publierait sans contrôle).
    expect((await (await requete('/?archivees=true')).json()).chasses).toEqual([]);
  });

  it('injouable tant que non publié', async () => {
    const id = await creerBrouillon();
    const premiere = db.etapes_chasse.find((e) => e.chasse_id === id && e.ordre === 0)!;
    const res = await envoyer('POST', '/valider-position', { etape_id: premiere.id, lat: premiere.lat, lng: premiere.lng }, 'citoyen', 'habitant');
    expect(res.status).toBe(404);
    expect(db.progressions_chasse).toEqual([]);
  });

  it('mode test : rejoue découverte et énigme sans rien enregistrer, distance en option', async () => {
    const id = await creerBrouillon();
    const [mairie, eglise] = db.etapes_chasse.filter((e) => e.chasse_id === id).sort((a, b) => a.ordre - b.ordre);

    const decouverte = await (await envoyer('POST', `/${id}/tester`, { etape_id: mairie.id })).json();
    expect(decouverte.contenu_revele).toEqual({ type: 'texte', texte: 'Texte Mairie' });

    const question = await (await envoyer('POST', `/${id}/tester`, { etape_id: eglise.id, lat: LAT, lng: 1.88 })).json();
    expect(question).toMatchObject({ etape_enigme: true, question: 'Les États … ?', dans_la_zone: false, rayon_metres: 40 });
    expect(question.distance_metres).toBeGreaterThan(300);
    expect((await envoyer('POST', `/${id}/tester`, { etape_id: eglise.id, reponse: 'royaux' })).status).toBe(400);
    expect((await envoyer('POST', `/${id}/tester`, { etape_id: eglise.id, reponse: 'GÉNÉRAUX' })).status).toBe(200);

    expect(db.progressions_chasse).toEqual([]);
    expect(db.users[0].xp).toBe(0);
    expect((await envoyer('POST', `/${id}/tester`, { etape_id: mairie.id }, 'citoyen', 'habitant')).status).toBe(403);
  });

  it('modification libre : ajout, retrait, réordre ; les étapes gardées conservent leur QR', async () => {
    const id = await creerBrouillon();
    const [mairie, eglise, moulin] = db.etapes_chasse.filter((e) => e.chasse_id === id).sort((a, b) => a.ordre - b.ordre);
    moulin.photo_r2_key = 'c-1/chasses/moulin.jpg';
    const qrMoulin = moulin.qr_token;

    const res = await envoyer('PUT', `/${id}`, {
      ...PARCOURS, mode: 'chasse',
      etapes: [{ ...etape('Moulin', LAT + 0.01), id: moulin.id }, etape('Pont', LAT + 0.02), { ...etape('Mairie', LAT), id: mairie.id }],
    });
    expect(res.status).toBe(200);
    const apres = db.etapes_chasse.filter((e) => e.chasse_id === id).sort((a, b) => a.ordre - b.ordre);
    expect(apres.map((e) => e.titre)).toEqual(['Moulin', 'Pont', 'Mairie']);
    expect(apres[0].qr_token).toBe(qrMoulin);
    expect(apres.some((e) => e.id === eglise.id)).toBe(false);
    expect(r2.effaces).toEqual(['c-1/chasses/moulin.jpg']); // photo plus envoyée → effacée
    expect(db.chasses_tresor.find((c) => c.id === id)!.mode).toBe('chasse');

    // Une étape d'une autre chasse ne peut pas être « adoptée » par ce brouillon.
    db.etapes_chasse.push({ id: '99999999-9999-4999-8999-999999999999', commune_id: 'c-1', chasse_id: 'ch-publiee', ordre: 0 });
    const intrus = await envoyer('PUT', `/${id}`, { ...PARCOURS, etapes: [{ ...etape('X', LAT), id: '99999999-9999-4999-8999-999999999999' }] });
    expect(intrus.status).toBe(400);
    // Un parcours publié ne se restructure pas.
    expect((await envoyer('PUT', '/ch-publiee', PARCOURS)).status).toBe(404);
  });

  it('publication : contrôle refait, une seule notification, puis jouable', async () => {
    const id = await creerBrouillon();
    db.etapes_chasse.find((e) => e.chasse_id === id && e.ordre === 1)!.enigme_reponse = null;
    const refus = await envoyer('POST', `/${id}/publier`, {});
    expect(refus.status).toBe(400);
    expect((await refus.json()).erreurs).toEqual(['Étape 2 : l’énigme n’a pas de question ou pas de réponse.']);
    expect(push.envoyes).toEqual([]);

    db.etapes_chasse.find((e) => e.chasse_id === id && e.ordre === 1)!.enigme_reponse = 'généraux';
    expect((await envoyer('POST', `/${id}/publier`, {}, 'citoyen', 'habitant')).status).toBe(403);
    expect((await envoyer('POST', `/${id}/publier`, {})).status).toBe(200);
    expect((await envoyer('POST', `/${id}/publier`, {})).status).toBe(404); // double clic
    expect(push.envoyes).toEqual(['Du clocher au moulin']);
    expect(db.chasses_tresor.find((c) => c.id === id)).toMatchObject({ actif: true, brouillon: false });
    expect((await (await requete('/', {}, 'citoyen', 'habitant')).json()).chasses.map((c: any) => c.id)).toContain(id);
  });

  it('« Réactiver » ne publie jamais un brouillon', async () => {
    const id = await creerBrouillon();
    const res = await envoyer('PATCH', `/${id}`, { titre: 'X', actif: true });
    expect(res.status).toBe(400);
    expect(db.chasses_tresor.find((c) => c.id === id)).toMatchObject({ actif: false, brouillon: true });
  });

  it('indice facultatif en balade, obligatoire en chasse', async () => {
    const sansIndice = PARCOURS.etapes.map(({ indice, ...e }) => e);
    expect((await envoyer('POST', '/', { ...PARCOURS, etapes: sansIndice })).status).toBe(201);
    expect(db.etapes_chasse.every((e) => e.indice === '')).toBe(true); // colonne NOT NULL
    expect((await envoyer('POST', '/', { ...PARCOURS, mode: 'chasse', etapes: sansIndice })).status).toBe(400);

    // Correction d'une étape d'une chasse déjà publiée : l'indice reste exigé.
    db.etapes_chasse.push({ id: 'et-pub', commune_id: 'c-1', chasse_id: 'ch-publiee', ordre: 0, photo_r2_key: null });
    const res = await envoyer('PATCH', '/ch-publiee/etapes/et-pub', { titre: 'Lavoir', lat: LAT, lng: 1.88, type_contenu: 'aucun' });
    expect(res.status).toBe(400);
  });
});

describe('verifierAvantPublication', () => {
  const e = (ordre: number, lat: number, extra: Ligne = {}) => ({ ordre, lat, lng: 1.88, type_contenu: 'texte', contenu: 'x', ...extra });

  it('signale deux étapes de balade plus proches que le rayon', () => {
    const { erreurs, avertissements } = verifierAvantPublication(
      { mode: 'balade', rayon_metres: 40, description: 'd' },
      [e(0, 50.0610), e(1, 50.06125), e(2, 50.0700)], // ≈ 28 m puis ≈ 970 m
    );
    expect(erreurs).toEqual([]);
    expect(avertissements).toHaveLength(1);
    expect(avertissements[0]).toMatch(/^Étapes 1 et 2 : 28 m d’écart/);
  });

  it('bloque une énigme sans réponse, une découverte vide ou un parcours sans étape', () => {
    expect(verifierAvantPublication({ mode: 'balade', rayon_metres: 40, description: 'd' }, []).erreurs).toEqual(['Le parcours n’a aucune étape.']);
    const { erreurs } = verifierAvantPublication({ mode: 'balade', rayon_metres: 40, description: 'd' }, [
      e(0, 50.0, { contenu: ' ' }), e(1, 50.1, { type_contenu: 'enigme', contenu: 'Q ?', enigme_reponse: '' }),
    ]);
    expect(erreurs).toEqual(['Étape 1 : la découverte n’a pas de texte.', 'Étape 2 : l’énigme n’a pas de question ou pas de réponse.']);
  });

  it('rappelle les QR à poser (mode chasse) et l’absence de description', () => {
    const { avertissements } = verifierAvantPublication({ mode: 'chasse', rayon_metres: 50, description: '' }, [e(0, 50.0), e(1, 50.1)]);
    expect(avertissements).toEqual([
      'Chasse au trésor : les 2 QR codes doivent être imprimés et posés avant de publier (bouton « Voir les QR codes »).',
      'Pas de description : les joueurs ne savent pas à quoi s’attendre avant de commencer.',
    ]);
  });
});

// Photo de couverture d'un parcours (migration 136, refonte d'Explorer du 2026-12-07) : montrée aux
// habitants, effacée de R2 dès qu'elle ne sert plus, et jamais le fichier d'une autre commune.
describe('photo de couverture', () => {
  const COUV = 'c-1/chasses/couv-1.jpeg';
  const chasse = (id: string) => db.chasses_tresor.find((c) => c.id === id)!;

  it('enregistrée à la création, montrée à la mairie puis aux habitants une fois publié', async () => {
    const res = await envoyer('POST', '/', { ...PARCOURS, couverture_r2_key: COUV });
    expect(res.status).toBe(201);
    const id = (await res.json()).chasse_id;
    expect(chasse(id)).toMatchObject({ couverture_url: `https://cdn.test/${COUV}`, couverture_r2_key: COUV });
    expect((await (await requete('/')).json()).brouillons[0].couverture_url).toBe(`https://cdn.test/${COUV}`);

    expect((await envoyer('POST', `/${id}/publier`, {})).status).toBe(200);
    const habitant = await (await requete('/', {}, 'citoyen', 'habitant')).json();
    const publie = habitant.chasses.find((c: any) => c.id === id);
    expect(publie.couverture_url).toBe(`https://cdn.test/${COUV}`);
    expect(publie).not.toHaveProperty('couverture_r2_key');
  });

  it('refuse la clé d’un fichier d’une autre commune (création, brouillon, parcours publié)', async () => {
    const etrangere = 'c-2/chasses/leur-photo.jpeg';
    expect((await envoyer('POST', '/', { ...PARCOURS, couverture_r2_key: etrangere })).status).toBe(400);
    const id = await creerBrouillon();
    expect((await envoyer('PUT', `/${id}`, { ...PARCOURS, couverture_r2_key: etrangere })).status).toBe(400);
    expect((await envoyer('PATCH', '/ch-publiee', { titre: 'Ancienne', couverture_r2_key: etrangere })).status).toBe(400);
    expect(chasse('ch-publiee').couverture_r2_key).toBeUndefined();
    expect(r2.effaces).toEqual([]);
  });

  it('brouillon : absente = inchangée, remplacée ou retirée = ancienne effacée de R2', async () => {
    const id = (await (await envoyer('POST', '/', { ...PARCOURS, couverture_r2_key: COUV })).json()).chasse_id;
    const etapesActuelles = () => db.etapes_chasse.filter((e) => e.chasse_id === id).map((e) => ({ ...etape(e.titre, e.lat), id: e.id, type_contenu: e.type_contenu, contenu: e.contenu, enigme_reponse: e.enigme_reponse ?? undefined }));

    expect((await envoyer('PUT', `/${id}`, { ...PARCOURS, etapes: etapesActuelles() })).status).toBe(200);
    expect(chasse(id).couverture_r2_key).toBe(COUV);
    expect(r2.effaces).toEqual([]);

    expect((await envoyer('PUT', `/${id}`, { ...PARCOURS, etapes: etapesActuelles(), couverture_r2_key: 'c-1/chasses/couv-2.jpeg' })).status).toBe(200);
    expect(chasse(id).couverture_url).toBe('https://cdn.test/c-1/chasses/couv-2.jpeg');
    expect(r2.effaces).toEqual([COUV]);

    expect((await envoyer('PUT', `/${id}`, { ...PARCOURS, etapes: etapesActuelles(), couverture_r2_key: null })).status).toBe(200);
    expect(chasse(id)).toMatchObject({ couverture_url: null, couverture_r2_key: null });
    expect(r2.effaces).toEqual([COUV, 'c-1/chasses/couv-2.jpeg']);
  });

  it('parcours publié : modifiable (sans toucher la couverture lors d’un archivage), effacée à la suppression', async () => {
    Object.assign(chasse('ch-publiee'), { couverture_url: `https://cdn.test/${COUV}`, couverture_r2_key: COUV });
    expect((await envoyer('PATCH', '/ch-publiee', { titre: 'Ancienne', actif: false })).status).toBe(200);
    expect(chasse('ch-publiee').couverture_r2_key).toBe(COUV);
    expect(r2.effaces).toEqual([]);

    expect((await envoyer('PATCH', '/ch-publiee', { titre: 'Ancienne', couverture_r2_key: 'c-1/chasses/neuve.jpeg' })).status).toBe(200);
    expect(chasse('ch-publiee').couverture_url).toBe('https://cdn.test/c-1/chasses/neuve.jpeg');
    expect(r2.effaces).toEqual([COUV]);

    expect((await requete('/ch-publiee', { method: 'DELETE' })).status).toBe(200);
    expect(r2.effaces).toEqual([COUV, 'c-1/chasses/neuve.jpeg']);
  });
});

// Photos d'étapes (isolation entre communes, 2026-12-07) : une photo NOUVELLE doit venir de la
// commune ; une photo déjà en place reste acceptée telle quelle, même d'un format plus ancien — les
// parcours existants restent jouables et modifiables. Jamais d'effacement du fichier d'une autre.
describe('photos d’étapes : jamais le fichier d’une autre commune', () => {
  const ETRANGERE = 'c-2/chasses/leur-photo.jpeg';
  const ANCIENNE = 'ancien-format/photo-etape.jpg';

  it('création : refuse la photo d’une autre commune, accepte la sienne', async () => {
    const avec = (cle: string) => ({ ...PARCOURS, etapes: [etape('Mairie', LAT, { photo_r2_key: cle }), ...PARCOURS.etapes.slice(1)] });
    expect((await envoyer('POST', '/', avec(ETRANGERE))).status).toBe(400);
    expect((await envoyer('POST', '/', avec('c-1/chasses/la-notre.jpeg'))).status).toBe(201);
    expect(r2.effaces).toEqual([]);
  });

  it('brouillon : garde une photo déjà en place (ancien format), refuse une photo étrangère', async () => {
    const id = await creerBrouillon();
    const premiere = db.etapes_chasse.find((e) => e.chasse_id === id && e.ordre === 0)!;
    Object.assign(premiere, { photo_r2_key: ANCIENNE, photo_url: `https://cdn.test/${ANCIENNE}` });
    const etapesAvec = (cle: string) => db.etapes_chasse.filter((e) => e.chasse_id === id).sort((a, b) => a.ordre - b.ordre)
      .map((e) => ({ ...etape(e.titre, e.lat), id: e.id, type_contenu: e.type_contenu, contenu: e.contenu, enigme_reponse: e.enigme_reponse ?? undefined, ...(e.ordre === 0 ? { photo_r2_key: cle } : {}) }));

    expect((await envoyer('PUT', `/${id}`, { ...PARCOURS, etapes: etapesAvec(ETRANGERE) })).status).toBe(400);
    expect(premiere.photo_r2_key).toBe(ANCIENNE);
    expect((await envoyer('PUT', `/${id}`, { ...PARCOURS, etapes: etapesAvec(ANCIENNE) })).status).toBe(200);
    expect(premiere.photo_r2_key).toBe(ANCIENNE);
    expect(r2.effaces).toEqual([]);
  });

  it('parcours publié : l’étape existante reste jouable et modifiable, une photo étrangère est refusée sans rien effacer', async () => {
    db.etapes_chasse.push({ id: 'et-1', commune_id: 'c-1', chasse_id: 'ch-publiee', ordre: 0, titre: 'Lavoir', indice: 'Près de l’eau', lat: LAT, lng: 1.88, type_contenu: 'texte', contenu: 'Histoire', photo_r2_key: ANCIENNE, photo_url: `https://cdn.test/${ANCIENNE}` });
    const corps = (cle: string) => ({ titre: 'Lavoir', indice: 'Près de l’eau', lat: LAT, lng: 1.88, type_contenu: 'texte', contenu: 'Histoire', photo_r2_key: cle });

    expect((await envoyer('PATCH', '/ch-publiee/etapes/et-1', corps(ETRANGERE))).status).toBe(400);
    expect((await envoyer('PATCH', '/ch-publiee/etapes/et-1', corps(ANCIENNE))).status).toBe(200);
    expect(r2.effaces).toEqual([]);

    const habitant = await (await requete('/', {}, 'citoyen', 'habitant')).json();
    expect(habitant.chasses.find((c: any) => c.id === 'ch-publiee').etape_suivante.id).toBe('et-1');
  });
});
