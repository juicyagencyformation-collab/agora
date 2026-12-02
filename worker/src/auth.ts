// worker/src/auth.ts
import { Hono } from 'hono';
import { z } from 'zod';
import { setCookie, getCookie, deleteCookie } from 'hono/cookie';
import { sign, verify } from '@tsndr/cloudflare-worker-jwt';
import { supabaseSelect, supabaseInsert, supabaseUpdate, supabaseDelete } from './db';
import { jwtMiddleware } from './middleware/jwt';
import { gererConnexionQuotidienne, verifierBadges } from './lib/gamification';
import { celebrationsParrainage } from './lib/parrainage';
import { verifierEveilVillage } from './lib/eveil-village';
import { envoyerEmail } from './lib/email';
import { hasherMotDePasse, verifierMotDePasse } from './lib/password';
import { OPTIONS_COOKIE, connexionVerrouillee, enregistrerEchecConnexion, effacerEchecsConnexion, MESSAGE_TROP_DE_TENTATIVES } from './lib/securite';
import { declencherBienvenuePremiereInscription } from './backoffice/onboarding';
import { jetonTurnstileValide, saisieTropRapide, plafondInscriptionsAtteint, PLAFOND_INSCRIPTIONS_HEURE, PLAFOND_INSCRIPTIONS_HEURE_EXPLORATEURS } from './lib/anti-robots';
import { SLUG_EXPLORATEURS } from './middleware/explorateurs';
import { detacherFichesAssociations } from './lib/associations';
import { completerLocalisationCommune } from './lib/localisation-commune';
import { doitAccepterCgu, enregistrerAcceptationCgu, ROLES_DECIDEURS } from './lib/cgu';
import { ROLES_DOUBLE_AUTH, appareilReconnu, reconnaitreAppareil, demarrerDoubleAuthentification, verifierCodeConnexion, renvoyerCodeConnexion } from './lib/double-authentification';

// Compte bloqué depuis le backoffice (migration 082) — même message partout.
const MESSAGE_COMPTE_BLOQUE = 'Ce compte est suspendu. Contactez votre mairie.';

const app = new Hono();

export async function hasherToken(token: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function genererRefreshToken(): string {
  return crypto.randomUUID() + crypto.randomUUID();
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  nom: z.string().min(1).max(100),
  prenom: z.string().min(1).max(100),
  consentement_rgpd: z.literal(true),
  // Déclaration « au moins 15 ans » (contrat DPA, article 13.1 ; RGPD art. 8 et loi Informatique et
  // libertés art. 45 : 15 ans en France). Vérifiée ici pour TOUTES les inscriptions (habitants,
  // Explorateurs), pas seulement dans le navigateur — ajoutée le 2026-11-25.
  age_minimum: z.boolean().nullable().optional(),
  site_web: z.string().optional(), // piège à robots (honeypot) — doit toujours rester vide
});

app.post('/register', async (c) => {
  const brut = await c.req.json().catch(() => null);
  const body = registerSchema.safeParse(brut);
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const data = body.data;

  // Un vrai utilisateur ne voit ni ne remplit jamais ce champ (masqué en CSS) : s'il est
  // rempli, c'est un robot. On répond succès factice pour ne pas l'alerter, sans rien créer.
  // Même réponse pour un formulaire rempli en un éclair (voir lib/anti-robots.ts).
  if (data.site_web || saisieTropRapide(brut?.duree_saisie_ms)) return c.json({ ok: true }, 201);
  if (data.age_minimum !== true) {
    return c.json({ erreur: 'Il faut avoir au moins 15 ans pour créer un compte. En dessous, demandez à un parent de le créer pour vous.' }, 400);
  }

  const commune_id = c.get('commune_id_resolue');
  // Commune de démonstration (acces_libre, ex. Bonvivre) : jamais de vrai compte. Des visiteurs
  // s'y inscrivaient en la prenant pour leur commune (2026-11-16) — on les oriente vers la leur.
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'acces_libre', id: `eq.${commune_id}` });
  if (commune?.acces_libre) {
    return c.json({
      erreur: 'Cette commune est une démonstration : on ne peut pas s’y inscrire. Retrouvez votre commune ici :',
      lien: '/rejoindre.html',
    }, 403);
  }
  if (!(await jetonTurnstileValide(c, brut?.turnstile, 'inscription'))) {
    return c.json({ erreur: 'La vérification anti-robot a échoué : rechargez la page et réessayez.' }, 403);
  }
  const estExplorateurs = c.get('slug_commune') === SLUG_EXPLORATEURS;
  const max = estExplorateurs ? PLAFOND_INSCRIPTIONS_HEURE_EXPLORATEURS : PLAFOND_INSCRIPTIONS_HEURE;
  if (await plafondInscriptionsAtteint(c.env, commune_id, c.get('slug_commune'), max)) {
    return c.json({ erreur: 'Beaucoup d’inscriptions en ce moment ici : réessayez dans une heure.' }, 429);
  }
  // Normalisé (espaces + casse) : un email est en pratique insensible à la casse partout
  // (Gmail, Outlook...), et une virgule/espace collé au copier-coller ne doit jamais faire
  // échouer une vérification qui devrait réussir.
  const email = data.email.trim().toLowerCase();

  const [existant] = await supabaseSelect(c.env, 'users', {
    select: 'id', commune_id: `eq.${commune_id}`, email: `ilike.${email}`,
  });
  if (existant) return c.json({ erreur: 'Un compte existe déjà avec cet email' }, 400);

  const password_hash = await hasherMotDePasse(data.password);
  const [user] = await supabaseInsert(c.env, 'users', {
    commune_id, email, password_hash, nom: data.nom, prenom: data.prenom,
    role: 'citoyen', consentement_rgpd_le: new Date().toISOString(),
  });

  // Connexion automatique après inscription, comme pour /login
  const accessToken = await sign(
    { user_id: user.id, commune_id, role: 'citoyen', exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );
  const refreshToken = genererRefreshToken();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id, user_id: user.id,
    token_hash: await hasherToken(refreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });

  setCookie(c, 'agora_access', accessToken, { ...OPTIONS_COOKIE, maxAge: 900 });
  setCookie(c, 'agora_refresh', refreshToken, { ...OPTIONS_COOKIE, maxAge: 30 * 24 * 3600 });

  // En arrière-plan (n'attend pas, ne doit jamais ralentir/casser une inscription citoyenne) :
  // si c'est la toute première inscription de cette commune issue de la prospection, elle est notée
  // pour la Prospection du backoffice — plus aucun email depuis le 2026-12-02 (voir
  // declencherBienvenuePremiereInscription).
  c.executionCtx.waitUntil(declencherBienvenuePremiereInscription(c.env, commune_id, user));
  // Espace de prospection sans département : rattrapé au premier vrai usage (vigilances, météo).
  c.executionCtx.waitUntil(completerLocalisationCommune(c.env, commune_id));
  // « Éveillez votre village » (migration 130) : paliers atteints grâce à ce nouvel habitant.
  c.executionCtx.waitUntil(verifierEveilVillage(c.env, commune_id));

  return c.json({ ok: true, role: 'citoyen' }, 201);
});

