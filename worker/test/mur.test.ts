// worker/test/mur.test.ts
// Mur des voisins, garde-fous du 2026-11-28 (migration 124) : 5 messages par jour et par habitant ;
// points une seule fois par jour, même en publiant/supprimant en boucle (règle n°6) ; notification
// aux abonnés au plus une fois par heure ; commentaires signalables (masqués aussitôt), supprimables
// par leur auteur ou la mairie, rétablis par la mairie (règle n°4) ; cloisonnement par commune.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import mur, { MAX_MESSAGES_MUR_JOUR } from '../src/routes/mur';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
let pushs: number;
let reponses: string[];
const JWT_SECRET = 'secret-de-test-suffisamment-long';
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key', JWT_SECRET };
let attentes: Promise<any>[];
const CTX = { waitUntil: (p: Promise<any>) => { attentes.push(p.catch(() => {})); }, passThroughOnException: () => {} };

function correspond(valeur: any, filtre: string): boolean {
  if (filtre.startsWith('eq.')) return String(valeur) === filtre.slice(3);
  if (filtre.startsWith('neq.')) return String(valeur) !== filtre.slice(4);
  if (filtre.startsWith('in.(')) return filtre.slice(4, -1).split(',').includes(String(valeur));
  if (filtre === 'is.null') return valeur == null;
  if (filtre.startsWith('lt.')) return String(valeur) < filtre.slice(3);
  if (filtre.startsWith('gte.')) return String(valeur) >= filtre.slice(4);
  return true;
}
const filtrer = (table: Ligne[], p: URLSearchParams) => table.filter((l) => [...p.entries()].every(([k, v]) =>
  ['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k) || correspond(l[k], v)));

function fetchFake(input: any, init?: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const methode = init?.method || 'GET';
  const json = (x: any, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status }));
  if (methode === 'GET') return json(filtrer(db[table] || [], url.searchParams));
  if (methode === 'POST') {
    const corps = JSON.parse(String(init.body));
    const cles = url.searchParams.get('on_conflict')?.split(',');
    const lignes = (Array.isArray(corps) ? corps : [corps]).map((l) => {
      const existante = cles && (db[table] || []).find((x) => cles.every((k) => x[k] === l[k]));
      if (existante) return Object.assign(existante, l);
      const nouvelle = { id: crypto.randomUUID(), created_at: new Date().toISOString(), statut: 'visible', ...l };
      (db[table] ??= []).push(nouvelle);
      return nouvelle;
    });
    return json(lignes, 201);
  }
  if (methode === 'PATCH') {
    const visees = filtrer(db[table] || [], url.searchParams);
    visees.forEach((l) => Object.assign(l, JSON.parse(String(init.body))));
    return json(visees);
  }
  if (methode === 'DELETE') {
    const visees = new Set(filtrer(db[table] || [], url.searchParams));
    db[table] = (db[table] || []).filter((l) => !visees.has(l));
    return json([]);
  }
  return Promise.reject(new Error('méthode non gérée : ' + methode));
}

const appel = async (chemin: string, methode: string, user_id: string, role = 'citoyen', corps?: object, commune_id = 'c1') => {
  const jeton = await sign({ user_id, commune_id, role, exp: Math.floor(Date.now() / 1000) + 900 }, JWT_SECRET);
  const res = await mur.request(chemin, {
    method: methode,
    headers: { 'Content-Type': 'application/json', Cookie: `agora_access=${jeton}` },
    ...(corps ? { body: JSON.stringify(corps) } : {}),
  }, ENV, CTX);
  await Promise.all(attentes);
  return res;
};
const publier = (user = 'u-lea', role = 'citoyen') => appel('/', 'POST', user, role, { contenu: 'Qui a vu mon chat ?' });

beforeEach(() => {
  attentes = [];
  pushs = 0;
  reponses = [];
  db = {
    posts: [], comments: [], reactions: [], mur_signalements: [], mur_commentaires_signalements: [], mur_activite_jour: [],
    users: [
      { id: 'u-lea', commune_id: 'c1', prenom: 'Léa', nom: 'Martin', xp: 0, signalements_confirmes: 0, notif_mur: true },
      { id: 'u-paul', commune_id: 'c1', prenom: 'Paul', nom: 'Durand', xp: 0, signalements_confirmes: 0, notif_mur: true, affichage_nom: 'initiale' },
      { id: 'u-maire', commune_id: 'c1', prenom: 'Marie', nom: 'Maire', xp: 0 },
    ],
    push_subscriptions: [], preferences_notifications: [], badges_obtenus: [], badges: [],
    communes: [{ id: 'c1', mur_duree: '24h', acces_libre: false }],
  };
  vi.stubGlobal('fetch', (input: any, init?: any) => {
    // Recherche des abonnés aux notifications du mur = une notification envoyée.
    if (String(input).includes('notif_mur=') && (init?.method || 'GET') === 'GET') pushs += 1;
    // Envoi effectif à un habitant précis (envoyerNotificationAUtilisateurs lit ses abonnements push).
    const u = new URL(String(input));
    if (u.pathname.endsWith('/push_subscriptions')) reponses.push(u.searchParams.get('user_id') ?? '');
    return fetchFake(input, init);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Messages : limite, points, notifications', () => {
  it(`au plus ${MAX_MESSAGES_MUR_JOUR} messages par jour pour un habitant, même en supprimant ; pas de limite pour la mairie`, async () => {
    for (let i = 0; i < MAX_MESSAGES_MUR_JOUR; i++) {
      const res = await publier();
      expect(res.status).toBe(201);
      const { post_id } = (await res.json()) as any;
      expect((await appel(`/${post_id}`, 'DELETE', 'u-lea')).status).toBe(200);
    }
    const refus = await publier();
    expect(refus.status).toBe(429);
    expect(((await refus.json()) as any).erreur).toContain('5 messages par jour');
    for (let i = 0; i < MAX_MESSAGES_MUR_JOUR + 1; i++) expect((await publier('u-maire', 'maire')).status).toBe(201);
  });
  it('les points ne sont donnés qu\'une fois par jour (publier / supprimer en boucle ne rapporte rien)', async () => {
    const premier = await publier();
    expect(((await premier.json()) as any).xp_gagne).toBe(10);
    const xpApres1 = db.users[0].xp;
    expect(xpApres1).toBe(10);
    await appel(`/${db.posts[0].id}`, 'DELETE', 'u-lea');
    const second = await publier();
    expect(((await second.json()) as any).xp_gagne).toBeUndefined();
    expect(db.users[0].xp).toBe(xpApres1);
  });
  it('notification aux abonnés au plus une fois par heure par habitant', async () => {
    await publier();
    const apres1 = pushs;
    await publier();
    expect(pushs).toBe(apres1); // 2e message dans l'heure : pas de nouvelle notification
    db.mur_activite_jour[0].derniere_notification_le = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    await publier();
    expect(pushs).toBeGreaterThan(apres1);
  });
});

describe('Commentaires : signaler, supprimer, rétablir', () => {
  beforeEach(() => {
    db.posts.push({ id: 'p1', commune_id: 'c1', user_id: 'u-lea', contenu: 'Qui a vu mon chat ?', statut: 'visible', created_at: new Date().toISOString() });
    db.comments.push({ id: 'cm1', commune_id: 'c1', post_id: 'p1', user_id: 'u-paul', contenu: 'Propos injurieux', statut: 'visible', created_at: new Date().toISOString() });
  });
  it('un signalement masque aussitôt ; caché aux habitants, visible de la mairie et dans sa file', async () => {
    expect((await appel('/p1/commentaires/cm1/signaler', 'POST', 'u-paul')).status).toBe(400); // le sien : il le supprime
    expect((await appel('/p1/commentaires/cm1/signaler', 'POST', 'u-lea')).status).toBe(200);
    expect(db.comments[0].statut).toBe('masquee');
    const vuHabitant: any = await (await appel('/', 'GET', 'u-lea')).json();
    expect(vuHabitant.posts[0].commentaires).toHaveLength(0);
    const vuMairie: any = await (await appel('/', 'GET', 'u-maire', 'maire')).json();
    expect(vuMairie.posts[0].commentaires[0]).toMatchObject({ id: 'cm1', statut: 'masquee' });
    const file: any = await (await appel('/moderation/en-attente', 'GET', 'u-maire', 'maire')).json();
    expect(file.commentaires[0]).toMatchObject({ id: 'cm1', total_signalements: 1, message: 'Qui a vu mon chat ?' });
  });
  it('la mairie rétablit ; un habitant ne le peut pas', async () => {
    db.comments[0].statut = 'masquee';
    expect((await appel('/p1/commentaires/cm1/restaurer', 'PATCH', 'u-lea')).status).toBe(403);
    expect((await appel('/p1/commentaires/cm1/restaurer', 'PATCH', 'u-maire', 'maire')).status).toBe(200);
    expect(db.comments[0].statut).toBe('visible');
  });
  it('supprimé par son auteur ou la mairie, pas par un autre ; signaleur récompensé si la mairie supprime', async () => {
    expect((await appel('/p1/commentaires/cm1', 'DELETE', 'u-lea')).status).toBe(403);
    await appel('/p1/commentaires/cm1/signaler', 'POST', 'u-lea');
    expect((await appel('/p1/commentaires/cm1', 'DELETE', 'u-maire', 'maire')).status).toBe(200);
    expect(db.comments).toHaveLength(0);
    expect(db.users[0].signalements_confirmes).toBe(1);
  });
  it('cloisonnement : une autre commune ne voit ni ne touche ce commentaire', async () => {
    expect((await appel('/p1/commentaires/cm1/signaler', 'POST', 'u-x', 'citoyen', undefined, 'c2')).status).toBe(404);
    expect((await appel('/p1/commentaires/cm1', 'DELETE', 'u-x', 'maire', undefined, 'c2')).status).toBe(404);
    expect(db.comments[0].statut).toBe('visible');
  });
});

describe('Réponses et durée de vie', () => {
  beforeEach(() => {
    db.posts.push({ id: 'p1', commune_id: 'c1', user_id: 'u-lea', contenu: 'Qui a vu mon chat ?', statut: 'visible', created_at: new Date().toISOString() });
  });
  const commenter = (user: string) => appel('/p1/commentaires', 'POST', user, 'citoyen', { contenu: "Je l'ai vu rue des Lilas" });

  it("l'auteur est prévenu d'une réponse, une seule fois par heure, jamais pour lui-même", async () => {
    await commenter('u-lea');
    expect(reponses).toHaveLength(0); // il répond à son propre message
    await commenter('u-paul');
    expect(reponses).toEqual(['in.(u-lea)']);
    await commenter('u-maire');
    expect(reponses).toHaveLength(1); // déjà prévenu dans l'heure
    db.comments.forEach((cm) => { cm.created_at = new Date(Date.now() - 2 * 3600 * 1000).toISOString(); });
    await commenter('u-paul');
    expect(reponses).toHaveLength(2);
  });
  it("respecte le choix de l'auteur de couper les notifications du mur", async () => {
    db.users[0].notif_mur = false;
    await commenter('u-paul');
    expect(reponses).toHaveLength(0);
  });
  it('chaque message indique quand il disparaîtra (24 h ici) ; rien pour une démo', async () => {
    const lu: any = await (await appel('/', 'GET', 'u-paul')).json();
    const ecart = new Date(lu.posts[0].expire_le).getTime() - new Date(db.posts[0].created_at).getTime();
    expect(ecart).toBe(24 * 3600 * 1000);
    db.communes[0].acces_libre = true;
    const demo: any = await (await appel('/', 'GET', 'u-paul')).json();
    expect(demo.posts[0].expire_le).toBeNull();
  });
});
