// worker/src/routes/decouverte.ts
// Seule route de toute l'app qui lit délibérément à travers plusieurs communes.
// Exception strictement scopée : uniquement les communes ayant activé partage_regional,
// uniquement les événements officiels et ceux des associations validées par leur mairie
// (décision de Léandre du 2026-11-10, migration 102 — jamais ceux d'un simple habitant, jamais
// un événement masqué après signalement), aucune authentification
// requise (page publique, gratuite, ouverte à tous — y compris aux habitants de communes
// qui n'utilisent pas encore Agora).
import { Hono } from 'hono';
import { z } from 'zod';
import { sign } from '@tsndr/cloudflare-worker-jwt';
import { setCookie } from 'hono/cookie';
import { supabaseSelect, supabaseInsert, supabaseUpdate } from '../db';
import { FORMAT_CODE, communeDuCode, enregistrerParrainage } from '../lib/parrainage';
import { verifierEveilVillage } from '../lib/eveil-village';
import { evenementsTourisme } from '../lib/agenda-tourisme';
import { distanceMetres } from '../lib/geo';
import { hasherMotDePasse } from '../lib/password';
import { OPTIONS_COOKIE } from '../lib/securite';
import { hasherToken, genererRefreshToken } from '../auth';
import { genererSlugUnique } from '../backoffice/prospection';
import { SLUGS_COMMUNES_TEST } from '../lib/communes-test';
import { chargerOngletsGratuits, appliquerOngletsSurCommune } from '../backoffice/administration';
import { emailConfirmationActivationHtml } from '../backoffice/email-commune';
import { envoyerEmail } from '../lib/email';
import { sanitizeHtml } from '../lib/sanitize';
import { idsPartagesMasques } from '../lib/moderation-publications';
import { texteDepuisHtml } from '../lib/eml';
import { jetonTurnstileValide, saisieTropRapide, plafondDemandesRejoindreAtteint } from '../lib/anti-robots';

const DUREE_TOKEN_ACTIVATION_MS = 48 * 3600 * 1000;

const app = new Hono();

function echapper(s: string): string {
  return s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]!));
}

// Distance à vol d'oiseau importée depuis lib/geo.ts (voir plus haut)

// Communes participantes autour d'un point : nationales (toujours) + locales dans le rayon, hors
// commune appelante. Partagé par /evenements et /actualites.
async function communesAutour(env: any, lat: number, lng: number, rayonKm: number, exclureSlug: string | undefined, avecNationales: boolean) {
  const toutesCommunes = await supabaseSelect(env, 'communes', {
    select: 'id,nom,slug,lat,lng,niveau_national', partage_regional: 'eq.true',
  });
  const communes = exclureSlug ? toutesCommunes.filter((commune: any) => commune.slug !== exclureSlug) : toutesCommunes;
  const nationales = avecNationales
    ? communes.filter((commune: any) => commune.niveau_national).map((commune: any) => ({ ...commune, distance_km: null }))
    : [];
  // Number(...) en défense : PostgREST peut renvoyer un numeric sous forme de chaîne.
  const locales = communes
    .filter((commune: any) => !commune.niveau_national && commune.lat != null && commune.lng != null)
    .map((commune: any) => ({
      ...commune,
      distance_km: Math.round(distanceMetres(lat, lng, Number(commune.lat), Number(commune.lng)) / 1000),
    }))
    .filter((commune: any) => !isNaN(commune.distance_km) && commune.distance_km <= rayonKm);
  return [...nationales, ...locales];
}

// Publications masquées « chez nous » par la commune appelante (migration 122).
async function masquesPour(env: any, slug: string | undefined) {
  if (!slug) return idsPartagesMasques(env, null);
  const [commune] = await supabaseSelect(env, 'communes', { select: 'id', slug: `eq.${slug}` });
  return idsPartagesMasques(env, commune?.id ?? null);
}