app.post('/login', async (c) => {
  const body = loginSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const commune_id = c.get('commune_id_resolue');
  const emailSaisi = body.data.email.trim();
  const communeVerrou = commune_id as string;
  if (await connexionVerrouillee(c.env, communeVerrou, emailSaisi)) return c.json({ erreur: MESSAGE_TROP_DE_TENTATIVES }, 429);

  // ilike (insensible à la casse) plutôt que eq : des comptes existants ont été créés avec
  // la casse telle que tapée dans le backoffice (ex. "Mairie@..."), et un email est en
  // pratique insensible à la casse partout (Gmail, Outlook...) — un maire qui retape son
  // adresse en minuscules ne doit jamais se voir refuser l'accès pour cette seule raison.
  // Le mot de passe est trim() : les identifiants générés (genererMotDePasseTemporaire) ne
  // contiennent jamais d'espace, donc un espace collé au copier-coller depuis l'email ne peut
  // être qu'un accident de copier-coller, jamais un caractère voulu du mot de passe.
  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'id,role,email,prenom,password_hash,bloque_le',
    commune_id: `eq.${commune_id}`,
    email: `ilike.${body.data.email.trim()}`,
  });

  if (!user || !(await verifierMotDePasse(body.data.password.trim(), user.password_hash))) {
    await enregistrerEchecConnexion(c.env, communeVerrou, emailSaisi);
    return c.json({ erreur: 'Email ou mot de passe incorrect' }, 401);
  }
  await effacerEchecsConnexion(c.env, communeVerrou, emailSaisi);
  // Compte bloqué depuis le backoffice (migration 082) — vérifié après le mot de passe, pour ne
  // jamais révéler à un tiers qu'un email correspond à un compte.
  if (user.bloque_le) return c.json({ erreur: MESSAGE_COMPTE_BLOQUE }, 403);

  // Bascule silencieuse vers le nouveau format si le compte utilisait encore l'ancien
  // (SHA-256 sans sel) — l'utilisateur ne voit rien, aucune action de sa part requise.
  if (!user.password_hash.startsWith('pbkdf2$')) {
    const nouveauHash = await hasherMotDePasse(body.data.password);
    await supabaseUpdate(c.env, 'users', { password_hash: nouveauHash }, { id: `eq.${user.id}` });
  }

  // Double authentification des comptes de la mairie (lib/double-authentification.ts) : sur un
  // appareil inconnu, pas de session tant que le code reçu par email n'est pas saisi.
  if (ROLES_DOUBLE_AUTH.includes(user.role) && !(await appareilReconnu(c, user.id))) {
    const attente = await demarrerDoubleAuthentification(c, user, commune_id);
    if (!attente) return c.json({ erreur: "Le code de connexion n'a pas pu être envoyé par email. Réessayez dans quelques minutes." }, 503);
    return c.json({ double_authentification: true, jeton: attente.jeton, email_masque: attente.email_masque });
  }

  return c.json(await ouvrirSession(c, { id: user.id, role: user.role }, commune_id));
});

