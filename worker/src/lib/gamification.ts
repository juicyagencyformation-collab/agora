// worker/src/lib/gamification.ts
// Toute attribution d'XP passe EXCLUSIVEMENT par ce fichier, appelé depuis les routes
// après qu'une action légitime a été validée côté serveur. Le client ne peut jamais
// déclencher ces fonctions directement — il n'existe aucune route "POST /xp".
import { supabaseSelect, supabaseUpdate, supabaseInsert, supabaseCount } from '../db';
import { validerParrainageSiPret } from './parrainage';

export const XP_ACTIONS = {
  connexion_quotidienne: 5,
  publier_post: 10,
  voter_sondage: 5,
  signaler_alerte: 10,
  participer_evenement: 5,
  valider_etape_chasse: 20,
  terminer_parcours: 50, // bonus de fin de parcours (chasse ou balade), une fois par parcours et par joueur
  publier_annonce: 5,
  valider_photo: 1,
  signalement_confirme: 15,
  trouver_enigme: 15,
  lire_article: 1,
  lire_loi: 1,
  voter_loi: 5,
  evenement_succes: 15,
  // Parrainage (migration 126) : versé quand le proche s'est servi de l'appli 3 jours différents.
  parrainage_parrain: 40, // + bonus de palier (PALIERS_PARRAINAGE, lib/parrainage.ts)
  parrainage_filleul: 20,
  premiers_pas_termines: 30, // bonus unique quand les 6 missions de « Mes premiers pas » sont faites
  question_du_jour: 2, // une réponse par jour (migration 129)
  quiz_participation: 1, // + quiz_bonne_reponse par bonne réponse, un quiz par jour
  quiz_bonne_reponse: 2,
  enigme_trouvee_par_autre: 3, // l'auteur d'une énigme, une fois par joueur qui la trouve (migration 128)
  // Géocachettes (migration 138) : une fois par cachette et par joueur ; la personne qui l'a cachée
  // gagne un peu à chaque trouvaille (plafond par jour, lib/geocachettes.ts), rien à la création.
  trouver_geocachette: 30,
  geocachette_trouvee_par_autre: 5,
  // Objets voyageurs (migration 139) : un dépôt récompensé par objet, cachette et joueur (règle 6) ;
  // la personne qui a créé l'objet gagne un peu à chaque étape (plafond par jour, lib/geocachettes-objets.ts).
  deposer_objet_voyageur: 10,
  objet_voyageur_depose_par_autre: 3,
};

// Progression triangulaire : niveau n atteint à partir de 50*n*(n+1)/2 XP cumulés.
export function xpRequisPourNiveau(niveau: number): number {
  return 50 * niveau * (niveau + 1) / 2;
}

export function niveauDepuisXp(xp: number): number {
  let n = 1;
  while (xp >= xpRequisPourNiveau(n)) n++;
  return n;
}