// GET /actualites — actualités que les communes voisines ont choisi de partager (case « Partager
// avec les communes voisines », migration 122) : mairie, associations, commerces. Jamais une
// commune nationale (les articles de la commune éditoriale ne vont jamais dans le fil des communes),
// jamais une actualité masquée ou archivée, 30 derniers jours seulement.
app.get('/actualites', async (c) => {
  const lat = parseFloat(c.req.query('lat') || '');
  const lng = parseFloat(c.req.query('lng') || '');
  const rayonKm = Math.min(parseFloat(c.req.query('rayon') || '20') || 20, 100);
  const exclureSlug = c.req.query('exclure');
  if (isNaN(lat) || isNaN(lng)) return c.json({ erreur: 'Position (lat, lng) requise' }, 400);
  try {
    const communesProches = await communesAutour(c.env, lat, lng, rayonKm, exclureSlug, false);
    if (!communesProches.length) return c.json({ actualites: [], communes_participantes: 0 });
    const [articles, masques] = await Promise.all([
      supabaseSelect(c.env, 'articles', {
        select: 'id,commune_id,titre,contenu_html,created_at,fiche_id',
        commune_id: `in.(${communesProches.map((x: any) => x.id).join(',')})`,
        section: 'eq.actualites', statut: 'eq.visible', archive: 'eq.false', partage_autour: 'eq.true',
        created_at: `gte.${new Date(Date.now() - 30 * 86400000).toISOString()}`,
        order: 'created_at.desc', limit: '40',
      }),
      masquesPour(c.env, exclureSlug),
    ]);
    const visibles = articles.filter((a: any) => !masques.articles.has(a.id));
    const ids = visibles.map((a: any) => a.id);
    const idsFiches = [...new Set(visibles.map((a: any) => a.fiche_id).filter(Boolean))];
    const [images, fiches] = await Promise.all([
      ids.length ? supabaseSelect(c.env, 'article_images', { select: 'article_id,url,ordre,texte_alternatif', article_id: `in.(${ids.join(',')})`, order: 'ordre.asc' }) : [],
      idsFiches.length ? supabaseSelect(c.env, 'annuaire', { select: 'id,nom,categorie', id: `in.(${idsFiches.join(',')})` }) : [],
    ]);
    const actualites = visibles.map(({ contenu_html, fiche_id, ...a }: any) => {
      const commune = communesProches.find((x: any) => x.id === a.commune_id);
      const fiche = fiche_id ? fiches.find((f: any) => f.id === fiche_id) : null;
      const texte = texteDepuisHtml(sanitizeHtml(contenu_html ?? '')).replace(/\s+/g, ' ').trim();
      return {
        ...a,
        extrait: texte.length > 400 ? `${texte.slice(0, 397)}…` : texte,
        image_url: images.find((i: any) => i.article_id === a.id)?.url ?? null,
        // Accessibilité (lot 3) : description de la photo écrite par l'auteur, sinon null.
        image_texte_alternatif: images.find((i: any) => i.article_id === a.id)?.texte_alternatif ?? null,
        association_nom: fiche?.nom ?? null,
        association_categorie: fiche?.categorie ?? null,
        commune_nom: commune?.nom, commune_slug: commune?.slug, commune_distance_km: commune?.distance_km,
      };
    });
    return c.json({ actualites, communes_participantes: communesProches.length });
  } catch (err) {
    console.error('Erreur /decouverte/actualites :', err);
    return c.json({ erreur: 'Impossible de charger les actualités pour le moment.' }, 500);
  }
});

