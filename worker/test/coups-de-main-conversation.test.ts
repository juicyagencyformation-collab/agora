// worker/test/coups-de-main-conversation.test.ts
// Conversation privée Entraide (2026-12-03, migration 135) : auteur ↔ personne intéressée. Ce qu'on
// verrouille : seuls les deux participants lisent et écrivent (ni un autre habitant, ni la mairie,
// ni une autre commune) ; l'autre est notifié ; lecture = messages reçus marqués lus ; signalement
// par le destinataire seulement → masqué + conversation fermée ; la mairie ne voit que le message
// signalé, rétablit (réouverture) ou supprime (reste fermée) ; plafond de 20 messages / 24 h.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';

const push = vi.hoisted(() => ({ envois: [] as { ids: string[]; titre: string }[] }));
vi.mock('../src/lib/push', () => ({
  envoyerNotificationAUtilisateurs: async (_e: any, _c: string, ids: string[], titre: string) => { push.envois.push({ ids, titre }); },
  utilisateursAbonnesA: async () => [],
}));

import coupsDeMain from '../src/routes/coups_de_main';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', JWT_SECRET };

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  if (filtre.startsWith('neq.')) return String(valeur) !== filtre.slice(4);
  if (filtre.startsWith('in.(')) return filtre.slice(4, -1).split(',').includes(String(valeur));
  if (filtre === 'is.null') return valeur === null || valeur === undefined;
  if (filtre.startsWith('gte.')) return String(valeur) >= filtre.slice(4);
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
  if (methode === 'GET') return ok(filtrer(db[table] || [], url.searchParams));
  if (methode === 'POST') {
    const corps = JSON.parse(String(init.body));
    const inserees = (Array.isArray(corps) ? corps : [corps]).map((l: Ligne) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), lu_at: null, masque: false, ...l }));
    (db[table] ??= []).push(...inserees);
    return ok(inserees, 201);
  }
  if (methode === 'PATCH') {
    const lignes = filtrer(db[table] || [], url.searchParams);
    for (const l of lignes) Object.assign(l, JSON.parse(String(init.body)));
    return ok(lignes);
  }
  if (methode === 'DELETE') {
    const gardees = new Set(filtrer(db[table] || [], url.searchParams));
    db[table] = (db[table] || []).filter((l) => !gardees.has(l));
    return ok([]);
  }
  return Promise.reject(new Error('méthode non gérée : ' + methode));
}

const CTX = { waitUntil: (p: Promise<any>) => { attentes.push(p); }, passThroughOnException: () => {} };
let attentes: Promise<any>[] = [];