// Session complète après une connexion réussie (mot de passe seul, ou mot de passe + code) :
// cookies, série de connexion, badges remontés au client pour être célébrés une fois l'app
// chargée (voir connexion.html → sessionStorage → navigation.js).
async function ouvrirSession(c: any, user: { id: string; role: string }, commune_id: string) {
  const accessToken = await sign(
    { user_id: user.id, commune_id, role: user.role, exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );

  const refreshToken = genererRefreshToken();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id, user_id: user.id,
    token_hash: await hasherToken(refreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });

  setCookie(c, 'agora_access', accessToken, { ...OPTIONS_COOKIE, maxAge: 900 });
  setCookie(c, 'agora_refresh', refreshToken, { ...OPTIONS_COOKIE, maxAge: 30 * 24 * 3600 });

  c.executionCtx.waitUntil(completerLocalisationCommune(c.env, commune_id));
  const resultatConnexion = await gererConnexionQuotidienne(c.env, commune_id, user.id);
  // Filet de sécurité (badges non liés à l'XP quotidien) — idempotent, ne re-débloque rien.
  const autresBadges = await verifierBadges(c.env, commune_id, user.id);
  const nouveauxBadges = [...new Set([...resultatConnexion.nouveaux_badges, ...autresBadges])];

  return {
    ok: true, role: user.role,
    nouveaux_badges: nouveauxBadges,
    niveau: resultatConnexion.niveau,
    monte_de_niveau: resultatConnexion.monte_de_niveau,
    streak_actuel: resultatConnexion.streak_actuel,
    streak_du_jour: resultatConnexion.streak_du_jour,
  };
}

// POST /login/code — deuxième étape de la double authentification : jeton de la connexion en
// attente (remis par /login) + code reçu par email. Succès : session ouverte et appareil reconnu
// 6 mois. Le compte est relu (rôle à jour, blocage éventuel posé entre-temps).
const codeSchema = z.object({ jeton: z.string().min(40).max(100), code: z.string().trim().regex(/^\d{6}$/, 'Le code compte 6 chiffres.') });

app.post('/login/code', async (c) => {
  const body = codeSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ erreur: body.error.issues[0]?.message || 'Code invalide.' }, 400);
  const commune_id = c.get('commune_id_resolue') as string;
  const resultat = await verifierCodeConnexion(c, body.data.jeton, body.data.code, commune_id);
  if (!resultat.ok) return c.json({ erreur: resultat.erreur }, resultat.statut);
  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'id,role,bloque_le', id: `eq.${resultat.user_id}`, commune_id: `eq.${commune_id}`, compte_supprime_le: 'is.null',
  });
  if (!user) return c.json({ erreur: 'Compte introuvable.' }, 401);
  if (user.bloque_le) return c.json({ erreur: MESSAGE_COMPTE_BLOQUE }, 403);
  await reconnaitreAppareil(c, user.id, commune_id);
  return c.json(await ouvrirSession(c, user, commune_id));
});

// POST /login/renvoyer-code — nouveau code pour la même connexion en attente (3 envois au plus).
const renvoiSchema = z.object({ jeton: z.string().min(40).max(100) });

app.post('/login/renvoyer-code', async (c) => {
  const body = renvoiSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ erreur: 'Demande invalide.' }, 400);
  const resultat = await renvoyerCodeConnexion(c, body.data.jeton, c.get('commune_id_resolue') as string);
  if (!resultat.ok) return c.json({ erreur: resultat.erreur }, resultat.statut);
  return c.json({ ok: true });
});

// Cookies de session d'une commune de démonstration (acces_libre) : limités à SES adresses
// (/api/<slug>, telles que le navigateur les voit derrière le relais same-origin), jamais à tout
// le site. Un habitant ou un élu connecté à sa commune peut ainsi regarder la démo (page
// d'accueil, rendez-vous en mairie) sans que sa vraie session soit remplacée : le navigateur
// envoie le cookie le plus précis en premier et Hono garde le premier (2026-11-30).
function optionsCookies(c: any): typeof OPTIONS_COOKIE | { httpOnly: true; secure: true; sameSite: 'Lax'; path: string } {
  return c.get('acces_libre') ? { ...OPTIONS_COOKIE, path: `/api/${c.get('slug_commune')}` } : OPTIONS_COOKIE;
}

// POST /entrer-demo — ouvre une session "visiteur" sans identifiants, réservée aux communes de
// démonstration publique (acces_libre=true en base, jamais via l'interface — voir migration
// 076). Utilisé par frontend/js/api.js à la place du renvoi habituel vers connexion.html quand
// une session a expiré/n'existe pas sur une telle commune. Le compte attribué
// (compte_visiteur_demo, role='citoyen' strict, partagé entre tous les visiteurs) n'a ni mot de
// passe exploitable ni pouvoir de modération — jamais un vrai compte créé pour l'occasion.
app.post('/entrer-demo', async (c) => {
  const commune_id = c.get('commune_id_resolue');

  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'acces_libre', id: `eq.${commune_id}` });
  if (!commune?.acces_libre) return c.json({ erreur: 'Accès libre non activé pour cette commune' }, 403);

  const [visiteur] = await supabaseSelect(c.env, 'users', {
    select: 'id,role', commune_id: `eq.${commune_id}`, compte_visiteur_demo: 'eq.true', limit: '1',
  });
  if (!visiteur) return c.json({ erreur: 'Aucun compte visiteur configuré pour cette commune' }, 404);

  const accessToken = await sign(
    { user_id: visiteur.id, commune_id, role: visiteur.role, exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );
  const refreshToken = genererRefreshToken();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id, user_id: visiteur.id,
    token_hash: await hasherToken(refreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });

  setCookie(c, 'agora_access', accessToken, { ...optionsCookies(c), maxAge: 900 });
  setCookie(c, 'agora_refresh', refreshToken, { ...optionsCookies(c), maxAge: 30 * 24 * 3600 });

  return c.json({ ok: true, role: visiteur.role });
});