app.get('/evenements', async (c) => {
  const lat = parseFloat(c.req.query('lat') || '');
  const lng = parseFloat(c.req.query('lng') || '');
  const rayonKm = Math.min(parseFloat(c.req.query('rayon') || '20'), 100);
  // Slug de la commune appelante, transmis par le client (window.COMMUNE_SLUG) — cette route
  // est publique et sans résolution de tenant, donc rien d'autre ne permet de savoir "d'où"
  // vient l'appel. But : ne jamais afficher sa propre commune dans "Autour de moi", déjà
  // visible dans l'onglet Agenda local juste à côté.
  const exclureSlug = c.req.query('exclure');
  if (isNaN(lat) || isNaN(lng)) return c.json({ erreur: 'Position (lat, lng) requise' }, 400);

  try {
    // Fêtes et manifestations des offices de tourisme (DATAtourisme, migration 133) : autour de la
    // commune appelante, avec cache ; jamais bloquant.
    const promesseTourisme = evenementsTourisme(c.env, exclureSlug, rayonKm).catch(() => []);
    // Communes "nationales" toujours (sans distance), communes locales dans le rayon — voir communesAutour.
    const communesProches = await communesAutour(c.env, lat, lng, rayonKm, exclureSlug, true);
    if (!communesProches.length) {
      return c.json({ evenements: [], communes_participantes: 0, evenements_tourisme: await promesseTourisme });
    }

    const idsCommunes = communesProches.map((commune: any) => commune.id);
    const masques = await masquesPour(c.env, exclureSlug);
    const evenementsBruts = await supabaseSelect(c.env, 'events', {
      select: 'id,commune_id,titre,description,lieu,lat,lng,photo_url,photo_texte_alternatif,date_debut,date_fin,fiche_id',
      commune_id: `in.(${idsCommunes.join(',')})`,
      or: '(officiel.eq.true,fiche_id.not.is.null)',
      statut: 'eq.visible',
      partage_autour: 'eq.true',
      date_fin: `gte.${new Date().toISOString()}`,
      order: 'date_debut.asc',
    });
    // « Masquer chez nous » (migration 122) : la commune appelante ne voit plus ces événements.
    const evenements = evenementsBruts.filter((e: any) => !masques.events.has(e.id));

    // Nom de l'association organisatrice (« Comité des fêtes · Eaucourt ») — une seule requête.
    const idsFiches = [...new Set(evenements.map((e: any) => e.fiche_id).filter(Boolean))];
    const fiches = idsFiches.length ? await supabaseSelect(c.env, 'annuaire', {
      select: 'id,nom,categorie', id: `in.(${idsFiches.join(',')})`,
    }) : [];

    const result = evenements.map(({ fiche_id, ...e }: any) => {
      const commune = communesProches.find((c: any) => c.id === e.commune_id);
      return {
        ...e,
        association_nom: fiche_id ? (fiches.find((f: any) => f.id === fiche_id)?.nom ?? null) : null,
        association_categorie: fiche_id ? (fiches.find((f: any) => f.id === fiche_id)?.categorie ?? null) : null,
        commune_nom: commune?.nom,
        commune_slug: commune?.slug,
        commune_distance_km: commune?.distance_km,
        commune_nationale: !!commune?.niveau_national,
      };
    });

    return c.json({ evenements: result, communes_participantes: communesProches.length, evenements_tourisme: await promesseTourisme });
  } catch (err) {
    console.error('Erreur /decouverte/evenements :', err);
    return c.json({ erreur: 'Impossible de charger les événements pour le moment.' }, 500);
  }
});

// ===================== Inscription citoyenne en self-service (page publique "rejoindre") =====================
// Page publique de plateforme-agora.fr où n'importe quel habitant cherche sa commune et crée
// gratuitement son compte CITOYEN — sans attendre un email de prospection — voir
// frontend/rejoindre.html. S'appuie sur les 17 000+ communes déjà en base (table prospects,
// alimentée par la prospection), jamais d'API externe.
//
// Rôle toujours 'citoyen' ici, jamais 'admin' (décision explicite de Léandre, 2026-10-08, après
// une 1re version qui créait un compte admin) : n'importe qui peut télécharger l'appli pour sa
// commune, qu'elle ait déjà une mairie active sur Agora ou non — aucun "garde-fou anti-
// détournement" n'est donc nécessaire ici, un compte citoyen n'a aucun pouvoir à voler. La seule
// protection nécessaire est le doublon (même email déjà inscrit sur cette commune), gérée comme
// POST /:slug/auth/register.