export async function attribuerXp(env: any, commune_id: string, user_id: string, montant: number): Promise<{ xp_gagne: number; nouveaux_badges: string[]; niveau: number; monte_de_niveau: boolean }> {
  const [user] = await supabaseSelect(env, 'users', {
    select: 'xp', commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  if (!user) return { xp_gagne: 0, nouveaux_badges: [], niveau: 1, monte_de_niveau: false };
  const ancienXp = user.xp ?? 0;
  const nouveauXp = ancienXp + montant;
  const niveauAvant = niveauDepuisXp(ancienXp);
  const nouveauNiveau = niveauDepuisXp(nouveauXp);
  await supabaseUpdate(env, 'users', { xp: nouveauXp, niveau: nouveauNiveau }, { id: `eq.${user_id}` });
  const nouveauxBadges = await verifierBadges(env, commune_id, user_id);
  return { xp_gagne: montant, nouveaux_badges: nouveauxBadges, niveau: nouveauNiveau, monte_de_niveau: nouveauNiveau > niveauAvant };
}

// Incrémente un compteur permanent sur le profil (ex: validations_donnees, signalements_confirmes).
// Ces compteurs ne sont jamais recalculés en comptant des lignes, car ces dernières
// sont purgées régulièrement (photos éphémères) — seul un compteur persistant est fiable
// pour des badges à progression longue.
export async function incrementerCompteurUtilisateur(env: any, commune_id: string, user_id: string, colonne: string, montant = 1) {
  const [user] = await supabaseSelect(env, 'users', {
    select: colonne, commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  if (!user) return;
  const nouvelleValeur = (user[colonne] ?? 0) + montant;
  await supabaseUpdate(env, 'users', { [colonne]: nouvelleValeur }, { id: `eq.${user_id}` });
}

export async function gererConnexionQuotidienne(env: any, commune_id: string, user_id: string): Promise<{ nouveaux_badges: string[]; niveau: number; monte_de_niveau: boolean; streak_actuel: number; streak_du_jour: boolean; parrainage_a_celebrer?: boolean }> {
  // streak_du_jour = true seulement quand la série vient d'être comptée sur CET appel (1re
  // ouverture du jour) → sert au client à afficher l'animation de série une fois par jour.
  const vide = { nouveaux_badges: [] as string[], niveau: 1, monte_de_niveau: false, streak_actuel: 0, streak_du_jour: false };
  const [user] = await supabaseSelect(env, 'users', {
    select: 'streak_actuel,streak_record,derniere_connexion_streak,parrainage_en_attente,parrainage_a_celebrer',
    commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  if (!user) return vide;

  const aujourdhui = new Date().toISOString().slice(0, 10);
  // parrainage_a_celebrer (migration 127) : GET /me ira chercher la célébration du parrainage.
  if (user.derniere_connexion_streak === aujourdhui) return { ...vide, streak_actuel: user.streak_actuel ?? 0, parrainage_a_celebrer: Boolean(user.parrainage_a_celebrer) }; // déjà comptabilisée aujourd'hui

  let nouveauStreak = 1;
  if (user.derniere_connexion_streak) {
    const hier = new Date();
    hier.setDate(hier.getDate() - 1);
    if (user.derniere_connexion_streak === hier.toISOString().slice(0, 10)) {
      nouveauStreak = (user.streak_actuel ?? 0) + 1;
    }
  }
  const nouveauRecord = Math.max(nouveauStreak, user.streak_record ?? 0);

  await supabaseUpdate(env, 'users', {
    streak_actuel: nouveauStreak, streak_record: nouveauRecord, derniere_connexion_streak: aujourdhui,
  }, { id: `eq.${user_id}` });

  // Journal des connexions (stats de fréquentation en Modération) : 1 ligne par habitant et
  // par jour. On est déjà sur le chemin "1re fois aujourd'hui", donc pas de doublon attendu ;
  // le try/catch couvre juste le cas limite d'un état de streak désynchronisé (UNIQUE).
  try {
    await supabaseInsert(env, 'connexions_journalieres', { commune_id, user_id, jour: aujourdhui });
  } catch { /* doublon éventuel ignoré */ }

  // Le streak est déjà enregistré : le verifierBadges déclenché ici (via attribuerXp) voit donc
  // la nouvelle valeur et débloque les badges de palier de série atteints ce jour-là.
  const resultatXp = await attribuerXp(env, commune_id, user_id, XP_ACTIONS.connexion_quotidienne);
  // Compte parrainé (migration 126) : au 3e jour de connexion, parrainage validé et points versés.
  if (user.parrainage_en_attente) {
    try {
      const bonus = await validerParrainageSiPret(env, commune_id, user_id);
      if (bonus) {
        resultatXp.xp_gagne += bonus.xp_gagne;
        resultatXp.nouveaux_badges = [...resultatXp.nouveaux_badges, ...bonus.nouveaux_badges];
        resultatXp.niveau = bonus.niveau;
        resultatXp.monte_de_niveau = resultatXp.monte_de_niveau || bonus.monte_de_niveau;
      }
    } catch (err) { console.warn('Validation du parrainage', err); }
  }
  return { ...resultatXp, streak_actuel: nouveauStreak, streak_du_jour: true, parrainage_a_celebrer: Boolean(user.parrainage_a_celebrer) };
}

// Série "exploration" : jours consécutifs avec au moins une action d'exploration
// (valider une étape de chasse, créer ou résoudre une énigme photo). Indépendante
// de la série de connexion quotidienne — un jour de connexion sans explorer ne compte pas.
export async function gererStreakExploration(env: any, commune_id: string, user_id: string) {
  const [user] = await supabaseSelect(env, 'users', {
    select: 'streak_exploration_actuel,streak_exploration_record,derniere_action_exploration',
    commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  if (!user) return;

  const aujourdhui = new Date().toISOString().slice(0, 10);
  if (user.derniere_action_exploration === aujourdhui) return; // déjà comptabilisé aujourd'hui

  let nouveauStreak = 1;
  if (user.derniere_action_exploration) {
    const hier = new Date();
    hier.setDate(hier.getDate() - 1);
    if (user.derniere_action_exploration === hier.toISOString().slice(0, 10)) {
      nouveauStreak = (user.streak_exploration_actuel ?? 0) + 1;
    }
  }
  const nouveauRecord = Math.max(nouveauStreak, user.streak_exploration_record ?? 0);

  await supabaseUpdate(env, 'users', {
    streak_exploration_actuel: nouveauStreak, streak_exploration_record: nouveauRecord,
    derniere_action_exploration: aujourdhui,
  }, { id: `eq.${user_id}` });

  await verifierBadges(env, commune_id, user_id);
}

// Paliers de série de connexion quotidienne (streak). 7 et 30 restent couverts par assidu /
// super_assidu ci-dessous ; on ajoute ici les paliers supérieurs. Badge conservé à vie même
// si la série se casse ensuite. Les libellés/icônes sont dans frontend/js/profil.js (LABELS_BADGES).
const PALIERS_STREAK_CONNEXION = [10, 20, 40, 50, 75, 100, 150, 200, 300, 365, 400, 500, 600, 700, 1000];

// Définitions des badges — chaque condition est vérifiée côté serveur, jamais fournie par le client.
const DEFINITIONS_BADGES = [
  // 'premier_pas' retiré (2026-09-01) : se déclenchait automatiquement à la toute première
  // connexion, affichant un popup dès la première ouverture de l'appli — pas l'accueil voulu
  // pour un nouvel utilisateur. Label gardé dans frontend/js/profil.js (LABELS_BADGES) pour ne
  // pas casser l'affichage de ceux qui l'ont déjà obtenu.
  { cle: 'assidu', verifie: async (_env: any, _cid: string, _uid: string, user: any) => (user.streak_actuel ?? 0) >= 7 },
  { cle: 'super_assidu', verifie: async (_env: any, _cid: string, _uid: string, user: any) => (user.streak_actuel ?? 0) >= 30 },
  ...PALIERS_STREAK_CONNEXION.map((jours) => ({
    cle: `connexion_${jours}`,
    verifie: async (_env: any, _cid: string, _uid: string, user: any) => (user.streak_actuel ?? 0) >= jours,
  })),
  { cle: 'pilier_du_village', verifie: async (_env: any, _cid: string, _uid: string, user: any) => (user.niveau ?? 1) >= 5 },
  { cle: 'sentinelle', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).alertes >= 5 },
  { cle: 'voisin_solidaire', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).annonces >= 3 },
  // 2026-11-30 : badges des modules qui n'en avaient pas (comptés dans les tables existantes).
  { cle: 'voix_du_village', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).sondages_votes >= 10 },
  { cle: 'citoyen_engage', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).lois_avis >= 10 },
  { cle: 'gardien_memoire', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).souvenirs >= 1 },
  { cle: 'conteur_village', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).souvenirs >= 5 },
  { cle: 'toujours_partant', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).inscriptions_evenements >= 5 },
  // Rituels du jour (migration 129).
  { cle: 'curieux', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).questions_repondues >= 30 },
  { cle: 'tete_bien_faite', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).quiz_sans_faute >= 10 },
  { cle: 'quiz_7_jours', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.quiz_serie ?? 0) >= 7 },
  { cle: 'un_an_village', verifie: async (_e: any, _c: string, _u: string, user: any) => Boolean(user.created_at) && Date.now() - new Date(user.created_at).getTime() >= 365 * 24 * 3600 * 1000 },
  // Parrainage (migration 126) : compteurs tenus à jour par lib/parrainage.ts à chaque validation.
  // Paliers 1, 3, 5, 10, 15, 25, 50 (= PALIERS_PARRAINAGE, lib/parrainage.ts : bonus d'XP associés).
  ...([['ambassadeur', 1], ['messager', 3], ['grand_ambassadeur', 5], ['heraut', 10], ['batisseur_village', 15],
    ['phare_village', 25], ['fondateur_villages', 50]] as const).map(([cle, n]) => ({
    cle, verifie: async (_e: any, _c: string, _u: string, user: any) => (user.parrainages_valides ?? 0) >= n,
  })),
  { cle: 'passeur_villages', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.parrainages_communes ?? 0) >= 3 },
  { cle: 'grand_passeur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.parrainages_communes ?? 0) >= 10 },
  { cle: 'pionnier', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.parrainages_pionniers ?? 0) >= 1 },
  { cle: 'defricheur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.parrainages_pionniers ?? 0) >= 3 },
  // Progression longue sur les validations de "Photo du jour" — compteur permanent,
  // volontairement étalée (5 → 1000) pour récompenser un engagement dans la durée.
  { cle: 'premier_regard', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.validations_donnees ?? 0) >= 5 },
  { cle: 'oeil_aiguise', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.validations_donnees ?? 0) >= 20 },
  { cle: 'curateur_quartier', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.validations_donnees ?? 0) >= 50 },
  { cle: 'curateur_village', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.validations_donnees ?? 0) >= 150 },
  { cle: 'grand_curateur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.validations_donnees ?? 0) >= 500 },
  { cle: 'legende_galerie', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.validations_donnees ?? 0) >= 1000 },
  // Récompense les signalements qui se révèlent fondés (photo effectivement supprimée par un gestionnaire).
  { cle: 'protecteur_village', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.signalements_confirmes ?? 0) >= 3 },
  // Progression sur "Énigme photo" — compteur permanent d'énigmes résolues.
  { cle: 'explorateur_debutant', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.enigmes_trouvees ?? 0) >= 3 },
  { cle: 'explorateur_confirme', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.enigmes_trouvees ?? 0) >= 10 },
  { cle: 'grand_explorateur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.enigmes_trouvees ?? 0) >= 25 },
  // Progression sur les étapes de Chasse au trésor validées (compteur permanent).
  { cle: 'chercheur_tresor', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.etapes_chasse_validees ?? 0) >= 5 },
  { cle: 'maitre_chasseur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.etapes_chasse_validees ?? 0) >= 20 },
  { cle: 'legende_tresor', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.etapes_chasse_validees ?? 0) >= 50 },
  // Terminer une chasse à 100% au moins une fois (distinct du simple cumul d'étapes).
  { cle: 'finisseur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.chasses_terminees ?? 0) >= 1 },
  // Série d'exploration : 5 jours d'affilée avec au moins une action (chasse ou énigme).
  { cle: 'explorateur_assidu', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.streak_exploration_actuel ?? 0) >= 5 },
  // Badge capstone : récompense d'avoir vraiment pratiqué les DEUX jeux d'exploration, pas un seul.
  {
    cle: 'maitre_exploration',
    verifie: async (_e: any, _c: string, _u: string, user: any) =>
      (user.etapes_chasse_validees ?? 0) >= 20 && (user.enigmes_trouvees ?? 0) >= 10,
  },
  // Progression sur les articles lus (compteur permanent).
  { cle: 'lecteur_assidu', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.articles_lus ?? 0) >= 10 },
  { cle: 'grand_lecteur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.articles_lus ?? 0) >= 50 },
  { cle: 'erudit_village', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.articles_lus ?? 0) >= 150 },
  // Progression sur l'organisation d'événements Agenda (compteur permanent).
  { cle: 'organisateur_debutant', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.evenements_crees ?? 0) >= 3 },
  { cle: 'grand_organisateur', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.evenements_crees ?? 0) >= 10 },
  { cle: 'pilier_evenements', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.evenements_crees ?? 0) >= 25 },
  // Au moins un événement organisé a atteint le seuil de succès (voir SEUIL_EVENEMENT_SUCCES).
  { cle: 'evenement_reussi', verifie: async (_e: any, _c: string, _u: string, user: any) => (user.evenements_reussis ?? 0) >= 1 },
  // Géocachettes (migration 138) : comptées dans les tables (les trouvailles peuvent être dans
  // d'autres communes : ce sont celles du compte, lues par user_id).
  { cle: 'denicheur', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).geocachettes_trouvees >= 5 },
  { cle: 'fureteur', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).geocachettes_trouvees >= 10 },
  { cle: 'grand_fureteur', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).geocachettes_trouvees >= 25 },
  { cle: 'globe_cacheur', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).geocachettes_communes >= 3 },
  { cle: 'premier_trouveur', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).geocachettes_premieres >= 1 },
  { cle: 'poseur', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).geocachettes_posees >= 1 },
  // Objets voyageurs (migration 139) : 5 dépôts récompensés ; un objet créé qui a fait 100 km.
  { cle: 'porteur', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).objets_deposes >= 5 },
  { cle: 'grand_voyage', verifie: async (_e: any, _c: string, _u: string, _user: any, cpt: Compteurs) => (await cpt()).objet_voyage_km >= 100 },
];