const emailSchema = z.object({ email: z.string().email() });

app.post('/mot-de-passe-oublie', async (c) => {
  const body = emailSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const commune_id = c.get('commune_id_resolue');
  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'id,prenom', commune_id: `eq.${commune_id}`, email: `ilike.${body.data.email.trim()}`,
  });

  // Toujours la même réponse, que le compte existe ou non — évite de révéler
  // à un attaquant si un email donné correspond à un compte existant.
  if (user) {
    const token = crypto.randomUUID() + crypto.randomUUID();
    await supabaseInsert(c.env, 'password_reset_tokens', {
      commune_id, user_id: user.id,
      token_hash: await hasherToken(token),
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
    });

    const slug = c.req.param('slug');
    const lien = `${c.env.FRONTEND_URL}/reinitialiser.html?token=${token}&slug=${slug}`;

    await envoyerEmail(c.env, body.data.email, 'Réinitialisation de votre mot de passe — Plateforme-Agora', `
      <p>Bonjour ${user.prenom},</p>
      <p>Vous avez demandé la réinitialisation de votre mot de passe sur Plateforme-Agora.</p>
      <p><a href="${lien}">Cliquez ici pour choisir un nouveau mot de passe</a> (lien valable 1 heure).</p>
      <p>Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet email.</p>
    `);
  }

  return c.json({ ok: true, message: 'Si un compte existe avec cet email, un lien de réinitialisation a été envoyé.' });
});

// Petite page HTML autonome (pas de dépendance au CSS de l'app) pour les deux écrans du lien
// de connexion directe — inline, dans le même esprit que les templates d'email de ce projet.
function pageLienConnexion(corps: string, titre: string): string {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${titre} — Plateforme-Agora</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f4f8f4;margin:0;padding:48px 20px;text-align:center;color:#1b2a1c">
  <div style="max-width:400px;margin:0 auto;background:#fff;border-radius:12px;padding:32px 24px;box-shadow:0 2px 12px rgba(0,0,0,.06)">
    <div style="font-size:24px;font-weight:800;color:#2c5f2d;margin-bottom:18px">Plateforme<span style="color:#4a8c4a">-</span>Agora</div>
    ${corps}
  </div>
</body></html>`;
}

// GET /lien-connexion/:token — étape 1 : affiche une page de confirmation, NE CONNECTE JAMAIS
// sur ce simple GET. Beaucoup de messageries (Outlook/Defender, antivirus d'entreprise...)
// visitent automatiquement les liens d'un email dès sa réception pour les scanner, avant même
// que le destinataire l'ouvre — un lien qui connecterait directement sur un GET serait donc
// "consommé" par un robot avant que le maire ne clique. La vraie connexion n'a lieu qu'au clic
// explicite du bouton ci-dessous (POST /confirmer), qu'aucun scanner ne déclenche.
app.get('/lien-connexion/:token', async (c) => {
  const commune_id = c.get('commune_id_resolue');
  const slug = c.req.param('slug');
  const token = c.req.param('token');
  const hash = await hasherToken(token);

  const [enregistrement] = await supabaseSelect(c.env, 'login_tokens', {
    select: 'id,expires_at', token_hash: `eq.${hash}`, commune_id: `eq.${commune_id}`,
  });

  if (!enregistrement || new Date(enregistrement.expires_at) < new Date()) {
    return c.html(pageLienConnexion(`
      <p style="font-size:15px;line-height:1.5">Ce lien n'est plus valable.</p>
      <p style="font-size:14px;color:#5b6b5c">Connectez-vous avec votre email et votre mot de passe, ou demandez un nouveau lien.</p>
      <a href="/connexion.html" style="display:inline-block;margin-top:14px;color:#2c5f2d;font-weight:600">Aller à la page de connexion</a>
    `, 'Lien expiré'), 400);
  }

  return c.html(pageLienConnexion(`
    <p style="font-size:15px;line-height:1.5;margin-bottom:22px">Cliquez ci-dessous pour accéder à votre espace.</p>
    <form method="POST" action="/api/${slug}/auth/lien-connexion/${token}/confirmer">
      <button type="submit" style="background:#2c5f2d;color:#fff;border:none;padding:14px 26px;border-radius:8px;font-weight:600;font-size:15px;cursor:pointer;width:100%">Accéder à mon espace</button>
    </form>
  `, 'Connexion'));
});

// POST /lien-connexion/:token/confirmer — étape 2, seule à ouvrir une vraie session (mêmes
// cookies que /login). Réutilisable pendant toute la validité du jeton (30 jours, voir
// backoffice/email-commune.ts genererLienConnexionDirecte) — pas à usage unique : un maire qui
// rouvre l'email de bienvenue des semaines plus tard doit retrouver un lien qui marche encore.
// commune_id filtré en plus du hash : un lien généré pour une commune ne peut jamais ouvrir une
// session sur une autre, même en cas de collision de hash improbable.
app.post('/lien-connexion/:token/confirmer', async (c) => {
  const commune_id = c.get('commune_id_resolue');
  const slug = c.req.param('slug');
  const hash = await hasherToken(c.req.param('token'));

  const [enregistrement] = await supabaseSelect(c.env, 'login_tokens', {
    select: 'id,user_id,expires_at,utilise', token_hash: `eq.${hash}`, commune_id: `eq.${commune_id}`,
  });
  if (!enregistrement || new Date(enregistrement.expires_at) < new Date()) {
    return c.html(pageLienConnexion(`
      <p style="font-size:15px;line-height:1.5">Ce lien n'est plus valable.</p>
      <a href="/connexion.html" style="display:inline-block;margin-top:14px;color:#2c5f2d;font-weight:600">Aller à la page de connexion</a>
    `, 'Lien expiré'), 400);
  }

  const [user] = await supabaseSelect(c.env, 'users', { select: 'id,role,bloque_le', id: `eq.${enregistrement.user_id}` });
  if (!user) {
    return c.html(pageLienConnexion(`<p style="font-size:15px;line-height:1.5">Ce lien n'est plus valable.</p>`, 'Lien expiré'), 400);
  }
  if (user.bloque_le) {
    return c.html(pageLienConnexion(`<p style="font-size:15px;line-height:1.5">${MESSAGE_COMPTE_BLOQUE}</p>`, 'Compte suspendu'), 403);
  }

  // Simple repère informatif (première utilisation) — ne bloque jamais les suivantes.
  if (!enregistrement.utilise) {
    await supabaseUpdate(c.env, 'login_tokens', { utilise: true }, { id: `eq.${enregistrement.id}` });
  }
  // Le lien arrive dans la boîte mail : c'est déjà le second facteur. L'appareil d'un compte de la
  // mairie est donc reconnu 6 mois, comme après un code (lib/double-authentification.ts).
  if (ROLES_DOUBLE_AUTH.includes(user.role)) {
    await reconnaitreAppareil(c, user.id, commune_id).catch((e) => console.error('Appareil non mémorisé', e));
  }

  const accessToken = await sign(
    { user_id: user.id, commune_id, role: user.role, exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );
  const refreshToken = genererRefreshToken();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id, user_id: user.id,
    token_hash: await hasherToken(refreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });

  setCookie(c, 'agora_access', accessToken, { ...OPTIONS_COOKIE, maxAge: 900 });
  setCookie(c, 'agora_refresh', refreshToken, { ...OPTIONS_COOKIE, maxAge: 30 * 24 * 3600 });
  c.executionCtx.waitUntil(completerLocalisationCommune(c.env, commune_id));

  return c.redirect(`/${slug}/`, 302);
});