// Filtre de recherche d'une commune : par code postal si la saisie n'est faite que de chiffres
// (2 à 5, en préfixe — « 031 » propose déjà, « 80132 » renvoie les 19 communes qui le partagent),
// sinon par nom. Ajouté le 2026-10-23 : un habitant de Montluçon a tapé « 03100 », rien trouvé,
// et a fini par envoyer une « demande d'activation » alors que sa commune existait déjà.
// Limite : prospects.code_postal ne contient que le code PRINCIPAL de chaque commune.
export function filtreRechercheCommune(q: string): Record<string, string> {
  if (/^\d{2,5}$/.test(q)) return { code_postal: `like.${q}*`, order: 'code_postal.asc,nom.asc', limit: '60' }; // un code postal peut desservir plus de 30 communes (60240 : 40+)
  return { nom: `imatch.${motifNomCommune(q)}`, order: 'nom.asc', limit: '10' };
}

// Nom de commune tapé « comme on peut » (2026-11-03, demande de Léandre) → expression régulière
// PostgREST (imatch = ~* insensible à la casse) : espaces, tirets et apostrophes deviennent « .* »,
// et chaque lettre accentuable accepte ses variantes — « fay les etangs » trouve
// « Fay-les-Étangs », « saint ouen l aumone » trouve « Saint-Ouen-l'Aumône ». Sans changement de
// base (pas de colonne normalisée ni d'extension unaccent). La saisie est réduite à lettres et
// chiffres avant d'être transformée : aucun caractère spécial de regex ne peut passer.
const VARIANTES_ACCENTS: Record<string, string> = {
  a: 'aàâäÀÂÄ', c: 'cçÇ', e: 'eéèêëÉÈÊË', i: 'iîïÎÏ', o: 'oôöÔÖ', u: 'uùûüÙÛÜ', y: 'yÿŸ',
};
export function motifNomCommune(q: string): string {
  const mots = q.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  // Saisie sans lettre ni chiffre : un motif qui ne correspond à rien plutôt qu'à tout.
  if (!mots.length) return '^$';
  return mots.map((mot) => [...mot].map((l) => (VARIANTES_ACCENTS[l] ? `[${VARIANTES_ACCENTS[l]}]` : l)).join('')).join('.*');
}

// GET /decouverte/communes/rechercher?q=... — recherche publique par nom ou code postal, aucune
// authentification. ?insee=<code INSEE> (2026-11-30) : la commune exacte, pour le QR code de
// l'affiche envoyée à une mairie (plateforme-agora.fr/?c=<insee>, page déjà à son nom).
app.get('/communes/rechercher', async (c) => {
  // population et espace_pret servent à la page d'accueil (prix et message personnalisés dès la
  // recherche) ; commune_id lui-même n'est jamais renvoyé, seulement son existence.
  const colonnes = 'id,nom,code_postal,departement,population,commune_id';
  const insee = (c.req.query('insee') || '').trim().toUpperCase();
  if (insee) {
    if (!/^(\d{5}|2[AB]\d{3})$/.test(insee)) return c.json({ resultats: [] });
    const trouves = await supabaseSelect(c.env, 'prospects', { select: colonnes, code_insee: `eq.${insee}`, limit: '1' });
    return c.json({ resultats: await avecSlugs(c.env, trouves) });
  }
  const q = (c.req.query('q') || '').trim().slice(0, 100);
  if (q.length < 2) return c.json({ resultats: [] });

  const filtre = filtreRechercheCommune(q);
  // Par nom : les communes qui COMMENCENT par la saisie d'abord (« fay » → Fay-les-Étangs avant
  // Belfays), complétées par celles qui la contiennent.
  const debut = filtre.nom
    ? await supabaseSelect(c.env, 'prospects', { select: colonnes, nom: `imatch.^${motifNomCommune(q)}`, order: 'nom.asc', limit: filtre.limit })
    : [];
  const autres = debut.length < Number(filtre.limit) ? await supabaseSelect(c.env, 'prospects', { select: colonnes, ...filtre }) : [];
  const vus = new Set<string>();
  const prospects = [...debut, ...autres].filter((p: any) => !vus.has(p.id) && vus.add(p.id)).slice(0, Number(filtre.limit));
  return c.json({ resultats: await avecSlugs(c.env, prospects) });
});