// Compteurs tirés des tables (pas de colonne dédiée) : calculés une seule fois par vérification,
// et seulement si un badge encore à gagner en a besoin. Aussi renvoyés par GET /profil.
type Compteurs = () => Promise<Record<string, number>>;
export async function compteursBadges(env: any, commune_id: string, user_id: string): Promise<Record<string, number>> {
  const filtre = { commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}` };
  const [alertes, annonces, votes, lois_avis, souvenirs, inscriptions_evenements, questions_repondues, quiz_sans_faute, trouvailles, geocachettes_posees, objets_deposes, [objetLePlusLoin]] = await Promise.all([
    supabaseCount(env, 'alertes', filtre),
    supabaseCount(env, 'coups_de_main', filtre),
    supabaseSelect(env, 'votes', { select: 'sondage_id', ...filtre }), // une ligne par choix coché
    supabaseCount(env, 'lois_votes', filtre),
    supabaseCount(env, 'souvenirs', filtre),
    supabaseCount(env, 'event_attendees', filtre),
    supabaseCount(env, 'reponses_question_jour', filtre),
    supabaseCount(env, 'quiz_parties', { ...filtre, score: 'eq.3' }),
    supabaseSelect(env, 'geocachettes_trouvailles', { select: 'commune_id,premier', user_id: `eq.${user_id}`, limit: '1000' }),
    supabaseCount(env, 'geocachettes', { ...filtre, statut: 'in.(active,pause)' }),
    supabaseCount(env, 'geocachettes_objets_etapes', { user_id: `eq.${user_id}`, recompense: 'eq.true' }),
    supabaseSelect(env, 'geocachettes_objets', { select: 'distance_metres', ...filtre, order: 'distance_metres.desc', limit: '1' }),
  ]);
  return {
    alertes, annonces, sondages_votes: new Set(votes.map((v: any) => v.sondage_id)).size, lois_avis, souvenirs, inscriptions_evenements, questions_repondues, quiz_sans_faute,
    geocachettes_trouvees: trouvailles.length,
    geocachettes_communes: new Set(trouvailles.map((t: any) => t.commune_id)).size,
    geocachettes_premieres: trouvailles.filter((t: any) => t.premier).length,
    geocachettes_posees,
    objets_deposes,
    objet_voyage_km: Math.floor(Number(objetLePlusLoin?.distance_metres ?? 0) / 1000),
  };
}

export async function verifierBadges(env: any, commune_id: string, user_id: string): Promise<string[]> {
  const [user] = await supabaseSelect(env, 'users', {
    select: 'xp,niveau,streak_actuel,streak_record,validations_donnees,signalements_confirmes,enigmes_trouvees,etapes_chasse_validees,chasses_terminees,streak_exploration_actuel,streak_exploration_record,articles_lus,evenements_crees,evenements_reussis,'
      + 'created_at,parrainages_valides,parrainages_communes,parrainages_pionniers,quiz_serie',
    commune_id: `eq.${commune_id}`, id: `eq.${user_id}`,
  });
  if (!user) return [];

  const dejaObtenus = await supabaseSelect(env, 'badges_obtenus', {
    select: 'cle_badge', commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`,
  });
  const clesDejaObtenues = new Set(dejaObtenus.map((b: any) => b.cle_badge));

  let compteurs: Promise<Record<string, number>> | null = null;
  const cpt: Compteurs = () => (compteurs ??= compteursBadges(env, commune_id, user_id));
  const nouveaux: string[] = [];
  for (const def of DEFINITIONS_BADGES) {
    if (clesDejaObtenues.has(def.cle)) continue;
    if (await def.verifie(env, commune_id, user_id, user, cpt)) {
      await supabaseInsert(env, 'badges_obtenus', { commune_id, user_id, cle_badge: def.cle });
      nouveaux.push(def.cle);
    }
  }
  return nouveaux;
}
