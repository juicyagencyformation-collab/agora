// frontend/backoffice/js/api.js
// Petit wrapper d'appel à l'API backoffice. Same-origin via /api/backoffice/... (relayé au
// Worker par frontend/functions/[[path]].js), cookies inclus. Sur 401, tente un refresh de
// session une fois puis rejoue la requête ; si le refresh échoue, renvoie vers la connexion.
const BO_API = '/api/backoffice';

// Le token d'accès dure 15 min (worker/src/backoffice/auth.ts) et cette page lance souvent
// plusieurs boFetch en parallèle (ex. init()) : s'il expire pendant que plusieurs appels sont
// en vol, ils tentent chacun leur propre /auth/refresh avec le MÊME refresh token — or celui-ci
// est à usage unique (rotation, voir POST /refresh). Un seul réussit, les autres se voient
// refuser un token pourtant valide l'instant d'avant, et échouent silencieusement (bug constaté
// le 2026-08-18 : une action semble "ne pas marcher" sans erreur visible). On partage donc un
// seul rafraîchissement en cours entre tous les appels simultanés.
let rafraichissementEnCours = null;

// Résultat d'un /auth/refresh : 'ok', 'code' (session valide mais code du jour à saisir, voir la
// double authentification de worker/src/backoffice/auth.ts) ou 'non' (reconnexion complète).
function lancerRafraichissement() {
  if (!rafraichissementEnCours) {
    rafraichissementEnCours = fetch(BO_API + '/auth/refresh', { method: 'POST', credentials: 'include' })
      .then(async (r) => (r.ok ? 'ok' : (await r.json().catch(() => ({}))).code_requis ? 'code' : 'non'))
      .catch(() => 'non')
      .finally(() => { rafraichissementEnCours = null; });
  }
  return rafraichissementEnCours;
}

// État de la session sans rien déclencher : 'ok' (connecté, code du jour valable), 'code' (session
// valide, code du jour à saisir) ou 'non'. Utilisé par la page de connexion (2026-12-18) : un
// raccourci qui l'ouvre directement ne doit ni redemander le mot de passe ni envoyer de code.
async function etatSession() {
  const moi = await fetch(BO_API + '/auth/me', { credentials: 'include' }).catch(() => null);
  return moi?.ok ? 'ok' : lancerRafraichissement();
}

async function boFetch(chemin, options = {}, _reessai = false) {
  const res = await fetch(BO_API + chemin, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });

  if (res.status === 401 && !_reessai && !chemin.startsWith('/auth/')) {
    const etat = await lancerRafraichissement();
    if (etat === 'ok') return boFetch(chemin, options, true);
    redirigerVersConnexion(etat === 'code');
    throw new Error('Session expirée');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const erreur = new Error(data.erreur ? (typeof data.erreur === 'string' ? data.erreur : 'Erreur') : 'Erreur');
    erreur.status = res.status; // permet aux appelants de distinguer un échec "attendu" (ex: 422) d'une vraie panne
    throw erreur;
  }
  return data;
}

// codeDuJour : la session existe encore, seul le code du jour manque → la page de connexion
// l'envoie directement, sans redemander le mot de passe.
function redirigerVersConnexion(codeDuJour = false) {
  if (!location.pathname.endsWith('/connexion') && !location.pathname.endsWith('/connexion.html')) {
    location.href = '/backoffice/connexion' + (codeDuJour ? '?code=1' : '');
  }
}

// Rafraîchissement proactif (2026-09-24) : le refresh ci-dessus est réactif (il ne se déclenche
// qu'APRÈS un 401), donc un onglet resté ouvert sans interaction pendant plus de 15 min essuyait
// toujours un premier échec visible (401 en console, léger délai) à la prochaine action. Toutes
// les 10 min — marge large sous les 15 min du token d'accès (voir auth.ts) — on rafraîchit en
// silence tant que la page reste ouverte, via le même rafraichissementEnCours que le chemin
// réactif (jamais deux refresh en parallèle, même piège de rotation à usage unique que plus haut).
// Rien de spécial si un cycle échoue (refresh token vraiment expiré/révoqué, ex. après 30 jours
// d'inactivité) : la prochaine vraie action de l'utilisateur retombera sur le chemin réactif de
// boFetch, qui redirige proprement vers la connexion.
if (!location.pathname.endsWith('/connexion') && !location.pathname.endsWith('/connexion.html')) {
  setInterval(lancerRafraichissement, 10 * 60 * 1000);
}

window.boFetch = boFetch;
window.redirigerVersConnexion = redirigerVersConnexion;