const resetSchema = z.object({
  token: z.string().min(10),
  nouveau_mot_de_passe: z.string().min(6),
});

app.post('/reinitialiser-mot-de-passe', async (c) => {
  const body = resetSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);

  const hash = await hasherToken(body.data.token);
  const [enregistrement] = await supabaseSelect(c.env, 'password_reset_tokens', {
    select: 'id,user_id,expires_at,utilise', token_hash: `eq.${hash}`,
  });

  if (!enregistrement || enregistrement.utilise || new Date(enregistrement.expires_at) < new Date()) {
    return c.json({ erreur: 'Lien invalide ou expiré. Refaites une demande de réinitialisation.' }, 400);
  }

  const password_hash = await hasherMotDePasse(body.data.nouveau_mot_de_passe);
  await supabaseUpdate(c.env, 'users', { password_hash }, { id: `eq.${enregistrement.user_id}` });
  await supabaseUpdate(c.env, 'password_reset_tokens', { utilise: true }, { id: `eq.${enregistrement.id}` });

  // Un reset de mot de passe doit invalider toute session déjà ouverte ailleurs (navigateur
  // oublié, accès non désiré...) — sinon l'ancien mot de passe suffit encore à rester connecté
  // partout où une session tournait déjà. Les accès déjà émis (JWT courte durée, 15 min) ne
  // peuvent pas être révoqués individuellement, mais expirent vite d'eux-mêmes.
  await supabaseUpdate(c.env, 'refresh_tokens', { revoked: true }, { user_id: `eq.${enregistrement.user_id}` });

  return c.json({ ok: true });
});