async function appel(chemin: string, user: string, options: { methode?: string; corps?: any; role?: string; commune?: string } = {}) {
  const jeton = await sign({ user_id: user, commune_id: options.commune ?? 'c1', role: options.role ?? 'citoyen', exp: Math.floor(Date.now() / 1000) + 600 }, JWT_SECRET);
  const res = await coupsDeMain.request(chemin, {
    method: options.methode ?? (options.corps ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', Cookie: `agora_access=${jeton}` },
    ...(options.corps ? { body: JSON.stringify(options.corps) } : {}),
  }, ENV, CTX as any);
  await Promise.all(attentes);
  attentes = [];
  return res;
}
const ecrire = (user: string, texte: string, extra: any = {}) => appel('/a1/interets/i1/messages', user, { corps: { texte }, ...extra });

beforeEach(() => {
  db = {
    coups_de_main: [{ id: 'a1', commune_id: 'c1', user_id: 'auteur', titre: 'Recherche tronçonneuse', expires_at: '2999-01-01T00:00:00Z' }],
    coups_de_main_interets: [{ id: 'i1', commune_id: 'c1', annonce_id: 'a1', user_id: 'voisine', message: null, conversation_fermee: false }],
    coups_de_main_messages: [], coups_de_main_reactions: [],
    users: [
      { id: 'auteur', commune_id: 'c1', prenom: 'Léandre', nom: 'S', role: 'citoyen' },
      { id: 'voisine', commune_id: 'c1', prenom: 'Anne-Marie', nom: 'K', role: 'citoyen' },
      { id: 'maire', commune_id: 'c1', prenom: 'M', nom: 'M', role: 'maire', notif_signalements: true },
    ],
  };
  push.envois = [];
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('conversation privée', () => {
  it('l’auteur écrit, la personne intéressée est notifiée, lit, puis répond', async () => {
    const res = await ecrire('auteur', 'Bonjour ! Appelez-moi au 06 12 34 56 78');
    expect(res.status).toBe(201);
    expect(push.envois).toEqual([{ ids: ['voisine'], titre: '💬 Nouveau message — Entraide' }]);

    // Pastille de non-lus pour elle seulement.
    const liste = await (await appel('/', 'voisine')).json();
    expect(liste.annonces[0]).toMatchObject({ messages_non_lus: 1, mon_interet: { id: 'i1' } });
    expect((await (await appel('/', 'auteur')).json()).annonces[0].messages_non_lus).toBe(0);

    const fil = await (await appel('/a1/interets/i1/messages', 'voisine')).json();
    expect(fil.messages).toEqual([expect.objectContaining({ moi: false, texte: 'Bonjour ! Appelez-moi au 06 12 34 56 78' })]);
    expect(db.coups_de_main_messages[0].lu_at).not.toBeNull();
    expect((await (await appel('/', 'voisine')).json()).annonces[0].messages_non_lus).toBe(0);

    expect((await ecrire('voisine', 'Je vous appelle ce soir')).status).toBe(201);
    expect(push.envois[1].ids).toEqual(['auteur']);
    // Lire son propre message ne le marque pas lu pour l'autre.
    await appel('/a1/interets/i1/messages', 'voisine');
    expect(db.coups_de_main_messages[1].lu_at).toBeNull();
  });

  it('personne d’autre : ni un habitant, ni la mairie, ni une autre commune', async () => {
    await ecrire('auteur', 'Message privé');
    expect((await appel('/a1/interets/i1/messages', 'curieux')).status).toBe(404);
    expect((await appel('/a1/interets/i1/messages', 'maire', { role: 'maire' })).status).toBe(404);
    expect((await ecrire('curieux', 'Coucou')).status).toBe(404);
    expect((await ecrire('auteur', 'x', { commune: 'c2' })).status).toBe(404);
    // La mairie voit la liste des intéressés, mais aucun message non signalé.
    const { interets } = await (await appel('/a1/interets', 'maire', { role: 'maire' })).json();
    expect(JSON.stringify(interets)).not.toContain('Message privé');
    expect(interets[0].messages_signales).toEqual([]);
  });

  it('refuse un message vide ou trop long, et plafonne à 20 messages sur 24 h', async () => {
    expect((await ecrire('auteur', '   ')).status).toBe(400);
    expect((await ecrire('auteur', 'x'.repeat(1001))).status).toBe(400);
    for (let k = 0; k < 20; k++) db.coups_de_main_messages.push({ id: 'm' + k, commune_id: 'c1', annonce_id: 'a1', interet_id: 'i1', user_id: 'auteur', texte: 'x', created_at: new Date().toISOString() });
    expect((await ecrire('auteur', 'encore')).status).toBe(429);
    expect((await ecrire('voisine', 'moi je peux')).status).toBe(201);
  });

  it('l’auteur voit ses non-lus par personne intéressée', async () => {
    await ecrire('voisine', 'Elle est encore dispo ?');
    const { interets } = await (await appel('/a1/interets', 'auteur')).json();
    expect(interets[0]).toMatchObject({ nb_messages: 1, non_lus: 1, conversation_fermee: false });
  });
});

describe('signalement (règle 4)', () => {
  it('seul le destinataire signale : masqué, conversation fermée, mairie notifiée', async () => {
    await ecrire('auteur', 'Message déplacé');
    const id = db.coups_de_main_messages[0].id;
    expect((await appel(`/a1/messages/${id}/signaler`, 'auteur', { methode: 'POST' })).status).toBe(404);
    expect((await appel(`/a1/messages/${id}/signaler`, 'curieux', { methode: 'POST' })).status).toBe(404);
    expect((await appel(`/a1/messages/${id}/signaler`, 'voisine', { methode: 'POST' })).status).toBe(200);
    expect(db.coups_de_main_messages[0]).toMatchObject({ masque: true, signale_par: 'voisine' });
    expect(db.coups_de_main_interets[0].conversation_fermee).toBe(true);
    expect(push.envois.at(-1)).toEqual({ ids: ['maire'], titre: '⚠️ Message signalé — Entraide' });

    const fil = await (await appel('/a1/interets/i1/messages', 'auteur')).json();
    expect(fil).toMatchObject({ fermee: true, messages: [{ masque: true, texte: null }] });
    expect((await ecrire('auteur', 'Pardon')).status).toBe(403);
    expect((await ecrire('voisine', 'Non')).status).toBe(403);

    // La mairie voit le message signalé, et lui seul.
    const { interets } = await (await appel('/a1/interets', 'maire', { role: 'maire' })).json();
    expect(interets[0].messages_signales).toEqual([{ id, texte: 'Message déplacé', de_l_auteur: true }]);
  });

  it('rétablir rouvre la conversation ; supprimer la laisse fermée ; réservé à la mairie', async () => {
    await ecrire('auteur', 'Premier');
    await ecrire('auteur', 'Second');
    const [m1, m2] = db.coups_de_main_messages;
    await appel(`/a1/messages/${m1.id}/signaler`, 'voisine', { methode: 'POST' });
    expect((await appel(`/a1/messages/${m1.id}/retablir`, 'voisine', { methode: 'POST' })).status).toBe(403);
    expect((await appel(`/a1/messages/${m1.id}/retablir`, 'maire', { methode: 'POST', role: 'maire' })).status).toBe(200);
    expect(m1.masque).toBe(false);
    expect(db.coups_de_main_interets[0].conversation_fermee).toBe(false);

    await appel(`/a1/messages/${m2.id}/signaler`, 'voisine', { methode: 'POST' });
    expect((await appel(`/a1/messages/${m2.id}`, 'maire', { methode: 'DELETE', role: 'maire' })).status).toBe(200);
    expect(db.coups_de_main_messages.map((m) => m.id)).toEqual([m1.id]);
    expect(db.coups_de_main_interets[0].conversation_fermee).toBe(true);
    // Un message non signalé ne passe pas par la revue mairie.
    expect((await appel(`/a1/messages/${m1.id}`, 'maire', { methode: 'DELETE', role: 'maire' })).status).toBe(404);
  });
});

describe('intérêt', () => {
  it('POST /:id/interet renvoie l’id, pour ouvrir la conversation sans recharger', async () => {
    db.coups_de_main_interets = [];
    const res = await appel('/a1/interet', 'voisine', { corps: { message: 'Intéressée' } });
    expect(res.status).toBe(201);
    expect((await res.json()).id).toBe(db.coups_de_main_interets[0].id);
  });
});
