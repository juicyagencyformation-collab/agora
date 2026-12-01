// worker/src/lib/parrainage.ts
// Parrainage (migration 126, validé par Léandre le 2026-11-30) : un habitant invite ses proches
// avec un lien personnel ; le proche s'inscrit dans SA commune (la même ou une autre).
//
// ⚠️ EXCEPTION ENCADRÉE À LA RÈGLE N°2 (isolation entre communes, voir CLAUDE.md) : c'est le seul
// endroit où une inscription dans une commune crédite un compte d'une autre commune. Limites :
// - le code est résolu ici, côté serveur (jamais d'identifiant fourni par le client) ;
// - seules écritures sur l'autre commune : la ligne `parrainages`, les compteurs de parrainage et
//   les XP du parrain (attribuerXp, filtré par SA commune) ;
// - aucune donnée du proche n'est renvoyée au parrain (des nombres, jamais de nom ni de commune) ;
// - comptes Explorateurs et communes de démonstration exclus, des deux côtés.
// Tests : worker/test/parrainage.test.ts. Ne pas réutiliser ce mécanisme pour autre chose.
import { supabaseSelect, supabaseInsert, supabaseUpdate, supabaseCount } from '../db';
import { attribuerXp, XP_ACTIONS } from './gamification';
import { envoyerNotificationAUtilisateurs } from './push';
import { SLUG_EXPLORATEURS } from '../middleware/explorateurs';

export const JOURS_POUR_VALIDER = 3;          // jours de connexion différents du proche
export const PLAFOND_PARRAINAGES_30J = 10;    // parrainages qui rapportent des points, par parrain
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O ni 1/I : se recopie sans erreur
export const FORMAT_CODE = /^[A-HJ-NP-Z2-9]{6}$/;

function nouveauCode(): string {
  const octets = crypto.getRandomValues(new Uint8Array(6));
  return [...octets].map((o) => ALPHABET[o % ALPHABET.length]).join('');
}

// Commune exclue du parrainage : Explorateurs (gens de passage) ou démonstration (acces_libre).
async function communeExclue(env: any, commune_id: string): Promise<boolean> {
  const [commune] = await supabaseSelect(env, 'communes', { select: 'slug,acces_libre', id: `eq.${commune_id}` });
  return !commune || commune.slug === SLUG_EXPLORATEURS || Boolean(commune.acces_libre);
}