// slug de l'espace (déjà public : c'est l'adresse plateforme-agora.fr/<slug>/) pour le bouton
// « J'habite ici » de l'accueil, qui mène droit à l'inscription (2026-11-06). Communes de test
// jamais proposées : un habitant ne doit pas s'y inscrire par erreur. commune_id jamais renvoyé.
async function avecSlugs(env: any, prospects: any[]) {
  const ids = prospects.map((p: any) => p.commune_id).filter(Boolean);
  const espaces = ids.length ? await supabaseSelect(env, 'communes', { select: 'id,slug', id: `in.(${ids.join(',')})` }) : [];
  const slugs = new Map(espaces.filter((e: any) => !SLUGS_COMMUNES_TEST.includes(e.slug)).map((e: any) => [e.id, e.slug]));
  return prospects.map(({ commune_id, ...p }: any) => ({
    ...p, espace_pret: Boolean(commune_id), slug: slugs.get(commune_id) ?? null,
  }));
}

const demandeAccesSchema = z.object({
  email: z.string().email(),
  consentement_rgpd: z.literal(true),
  // Piège à robots (honeypot), même principe que POST /:slug/auth/register.
  site_web: z.string().optional(),
  // Lien d'invitation d'un proche (?ami=CODE, migration 126) : gardé avec la demande, résolu à la
  // création du compte (lib/parrainage.ts).
  code_ami: z.string().regex(FORMAT_CODE).optional(),
});

// GET /decouverte/parrainage/:code — page « rejoindre » ouverte avec ?ami=CODE : la commune du
// proche qui invite, pour proposer « c'est aussi la mienne » en un toucher. Jamais son nom.
app.get('/parrainage/:code', async (c) => {
  const code = c.req.param('code').toUpperCase();
  if (!FORMAT_CODE.test(code)) return c.json({ erreur: 'Code invalide' }, 400);
  const commune = await communeDuCode(c.env, code);
  if (!commune) return c.json({ erreur: 'Invitation introuvable' }, 404);
  return c.json(commune);
});