app.post('/refresh', async (c) => {
  const refreshToken = getCookie(c, 'agora_refresh');
  if (!refreshToken) return c.json({ erreur: 'Session expirée' }, 401);

  const hash = await hasherToken(refreshToken);
  const [enregistrement] = await supabaseSelect(c.env, 'refresh_tokens', {
    select: 'id,commune_id,user_id,expires_at,revoked',
    token_hash: `eq.${hash}`,
  });

  if (!enregistrement || enregistrement.revoked || new Date(enregistrement.expires_at) < new Date()) {
    deleteCookie(c, 'agora_refresh', { path: optionsCookies(c).path });
    return c.json({ erreur: 'Session expirée, reconnexion requise' }, 401);
  }
  // Sur une commune de démo, la session d'une AUTRE commune (envoyée faute de cookie de démo) n'est
  // ni renouvelée ni révoquée : on répond 401 et l'appli ouvre une session de démo à côté.
  if (c.get('acces_libre') && enregistrement.commune_id !== c.get('commune_id_resolue')) {
    return c.json({ erreur: "Session d'une autre commune" }, 401);
  }

  await supabaseUpdate(c.env, 'refresh_tokens', { revoked: true }, { id: `eq.${enregistrement.id}` });

  const [user] = await supabaseSelect(c.env, 'users', {
    select: 'role,bloque_le', id: `eq.${enregistrement.user_id}`,
  });
  if (!user || user.bloque_le) {
    deleteCookie(c, 'agora_access', { path: optionsCookies(c).path });
    deleteCookie(c, 'agora_refresh', { path: optionsCookies(c).path });
    return c.json({ erreur: user ? MESSAGE_COMPTE_BLOQUE : 'Session expirée, reconnexion requise' }, 401);
  }

  const nouvelAccessToken = await sign(
    { user_id: enregistrement.user_id, commune_id: enregistrement.commune_id, role: user.role, exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );
  const nouveauRefreshToken = genererRefreshToken();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id: enregistrement.commune_id, user_id: enregistrement.user_id,
    token_hash: await hasherToken(nouveauRefreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });

  setCookie(c, 'agora_access', nouvelAccessToken, { ...optionsCookies(c), maxAge: 900 });
  setCookie(c, 'agora_refresh', nouveauRefreshToken, { ...optionsCookies(c), maxAge: 30 * 24 * 3600 });

  return c.json({ ok: true });
});

app.post('/logout', async (c) => {
  const refreshToken = getCookie(c, 'agora_refresh');
  if (refreshToken) {
    const hash = await hasherToken(refreshToken);
    await supabaseUpdate(c.env, 'refresh_tokens', { revoked: true }, { token_hash: `eq.${hash}` });
  }
  deleteCookie(c, 'agora_access', { path: optionsCookies(c).path });
  deleteCookie(c, 'agora_refresh', { path: optionsCookies(c).path });
  return c.json({ ok: true });
});

app.get('/me', jwtMiddleware, async (c) => {
  // Appelé à chaque ouverture de l'app (initUtilisateur) : c'est ici qu'on compte la série de
  // connexion quotidienne, pas seulement au login — sinon un citoyen qui reste connecté et
  // rouvre l'app chaque jour ne verrait jamais sa série avancer. Idempotent (1x/jour), donc
  // léger les fois suivantes. Les badges de palier éventuellement débloqués sont renvoyés pour
  // que l'app les célèbre.
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');
  const role = c.get('role');
  const resultatConnexion = await gererConnexionQuotidienne(c.env, commune_id, user_id);
  // Un proche invité vient de valider son 3e jour (migration 127) : célébration plein écran.
  const celebrationParrainage = resultatConnexion.parrainage_a_celebrer
    ? await celebrationsParrainage(c.env, commune_id, user_id).catch(() => null) : null;

  // Accord de sous-traitance RGPD (art. 28) intégré aux CGU : chaque compte décideur doit avoir
  // accepté la version en vigueur, y compris les comptes dispensés en 2026-10 par la migration 080
  // (voir lib/cgu.ts, migration 108). Sur erreur, on ne bloque jamais l'ouverture de l'app.
  const cguSousTraitanceAAccepter = await doitAccepterCgu(c.env, user_id, role).catch(() => false);
  // Un compte mairie qui ouvre l'app : la mairie s'approprie l'espace, qui devient officiel
  // (migration 100). Sans effet s'il l'est déjà (filtre), sans risque avant la migration (catch).
  if (['admin', 'elu', 'maire'].includes(role)) {
    await supabaseUpdate(c.env, 'communes', { espace_officiel: true }, { id: `eq.${commune_id}`, espace_officiel: 'eq.false' }).catch(() => {});
  }

  return c.json({
    user_id,
    commune_id,
    role,
    nouveaux_badges: resultatConnexion.nouveaux_badges,
    niveau: resultatConnexion.niveau,
    monte_de_niveau: resultatConnexion.monte_de_niveau,
    streak_actuel: resultatConnexion.streak_actuel,
    streak_du_jour: resultatConnexion.streak_du_jour,
    celebration_parrainage: celebrationParrainage,
    cgu_sous_traitance_a_accepter: cguSousTraitanceAAccepter,
  });
});

// POST /accepter-cgu-soustraitance — acceptation explicite, par un rôle décideur, des CGU et de
// l'accord de sous-traitance RGPD (article 10). Réservé aux rôles qui engagent juridiquement la
// commune ; un citoyen n'a rien à y faire. Aucun corps lu : tout vient du JWT et du serveur
// (version, texte archivé, IP), rien n'est fourni par le client. Preuve : lib/cgu.ts.
app.post('/accepter-cgu-soustraitance', jwtMiddleware, async (c) => {
  const role = c.get('role');
  if (!ROLES_DECIDEURS.includes(role)) {
    return c.json({ erreur: 'Non applicable à ce rôle' }, 403);
  }
  try {
    await enregistrerAcceptationCgu(c, c.get('user_id'), c.get('commune_id'), role);
  } catch (e) {
    console.error('Acceptation des CGU non enregistrée', e);
    return c.json({ erreur: "L'acceptation n'a pas pu être enregistrée, réessayez." }, 500);
  }
  return c.json({ ok: true });
});