// Code personnel du compte, créé au premier besoin (UNIQUE en base : on réessaie en cas de collision).
export async function obtenirCodeParrainage(env: any, commune_id: string, user_id: string): Promise<string | null> {
  const [user] = await supabaseSelect(env, 'users', { select: 'code_parrainage', commune_id: `eq.${commune_id}`, id: `eq.${user_id}` });
  if (!user) return null;
  if (user.code_parrainage) return user.code_parrainage;
  for (let essai = 0; essai < 5; essai++) {
    const code = nouveauCode();
    try {
      await supabaseUpdate(env, 'users', { code_parrainage: code }, { id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
      return code;
    } catch { /* code déjà pris : on en tire un autre */ }
  }
  return null;
}

// Parrain derrière un code (lecture seule, limitée au strict nécessaire).
async function resoudreCode(env: any, code: string) {
  if (!FORMAT_CODE.test(code)) return null;
  const [parrain] = await supabaseSelect(env, 'users', {
    select: 'id,commune_id,email', code_parrainage: `eq.${code}`, compte_supprime_le: 'is.null',
  });
  return parrain ?? null;
}

// Page « rejoindre » ouverte avec ?ami=CODE : la commune du parrain, pour proposer « c'est aussi la
// mienne » en un toucher. Jamais le nom du parrain (il a pu choisir d'apparaître anonyme).
export async function communeDuCode(env: any, code: string) {
  const parrain = await resoudreCode(env, code);
  if (!parrain || await communeExclue(env, parrain.commune_id)) return null;
  const [commune] = await supabaseSelect(env, 'communes', { select: 'nom', id: `eq.${parrain.commune_id}` });
  const [prospect] = await supabaseSelect(env, 'prospects', {
    select: 'id,nom,code_postal,departement', commune_id: `eq.${parrain.commune_id}`, limit: '1',
  });
  return { nom: commune?.nom ?? prospect?.nom ?? null, prospect: prospect ?? null };
}

// À la création du compte du proche : parrainage « en attente ». Ne bloque JAMAIS une inscription.
export async function enregistrerParrainage(env: any, code: string | null | undefined, filleul: { id: string; commune_id: string; email: string }) {
  if (!code) return;
  try {
    const parrain = await resoudreCode(env, code);
    if (!parrain || parrain.id === filleul.id) return;
    // Jamais soi-même : même adresse email (compte ouvert dans un autre village).
    if (String(parrain.email).toLowerCase() === filleul.email.toLowerCase()) return;
    if (await communeExclue(env, parrain.commune_id) || await communeExclue(env, filleul.commune_id)) return;
    // Premier habitant de sa commune ? (aucun autre vrai compte que le sien)
    const autres = await supabaseSelect(env, 'users', {
      select: 'id', commune_id: `eq.${filleul.commune_id}`, id: `neq.${filleul.id}`,
      compte_provisionne: 'not.is.true', compte_visiteur_demo: 'not.is.true', compte_supprime_le: 'is.null', limit: '1',
    });
    await supabaseInsert(env, 'parrainages', {
      commune_id: parrain.commune_id, parrain_id: parrain.id,
      filleul_id: filleul.id, filleul_commune_id: filleul.commune_id,
      meme_commune: parrain.commune_id === filleul.commune_id,
      premier_habitant: autres.length === 0,
    });
    await supabaseUpdate(env, 'users', { parrainage_en_attente: true }, { id: `eq.${filleul.id}`, commune_id: `eq.${filleul.commune_id}` });
  } catch (err) {
    console.warn('Parrainage non enregistré', err);
  }
}

// Appelée à chaque première connexion du jour d'un compte parrainé (gererConnexionQuotidienne) :
// au 3e jour de connexion, le parrainage est validé et les points versés, une seule fois.
export async function validerParrainageSiPret(env: any, commune_id: string, user_id: string) {
  const jours = await supabaseCount(env, 'connexions_journalieres', { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}` });
  if (jours < JOURS_POUR_VALIDER) return null;

  const [parrainage] = await supabaseSelect(env, 'parrainages', {
    select: 'id,commune_id,parrain_id', filleul_id: `eq.${user_id}`, filleul_commune_id: `eq.${commune_id}`, statut: 'eq.en_attente',
  });
  await supabaseUpdate(env, 'users', { parrainage_en_attente: false }, { id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  if (!parrainage) return null;

  const [parrain] = await supabaseSelect(env, 'users', {
    select: 'id', id: `eq.${parrainage.parrain_id}`, commune_id: `eq.${parrainage.commune_id}`, compte_supprime_le: 'is.null',
  });
  if (!parrain) {
    await supabaseUpdate(env, 'parrainages', { statut: 'annule' }, { id: `eq.${parrainage.id}` });
    return null;
  }

  const depuis = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const payesRecemment = await supabaseCount(env, 'parrainages', {
    parrain_id: `eq.${parrain.id}`, statut: 'eq.valide', xp_attribue: 'eq.true', valide_le: `gte.${depuis}`,
  });
  const avecPoints = payesRecemment < PLAFOND_PARRAINAGES_30J;

  // Filtre sur le statut : si deux requêtes arrivent en même temps, une seule valide.
  const [valide] = await supabaseUpdate(env, 'parrainages',
    { statut: 'valide', valide_le: new Date().toISOString(), xp_attribue: avecPoints },
    { id: `eq.${parrainage.id}`, statut: 'eq.en_attente' });
  if (!valide) return null;

  // Compteurs des badges du parrain, recalculés depuis la table (jamais incrémentés à l'aveugle).
  const tous = await supabaseSelect(env, 'parrainages', {
    select: 'filleul_commune_id,premier_habitant', parrain_id: `eq.${parrain.id}`, statut: 'eq.valide',
  });
  // Points progressifs (migration 127) : +40 par proche, bonus au palier atteint (1, 3, 5, 10…).
  const rang = tous.length;
  const palier = PALIERS_PARRAINAGE.find((p) => p.n === rang);
  const xpParrain = avecPoints ? XP_ACTIONS.parrainage_parrain + (palier?.bonus ?? 0) : 0;
  await supabaseUpdate(env, 'parrainages', { xp_parrain: xpParrain, rang }, { id: `eq.${parrainage.id}` });
  await supabaseUpdate(env, 'users', {
    parrainages_valides: tous.length,
    parrainages_communes: new Set(tous.map((p: any) => p.filleul_commune_id)).size,
    parrainages_pionniers: tous.filter((p: any) => p.premier_habitant).length,
    parrainage_a_celebrer: true, // célébration plein écran à sa prochaine ouverture de l'appli
  }, { id: `eq.${parrain.id}`, commune_id: `eq.${parrainage.commune_id}` });

  // attribuerXp avec 0 point vérifie quand même les badges (plafond atteint).
  await attribuerXp(env, parrainage.commune_id, parrain.id, xpParrain);
  // Le parrain est prévenu tout de suite sur son téléphone (jamais le nom du proche).
  await envoyerNotificationAUtilisateurs(env, parrainage.commune_id, [parrain.id],
    '🎉 Un proche vous a rejoint !',
    xpParrain ? `Il utilise Plateforme-Agora grâce à vous : +${xpParrain} XP${palier ? ` et un nouveau badge` : ''}. Ouvrez l'appli pour fêter ça.`
      : 'Il utilise Plateforme-Agora grâce à vous. Ouvrez l\'appli pour voir votre progression.',
    '/index.html?onglet=profil').catch(() => {});
  if (avecPoints) return attribuerXp(env, commune_id, user_id, XP_ACTIONS.parrainage_filleul);
  return null;
}

// Paliers du parrainage : bonus d'XP et badge (mêmes clés que DEFINITIONS_BADGES, gamification.ts).
// Miroir côté navigateur : PALIERS_PARRAINAGE dans frontend/js/profil.js.
export const PALIERS_PARRAINAGE = [
  { n: 1, bonus: 20, badge: 'ambassadeur' },
  { n: 3, bonus: 50, badge: 'messager' },
  { n: 5, bonus: 100, badge: 'grand_ambassadeur' },
  { n: 10, bonus: 200, badge: 'heraut' },
  { n: 15, bonus: 300, badge: 'batisseur_village' },
  { n: 25, bonus: 500, badge: 'phare_village' },
  { n: 50, bonus: 1000, badge: 'fondateur_villages' },
];

// À l'ouverture de l'appli du parrain (GET /me) : les parrainages validés pas encore fêtés, marqués
// comme fêtés (une seule célébration par parrainage, même sur plusieurs appareils).
export async function celebrationsParrainage(env: any, commune_id: string, user_id: string) {
  await supabaseUpdate(env, 'users', { parrainage_a_celebrer: false }, { id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  const lignes = await supabaseUpdate(env, 'parrainages', { celebre_le: new Date().toISOString() }, {
    parrain_id: `eq.${user_id}`, commune_id: `eq.${commune_id}`, statut: 'eq.valide', celebre_le: 'is.null',
  });
  if (!lignes.length) return null;
  const [user] = await supabaseSelect(env, 'users', { select: 'parrainages_valides', id: `eq.${user_id}`, commune_id: `eq.${commune_id}` });
  return {
    nouveaux: lignes.length,
    xp: lignes.reduce((s: number, l: any) => s + (l.xp_parrain ?? 0), 0),
    total: user?.parrainages_valides ?? lignes.length,
    paliers: lignes.map((l: any) => PALIERS_PARRAINAGE.find((p) => p.n === l.rang)).filter(Boolean),
  };
}

// Ce que le parrain voit dans son profil : des nombres, jamais d'identité ni de commune.
export async function statsParrainage(env: any, commune_id: string, user_id: string) {
  const lignes = await supabaseSelect(env, 'parrainages', {
    select: 'statut,meme_commune', parrain_id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
  });
  const valides = lignes.filter((l: any) => l.statut === 'valide');
  return {
    valides: valides.length,
    dans_mon_village: valides.filter((l: any) => l.meme_commune).length,
    ailleurs: valides.filter((l: any) => !l.meme_commune).length,
    en_attente: lignes.filter((l: any) => l.statut === 'en_attente').length,
  };
}