// POST /decouverte/communes/:prospectId/demander-acces — le visiteur ne fait que renseigner son
// email. AUCUN compte n'est créé ici (zéro mot de passe choisi à ce stade, contrairement à la
// prospection par email vers les mairies où le "zéro friction" s'applique à l'activation
// elle-même, voir activerCommuneGratuite dans prospection.ts) : juste un jeton de confirmation
// (table activations_libres, migration 079) et un email avec un lien — décision explicite de
// Léandre le 2026-10-08, après une 1re version qui créait le compte trop tôt avec un nom
// générique. Le vrai compte n'est créé qu'au clic + à la validation du formulaire (voir
// POST /communes/activation/:token/creer-compte plus bas).
// Depuis le 2026-11-06 (migration 100) : RIEN n'est créé ici, pas même l'espace de la commune s'il
// n'existe pas encore — il ne l'est qu'au clic sur le lien (ouvrirEspaceDepuisProspect). Avant, un
// robot pouvait ouvrir des espaces en masse. Protégé en plus par Turnstile, le temps de saisie et un
// plafond global de demandes par jour (quota d'emails), voir lib/anti-robots.ts.
app.post('/communes/:prospectId/demander-acces', async (c) => {
  const brut = await c.req.json().catch(() => null);
  const body = demandeAccesSchema.safeParse(brut);
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const data = body.data;
  // Pièges à robots (champ caché, formulaire rempli en un éclair) : faux succès, rien créé.
  if (data.site_web || saisieTropRapide(brut?.duree_saisie_ms)) return c.json({ ok: true });
  if (!(await jetonTurnstileValide(c, brut?.turnstile, 'rejoindre'))) {
    return c.json({ erreur: 'La vérification anti-robot a échoué : rechargez la page et réessayez.' }, 403);
  }
  if (await plafondDemandesRejoindreAtteint(c.env)) {
    return c.json({ erreur: 'Beaucoup de demandes aujourd’hui : réessayez demain, ou écrivez-nous à contact@plateforme-agora.fr.' }, 429);
  }

  const prospectId = c.req.param('prospectId');
  const [prospect] = await supabaseSelect(c.env, 'prospects', {
    select: 'id,nom,commune_id',
    id: `eq.${prospectId}`,
  });
  if (!prospect) return c.json({ erreur: 'Commune introuvable' }, 404);

  const email = data.email.trim().toLowerCase();
  const token = genererRefreshToken();
  await supabaseInsert(c.env, 'activations_libres', {
    commune_id: prospect.commune_id || null, prospect_id: prospect.id, email,
    code_ami: data.code_ami ?? null,
    token_hash: await hasherToken(token),
    expires_at: new Date(Date.now() + DUREE_TOKEN_ACTIVATION_MS).toISOString(),
  });

  const lienConfirmation = `${c.env.FRONTEND_URL}/rejoindre.html?token=${token}`;
  const html = emailConfirmationActivationHtml(prospect.nom, lienConfirmation);
  await envoyerEmail(c.env, email, `Confirmez la création de votre compte — ${prospect.nom}`, html);

  return c.json({ ok: true });
});

// GET /decouverte/communes/activation/:token — appelée par rejoindre.html quand elle est ouverte
// avec ?token=... : vérifie le jeton et renvoie de quoi afficher le formulaire de création
// (nom de la commune), sans jamais révéler l'email en clair dans l'URL.
app.get('/communes/activation/:token', async (c) => {
  const token = c.req.param('token');
  const [activation] = await supabaseSelect(c.env, 'activations_libres', {
    select: 'id,commune_id,prospect_id,email,expires_at,utilise_le',
    token_hash: `eq.${await hasherToken(token)}`,
  });
  if (!activation || activation.utilise_le || new Date(activation.expires_at) < new Date()) {
    return c.json({ erreur: 'Ce lien n\'est plus valable. Refaites une demande depuis la page Rejoindre.' }, 410);
  }
  // Commune pas encore ouverte : son nom vient de la fiche prospect.
  const [lieu] = activation.commune_id
    ? await supabaseSelect(c.env, 'communes', { select: 'nom', id: `eq.${activation.commune_id}` })
    : await supabaseSelect(c.env, 'prospects', { select: 'nom', id: `eq.${activation.prospect_id}` });
  return c.json({ nom_commune: lieu?.nom, email: activation.email });
});

const creationCompteSchema = z.object({
  prenom: z.string().min(1).max(100),
  nom: z.string().min(1).max(100),
  mot_de_passe: z.string().min(6),
  consentement_rgpd: z.literal(true),
  age_minimum: z.literal(true),
  site_web: z.string().optional(),
});