// ── Comptes liés : une secrétaire mutualisée administrant plusieurs communes a un compte par
// commune, reliés entre eux (personne_id partagé) depuis le backoffice (jamais via l'app
// citoyenne — voir worker/src/backoffice/administration.ts, POST /utilisateurs/:userId/lier).
// Permet de basculer instantanément sans ressaisir de mot de passe. ──

// GET /mes-communes-liees — vide si jamais lié par le staff.
app.get('/mes-communes-liees', jwtMiddleware, async (c) => {
  const user_id = c.get('user_id');
  const [moi] = await supabaseSelect(c.env, 'users', { select: 'personne_id', id: `eq.${user_id}` });
  if (!moi?.personne_id) return c.json({ comptes: [] });

  const autres = await supabaseSelect(c.env, 'users', {
    select: 'id,commune_id,role', personne_id: `eq.${moi.personne_id}`, id: `neq.${user_id}`,
  });
  if (!autres.length) return c.json({ comptes: [] });

  const communes = await supabaseSelect(c.env, 'communes', {
    select: 'id,nom,slug', id: `in.(${autres.map((u: any) => u.commune_id).join(',')})`,
  });
  const comptes = autres.map((u: any) => {
    const commune = communes.find((cm: any) => cm.id === u.commune_id);
    return { user_id: u.id, role: u.role, commune_nom: commune?.nom ?? '?', commune_slug: commune?.slug ?? '' };
  });
  return c.json({ comptes });
});

// POST /basculer/:autreUserId — émet un nouveau jeton pour le compte ciblé, après avoir
// revérifié côté serveur que les deux comptes partagent bien le même personne_id (jamais
// faire confiance à un id envoyé par le client seul pour décider qui peut devenir qui).
app.post('/basculer/:autreUserId', jwtMiddleware, async (c) => {
  const user_id = c.get('user_id');
  const autreUserId = c.req.param('autreUserId');

  const [moi] = await supabaseSelect(c.env, 'users', { select: 'personne_id', id: `eq.${user_id}` });
  if (!moi?.personne_id) return c.json({ erreur: 'Aucun compte lié' }, 403);

  const [cible] = await supabaseSelect(c.env, 'users', {
    select: 'id,commune_id,role,personne_id,bloque_le', id: `eq.${autreUserId}`,
  });
  if (!cible || cible.personne_id !== moi.personne_id) {
    return c.json({ erreur: 'Ce compte n\'est pas lié au vôtre' }, 403);
  }
  if (cible.bloque_le) return c.json({ erreur: MESSAGE_COMPTE_BLOQUE }, 403);

  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'slug', id: `eq.${cible.commune_id}` });

  const accessToken = await sign(
    { user_id: cible.id, commune_id: cible.commune_id, role: cible.role, exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );
  const refreshToken = genererRefreshToken();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id: cible.commune_id, user_id: cible.id,
    token_hash: await hasherToken(refreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });

  setCookie(c, 'agora_access', accessToken, { ...OPTIONS_COOKIE, maxAge: 900 });
  setCookie(c, 'agora_refresh', refreshToken, { ...OPTIONS_COOKIE, maxAge: 30 * 24 * 3600 });

  return c.json({ ok: true, slug: commune?.slug ?? '' });
});