// POST /decouverte/communes/activation/:token/creer-compte — seule route de tout ce flux qui crée
// réellement un compte, toujours role='citoyen' (voir le commentaire en tête de section), avec le
// prénom/nom/mot de passe choisis par la personne elle-même. Connexion automatique immédiate à la
// validation, comme POST /:slug/auth/register — légitime ici car l'email a déjà été confirmé par
// le clic du lien.
app.post('/communes/activation/:token/creer-compte', async (c) => {
  const token = c.req.param('token');
  const body = creationCompteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  const data = body.data;
  if (data.site_web) return c.json({ ok: true, slug: '' }, 201); // honeypot

  const [activation] = await supabaseSelect(c.env, 'activations_libres', {
    select: 'id,commune_id,prospect_id,email,expires_at,utilise_le,code_ami',
    token_hash: `eq.${await hasherToken(token)}`,
  });
  if (!activation || activation.utilise_le || new Date(activation.expires_at) < new Date()) {
    return c.json({ erreur: 'Ce lien n\'est plus valable. Refaites une demande depuis la page Rejoindre.' }, 410);
  }

  // Email confirmé par le clic : c'est seulement maintenant qu'un espace pas encore ouvert l'est.
  const communeId = activation.commune_id || await ouvrirEspaceDepuisProspect(c.env, activation.prospect_id);
  const [commune] = await supabaseSelect(c.env, 'communes', { select: 'slug', id: `eq.${communeId}` });
  if (!commune) return c.json({ erreur: 'Commune introuvable' }, 404);

  // Même garde-fou que POST /:slug/auth/register : un compte existe déjà avec cet email sur
  // cette commune (ex. deux clics sur le même lien) — jamais de doublon silencieux.
  const [existant] = await supabaseSelect(c.env, 'users', {
    select: 'id', commune_id: `eq.${communeId}`, email: `ilike.${activation.email}`,
  });
  if (existant) {
    return c.json({ erreur: 'Un compte existe déjà avec cet email. Connectez-vous plutôt.' }, 400);
  }

  const password_hash = await hasherMotDePasse(data.mot_de_passe);
  const [nouveauCompte] = await supabaseInsert(c.env, 'users', {
    commune_id: communeId, email: activation.email, password_hash,
    prenom: data.prenom, nom: data.nom, role: 'citoyen',
    consentement_rgpd_le: new Date().toISOString(),
  });
  const userId = nouveauCompte.id;

  await supabaseUpdate(c.env, 'activations_libres', { utilise_le: new Date().toISOString() }, { id: `eq.${activation.id}` });
  // Invitation d'un proche (migration 126) : parrainage « en attente », jamais bloquant.
  await enregistrerParrainage(c.env, activation.code_ami, { id: userId, commune_id: communeId, email: activation.email });
  // « Éveillez votre village » (migration 130) : paliers atteints grâce à ce nouvel habitant.
  await verifierEveilVillage(c.env, communeId);

  // Connexion automatique, même mécanisme que POST /:slug/auth/register.
  const accessToken = await sign(
    { user_id: userId, commune_id: communeId, role: 'citoyen', exp: Math.floor(Date.now() / 1000) + 900 },
    c.env.JWT_SECRET,
  );
  const refreshToken = genererRefreshToken();
  await supabaseInsert(c.env, 'refresh_tokens', {
    commune_id: communeId, user_id: userId,
    token_hash: await hasherToken(refreshToken),
    expires_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
  });
  setCookie(c, 'agora_access', accessToken, { ...OPTIONS_COOKIE, maxAge: 900 });
  setCookie(c, 'agora_refresh', refreshToken, { ...OPTIONS_COOKIE, maxAge: 30 * 24 * 3600 });

  return c.json({ ok: true, slug: commune.slug }, 201);
});

// Ouvre l'espace d'une commune à partir de sa fiche prospect (ou renvoie celui qui existe déjà) :
// espace CITOYEN (espace_officiel = false par défaut) avec les modules du palier gratuit.
async function ouvrirEspaceDepuisProspect(env: any, prospectId: string | null): Promise<string | null> {
  if (!prospectId) return null;
  const [prospect] = await supabaseSelect(env, 'prospects', {
    select: 'id,nom,population,lat,lng,departement,contact_email,commune_id', id: `eq.${prospectId}`,
  });
  if (!prospect) return null;
  if (prospect.commune_id) return prospect.commune_id;
  const [commune] = await supabaseInsert(env, 'communes', {
    nom: prospect.nom, slug: await genererSlugUnique(env, prospect.nom),
    population: prospect.population ?? null,
    lat: prospect.lat ?? null, lng: prospect.lng ?? null,
    departement: prospect.departement ?? null,
    contact_email: prospect.contact_email ?? null,
    forfait: 'Gratuit', niveau_national: false,
  });
  await appliquerOngletsSurCommune(env, commune.id, await chargerOngletsGratuits(env));
  await supabaseUpdate(env, 'prospects', { commune_id: commune.id }, { id: `eq.${prospect.id}` });
  return commune.id;
}

const demandeManquanteSchema = z.object({
  nom_commune: z.string().min(1).max(200),
  email_demandeur: z.string().email().optional(),
  site_web: z.string().optional(),
});

// POST /decouverte/communes/demande-manquante — village introuvable dans la recherche : envoie
// une demande par email, remplace l'ancien lien mailto brut de accueil.html.
// GET /decouverte/articles/:id — article lisible SANS compte, pour la page publique
// plateforme-agora.fr/lire/<id> (décision de Léandre du 2026-11-10) : lien à partager sur
// Facebook/Instagram à la place d'un lien vers l'appli d'une commune, qui ferait s'inscrire des
// lecteurs dans la mauvaise commune. UNIQUEMENT les articles de la commune éditoriale
// 'plateforme-agora', jamais ceux d'un village (et ces articles n'apparaissent jamais dans le fil
// des communes — décision du même jour). Visibles seulement, colonnes listées, HTML re-nettoyé.
export const SLUG_COMMUNE_EDITORIALE = 'plateforme-agora';

app.get('/articles/:id', async (c) => {
  const id = z.string().uuid().safeParse(c.req.param('id'));
  if (!id.success) return c.json({ erreur: 'Article introuvable' }, 404);
  try {
    const [commune] = await supabaseSelect(c.env, 'communes', { select: 'id', slug: `eq.${SLUG_COMMUNE_EDITORIALE}` });
    if (!commune) return c.json({ erreur: 'Article introuvable' }, 404);
    const [article] = await supabaseSelect(c.env, 'articles', {
      select: 'id,titre,contenu_html,created_at',
      commune_id: `eq.${commune.id}`, id: `eq.${id.data}`, section: 'eq.actualites', statut: 'eq.visible',
    });
    if (!article) return c.json({ erreur: 'Article introuvable' }, 404);
    const images = await supabaseSelect(c.env, 'article_images', {
      select: 'url,texte_alternatif', commune_id: `eq.${commune.id}`, article_id: `eq.${article.id}`, order: 'ordre.asc',
    });
    return c.json({
      article: {
        id: article.id, titre: article.titre, created_at: article.created_at,
        contenu_html: sanitizeHtml(article.contenu_html ?? ''), images: images.map((i: any) => i.url),
        // Même ordre que images (accessibilité, lot 3) : description de chaque photo, ou null.
        images_textes_alternatifs: images.map((i: any) => i.texte_alternatif ?? null),
      },
    }, 200, { 'Cache-Control': 'public, max-age=300' });
  } catch (err) {
    console.error('Erreur /decouverte/articles :', err);
    return c.json({ erreur: 'Article indisponible pour le moment' }, 500);
  }
});

app.post('/communes/demande-manquante', async (c) => {
  const body = demandeManquanteSchema.safeParse(await c.req.json());
  if (!body.success) return c.json({ erreur: body.error.flatten() }, 400);
  if (body.data.site_web) return c.json({ ok: true });

  await envoyerEmail(
    c.env, 'contact@plateforme-agora.fr', `Demande d'activation gratuite — ${body.data.nom_commune}`,
    `<p>Commune demandée : <strong>${echapper(body.data.nom_commune)}</strong></p>` +
    (body.data.email_demandeur
      ? `<p>Email du demandeur : ${echapper(body.data.email_demandeur)}</p>`
      : '<p>Aucun email fourni par le demandeur.</p>'),
  );
  return c.json({ ok: true });
});

export default app;