// DELETE /moi — droit à l'effacement (RGPD). Le compte est anonymisé plutôt que supprimé :
// les données strictement personnelles sont effacées, mais le contenu créé (articles,
// messages, chasses, votes...) reste intact — il n'est simplement plus rattaché à une
// identité réelle. Supprimer la ligne casserait les contenus communautaires utiles aux
// autres citoyens ; l'anonymisation irréversible est une pratique reconnue conforme au
// droit à l'effacement (recommandation CNIL).
// Partagé avec cron.ts (purgerExplorateursInactifs) : une seule définition de ce qu'« effacer un
// compte » veut dire, que la demande vienne de la personne ou de la durée de conservation.
// Groupé (4 requêtes + 1 par compte, l'email anonyme étant propre à chacun) pour rester sous la
// limite de sous-requêtes d'une exécution du cron.
export async function anonymiserComptes(env: any, commune_id: string, user_ids: string[]) {
  if (!user_ids.length) return;
  const ids = `in.(${user_ids.join(',')})`;
  await supabaseDelete(env, 'push_subscriptions', { user_id: ids });
  await supabaseDelete(env, 'refresh_tokens', { user_id: ids });
  await detacherFichesAssociations(env, commune_id, user_ids);
  await supabaseDelete(env, 'annuaire', { user_id: ids, commune_id: `eq.${commune_id}` });

  // Coordonnées laissées lors d'inscriptions à des événements : effacées, la ligne de
  // participation reste (l'organisateur garde un compte de participants exact).
  await supabaseUpdate(env, 'event_attendees', { contact_telephone: null, contact_email: null }, {
    user_id: ids, commune_id: `eq.${commune_id}`,
  });

  for (const user_id of user_ids) {
    await supabaseUpdate(env, 'users', {
      email: `supprime-${user_id}@anonyme.local`,
      password_hash: crypto.randomUUID(),
      nom: 'Compte',
      prenom: 'supprimé',
      compte_supprime_le: new Date().toISOString(),
    }, { id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  }
}

app.delete('/moi', jwtMiddleware, async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  // Compte visiteur démo (voir migration 076) : partagé entre tous les visiteurs anonymes d'une
  // commune en acces_libre — le supprimer casserait la démo pour tout le monde, pas seulement
  // pour la personne qui a cliqué.
  const [utilisateur] = await supabaseSelect(c.env, 'users', {
    select: 'compte_visiteur_demo', id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
  });
  if (utilisateur?.compte_visiteur_demo) {
    return c.json({ erreur: 'Ce compte de démonstration ne peut pas être supprimé.' }, 403);
  }

  await anonymiserComptes(c.env, commune_id, [user_id]);

  deleteCookie(c, 'agora_access', { path: '/' });
  deleteCookie(c, 'agora_refresh', { path: '/' });

  return c.json({ ok: true });
});

// GET /mes-donnees — droit à la portabilité (RGPD) : export structuré de toutes les
// données personnelles et contenus liés au compte, dans un format lisible (JSON).
app.get('/mes-donnees', jwtMiddleware, async (c) => {
  const commune_id = c.get('commune_id');
  const user_id = c.get('user_id');

  // Journal (backoffice) des demandes d'export — purement statistique, ne doit jamais faire
  // échouer l'export lui-même si la table est absente ou l'insert échoue.
  try { await supabaseInsert(c.env, 'exports_rgpd_donnees', { commune_id, user_id }); } catch { /* non bloquant */ }

  // Résilient : une table absente ou une colonne renommée ne doit jamais faire échouer TOUT
  // l'export RGPD (droit à la portabilité). La section concernée revient vide, le reste passe.
  const requete = async (table: string, champs: string) => {
    try {
      return await supabaseSelect(c.env, table, {
        select: champs, user_id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
      });
    } catch (err) {
      console.warn(`Export RGPD : lecture de "${table}" échouée`, err);
      return [];
    }
  };
  // Jeux joués dans d'autres communes (routes/jeux_ailleurs.ts) : ces lignes sont enregistrées
  // chez la commune visitée, donc invisibles du filtre commune_id ci-dessus — mais ce sont bien
  // les données de la personne, elles font partie de son export.
  const requeteToutesCommunes = async (table: string, champs: string) => {
    try {
      return await supabaseSelect(c.env, table, { select: champs, user_id: `eq.${user_id}` });
    } catch (err) {
      console.warn(`Export RGPD : lecture de "${table}" échouée`, err);
      return [];
    }
  };

  const [profil] = await supabaseSelect(c.env, 'users', {
    select: 'nom,prenom,email,role,xp,niveau,created_at',
    id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
  });

  const [
    badges, articles, posts, comments, alertes, coupsDeMain, chassesCreees,
    progressionsChasse, enigmesCreees, enigmesTrouvees, photosDuJour,
    events, participationsEvents, votesDeliberation, votesSondage, bulletins, ficheAnnuaire,
    associationsGerees, badgesParcours,
  ] = await Promise.all([
    requete('badges_obtenus', 'cle_badge,obtenu_at'),
    requete('articles', 'id,titre,categorie,created_at'),
    requete('posts', 'id,contenu,created_at'),
    requete('comments', 'id,contenu,created_at'),
    requete('alertes', 'id,titre,description,statut,urgent,created_at'),
    requete('coups_de_main', 'id,type,titre,description,created_at'),
    requete('chasses_tresor', 'id,titre,description,created_at'),
    requeteToutesCommunes('progressions_chasse', 'commune_id,chasse_id,etape_id,validee_at'),
    requete('photos_enigmes', 'id,indice,created_at'),
    requeteToutesCommunes('enigme_reussites', 'commune_id,enigme_id,distance_metres'),
    requete('photos_du_jour', 'id,created_at,libre_de_droit'),
    requete('events', 'id,titre,date_debut,created_at'),
    requete('event_attendees', 'event_id,actif,created_at'),
    requete('votes_deliberation', 'deliberation_id,choix,created_at'),
    requete('votes', 'sondage_id,choix_id,created_at'),
    requete('bulletin_municipal', 'id,titre,statut,created_at'),
    requete('annuaire', 'id,nom,categorie,created_at'),
    requete('annuaire_responsables', 'fiche_id,statut,created_at'),
    requete('badges_parcours', 'type,nom,village_nom,parcours_titre,rang,niveau,created_at'),
  ]);

  return c.json({
    export_genere_le: new Date().toISOString(),
    profil,
    badges,
    badges_parcours: badgesParcours,
    contenu_publie: {
      articles, posts, comments, alertes,
      coups_de_main: coupsDeMain, chasses_creees: chassesCreees,
      enigmes_creees: enigmesCreees, bulletins, fiche_annuaire: ficheAnnuaire,
      associations_gerees: associationsGerees,
    },
    participation: {
      progressions_chasse: progressionsChasse, enigmes_trouvees: enigmesTrouvees,
      photos_du_jour: photosDuJour, events_crees: events,
      participations_evenements: participationsEvents,
      votes_deliberation: votesDeliberation, votes_sondage: votesSondage,
    },
  });
});

export default app;
