// frontend/js/profil.js

const LABELS_BADGES = {
  premier_pas: { nom: 'Premier pas', icone: '👣', description: 'Bienvenue sur Plateforme-Agora !' },
  assidu: { nom: 'Assidu', icone: '🔥', description: '7 jours de connexion d\'affilée' },
  super_assidu: { nom: 'Super assidu', icone: '⚡', description: '30 jours de connexion d\'affilée' },
  connexion_10: { nom: 'Habitué', icone: '🔥', description: '10 jours de connexion d\'affilée' },
  connexion_20: { nom: 'Régulier', icone: '🌿', description: '20 jours de connexion d\'affilée' },
  connexion_40: { nom: 'Fidèle', icone: '💪', description: '40 jours de connexion d\'affilée' },
  connexion_50: { nom: 'Mi-centaine', icone: '⭐', description: '50 jours de connexion d\'affilée' },
  connexion_75: { nom: 'Increvable', icone: '🔆', description: '75 jours de connexion d\'affilée' },
  connexion_100: { nom: 'Centenaire', icone: '💯', description: '100 jours de connexion d\'affilée' },
  connexion_150: { nom: 'Persévérant', icone: '🧗', description: '150 jours de connexion d\'affilée' },
  connexion_200: { nom: 'Bicentenaire', icone: '🌟', description: '200 jours de connexion d\'affilée' },
  connexion_300: { nom: 'Tricentenaire', icone: '☄️', description: '300 jours de connexion d\'affilée' },
  connexion_365: { nom: 'Une année entière', icone: '🎂', description: '365 jours de connexion d\'affilée — un an !' },
  connexion_400: { nom: 'Marathonien', icone: '🏅', description: '400 jours de connexion d\'affilée' },
  connexion_500: { nom: 'Demi-millénaire', icone: '🎖️', description: '500 jours de connexion d\'affilée' },
  connexion_600: { nom: 'Sentinelle du temps', icone: '⏳', description: '600 jours de connexion d\'affilée' },
  connexion_700: { nom: 'Vétéran', icone: '🛡️', description: '700 jours de connexion d\'affilée' },
  connexion_1000: { nom: 'Millénaire', icone: '👑', description: '1000 jours de connexion d\'affilée' },
  pilier_du_village: { nom: 'Pilier du village', icone: '🏛️', description: 'Niveau 5 atteint' },
  sentinelle: { nom: 'Sentinelle', icone: '👁️', description: '5 alertes signalées' },
  voisin_solidaire: { nom: 'Voisin solidaire', icone: '🤝', description: '3 annonces d\'entraide publiées' },
  premier_regard: { nom: 'Premier regard', icone: '👀', description: '5 photos du jour validées' },
  oeil_aiguise: { nom: 'Œil aiguisé', icone: '🔍', description: '20 photos du jour validées' },
  curateur_quartier: { nom: 'Curateur de quartier', icone: '🖼️', description: '50 photos du jour validées' },
  curateur_village: { nom: 'Curateur du village', icone: '🏘️', description: '150 photos du jour validées' },
  grand_curateur: { nom: 'Grand curateur', icone: '🎖️', description: '500 photos du jour validées' },
  legende_galerie: { nom: 'Légende de la galerie', icone: '👑', description: '1000 photos du jour validées' },
  protecteur_village: { nom: 'Protecteur du village', icone: '🛡️', description: '3 signalements confirmés par la mairie' },
  explorateur_debutant: { nom: 'Explorateur débutant', icone: '🧭', description: '3 énigmes photo résolues' },
  explorateur_confirme: { nom: 'Explorateur confirmé', icone: '🗺️', description: '10 énigmes photo résolues' },
  grand_explorateur: { nom: 'Grand explorateur', icone: '🏔️', description: '25 énigmes photo résolues' },
  chercheur_tresor: { nom: 'Chercheur de trésor', icone: '🧩', description: '5 étapes de chasse validées' },
  maitre_chasseur: { nom: 'Maître chasseur', icone: '🏆', description: '20 étapes de chasse validées' },
  legende_tresor: { nom: 'Légende du trésor', icone: '👑', description: '50 étapes de chasse validées' },
  finisseur: { nom: 'Finisseur', icone: '🎯', description: 'Une chasse au trésor terminée à 100%' },
  explorateur_assidu: { nom: 'Explorateur assidu', icone: '🔥', description: '5 jours d\'affilée avec une action d\'exploration' },
  maitre_exploration: { nom: 'Maître de l\'exploration', icone: '🌟', description: '20 étapes de chasse + 10 énigmes trouvées' },
  lecteur_assidu: { nom: 'Lecteur assidu', icone: '📰', description: '10 articles lus' },
  grand_lecteur: { nom: 'Grand lecteur', icone: '📚', description: '50 articles lus' },
  erudit_village: { nom: 'Érudit du village', icone: '🎓', description: '150 articles lus' },
  citoyen_eclaire: { nom: 'Citoyen éclairé', icone: '🧠', description: 'Au moins un article lu dans chacune des 5 catégories' },
  organisateur_debutant: { nom: 'Organisateur', icone: '🎪', description: '3 événements créés' },
  grand_organisateur: { nom: 'Grand organisateur', icone: '🎭', description: '10 événements créés' },
  pilier_evenements: { nom: 'Pilier des événements', icone: '🏟️', description: '25 événements créés' },
  evenement_reussi: { nom: 'Événement réussi', icone: '🎉', description: 'Un de vos événements a réuni au moins 10 participants' },
  // 2026-11-30 : modules qui n'avaient pas de badge, et parrainage (migration 126).
  voix_du_village: { nom: 'Voix du village', icone: '🗳️', description: 'Avoir voté à 10 sondages' },
  citoyen_engage: { nom: 'Citoyen engagé', icone: '⚖️', description: 'Avoir donné son avis sur 10 textes de loi' },
  toujours_partant: { nom: 'Toujours partant', icone: '🎟️', description: 'S\'être inscrit à 5 événements' },
  un_an_village: { nom: 'Un an au village', icone: '🎂', description: 'Un an sur l\'application de la commune' },
  gardien_memoire: { nom: 'Gardien de la mémoire', icone: '📖', description: 'Avoir raconté un premier souvenir du village' },
  conteur_village: { nom: 'Conteur du village', icone: '🕯️', description: 'Avoir raconté 5 souvenirs du village' },
  ambassadeur: { nom: 'Ambassadeur', icone: '📣', description: 'Un proche a rejoint Plateforme-Agora grâce à vous' },
  grand_ambassadeur: { nom: 'Grand ambassadeur', icone: '🎺', description: '5 proches ont rejoint Plateforme-Agora grâce à vous' },
  batisseur_village: { nom: 'Bâtisseur', icone: '🏗️', description: '15 proches ont rejoint Plateforme-Agora grâce à vous' },
  passeur_villages: { nom: 'Passeur de villages', icone: '🌍', description: 'Des proches inscrits dans 3 communes différentes' },
  pionnier: { nom: 'Pionnier', icone: '🌱', description: 'Un proche est devenu le premier habitant inscrit de sa commune' },
  // Lot 3 (migration 130).
  premier_du_village: { nom: 'Premier du village', icone: '🥇', description: 'Le tout premier signalement ou la toute première énigme de la commune' },
  bien_arrive: { nom: 'Bien arrivé', icone: '🏡', description: 'Les 6 missions de « Mes premiers pas » accomplies' },
  // Rituels du jour (migration 129).
  curieux: { nom: 'Curieux', icone: '❓', description: 'Avoir répondu à 30 questions du jour' },
  tete_bien_faite: { nom: 'Tête bien faite', icone: '🧠', description: '10 quiz du village réussis sans faute' },
  quiz_7_jours: { nom: 'Fidèle au quiz', icone: '📆', description: 'Avoir joué au quiz du village 7 jours d\'affilée' },
  // Paliers du parrainage (migration 127) et grands badges d'ambassadeur.
  messager: { nom: 'Messager', icone: '💌', description: '3 proches ont rejoint Plateforme-Agora grâce à vous' },
  heraut: { nom: 'Héraut du village', icone: '📯', description: '10 proches ont rejoint Plateforme-Agora grâce à vous' },
  phare_village: { nom: 'Phare du village', icone: '🗼', description: '25 proches ont rejoint Plateforme-Agora grâce à vous' },
  fondateur_villages: { nom: 'Fondateur de villages', icone: '👑', description: '50 proches ont rejoint Plateforme-Agora grâce à vous' },
  grand_passeur: { nom: 'Grand passeur', icone: '🌐', description: 'Des proches inscrits dans 10 communes différentes' },
  defricheur: { nom: 'Défricheur', icone: '🌾', description: '3 proches devenus le premier habitant inscrit de leur commune' },
  // Géocachettes (migration 138).
  denicheur: { nom: 'Dénicheur', icone: '🔦', description: '5 géocachettes trouvées' },
  fureteur: { nom: 'Fureteur', icone: '🦡', description: '10 géocachettes trouvées' },
  grand_fureteur: { nom: 'Grand fureteur', icone: '🗝️', description: '25 géocachettes trouvées' },
  globe_cacheur: { nom: 'Globe-cacheur', icone: '🌍', description: 'Des géocachettes trouvées dans 3 communes' },
  premier_trouveur: { nom: 'Premier trouveur', icone: '⭐', description: 'Le tout premier à trouver une géocachette' },
  poseur: { nom: 'Poseur de boîte', icone: '📦', description: 'Une géocachette cachée et publiée' },
  porteur: { nom: 'Porteur', icone: '🎒', description: '5 objets voyageurs déposés dans de nouvelles boîtes' },
  grand_voyage: { nom: 'Grand voyage', icone: '🧳', description: 'Un de vos objets voyageurs a parcouru 100 km' },
};

// ── Familles et règles des badges (2026-11-30) ──
// Pour chaque badge : sa famille, le compteur suivi (renvoyé par GET /profil), le palier à atteindre
// et « comment l'obtenir ». Les conditions réelles restent vérifiées côté serveur
// (worker/src/lib/gamification.ts, DEFINITIONS_BADGES) : ces textes doivent les suivre.
const FAMILLES_BADGES = [
  { cle: 'fidelite', nom: 'Fidélité', icone: '🔥', comment: 'Ouvrez l\'application chaque jour : votre série 🔥 grimpe d\'un jour à chaque visite. Un jour sans visite, et elle repart de zéro.' },
  { cle: 'ambassadeur', nom: 'Ambassadeur', icone: '📣', comment: 'Invitez vos proches avec votre lien personnel (Profil → Inviter des proches). Ils s\'inscrivent dans leur propre commune, où qu\'elle soit ; le badge compte quand ils se sont servis de l\'application 3 jours différents.' },
  { cle: 'village', nom: 'Vie du village', icone: '🏡' },
  { cle: 'rituels', nom: 'Rituels du jour', icone: '☀️', comment: 'Chaque jour sur l\'accueil : la question du jour (un toucher) et le quiz du village (3 questions, un essai par jour).' },
  { cle: 'memoire', nom: 'Mémoire du village', icone: '📖', comment: 'Racontez un souvenir dans la Mémoire du village : l\'école d\'autrefois, une fête, un commerce d\'antan, un ancêtre…' },
  { cle: 'lecture', nom: 'Lecture', icone: '📰', comment: 'Lisez les actualités de la commune : chaque article ouvert compte, une fois.' },
  { cle: 'exploration', nom: 'Exploration', icone: '🧭' },
  { cle: 'photo', nom: 'Photo du jour', icone: '📸', comment: 'Dans Photo du jour, validez les photos proposées par les habitants.' },
  { cle: 'evenements', nom: 'Événements', icone: '📅', comment: 'Proposez des événements dans l\'Agenda (fête, sortie, réunion…).' },
];
const UNITES_COMPTEURS = {
  streak_actuel: 'jours d\'affilée', niveau: 'niveau', alertes: 'alertes signalées', annonces: 'annonces publiées',
  signalements_confirmes: 'signalements confirmés', validations_donnees: 'photos validées', enigmes_trouvees: 'énigmes résolues',
  etapes_chasse_validees: 'étapes validées', chasses_terminees: 'chasse terminée', streak_exploration_actuel: 'jours d\'affilée',
  articles_lus: 'articles lus', evenements_crees: 'événements proposés', evenements_reussis: 'événement réussi',
  sondages_votes: 'sondages votés', lois_avis: 'avis sur des lois', souvenirs: 'souvenirs racontés',
  inscriptions_evenements: 'inscriptions', anciennete_jours: 'jours', parrainages_valides: 'proches inscrits',
  parrainages_communes: 'communes différentes', parrainages_pionniers: 'premier habitant',
  questions_repondues: 'questions du jour', quiz_sans_faute: 'quiz sans faute', quiz_serie: 'jours d\'affilée',
  geocachettes_trouvees: 'géocachettes trouvées', geocachettes_communes: 'communes', geocachettes_premieres: 'première trouvaille',
  geocachettes_posees: 'cachette publiée',
};
const GEOCACHETTES = 'Dans Explorer, trouvez des géocachettes : ouvrez la boîte et scannez son étiquette, sur place.';
const ENIGMES = 'Résolvez des énigmes photo dans Explorer : retrouvez le lieu photographié et validez sur place.';
const ETAPES = 'Validez des étapes de chasse au trésor ou de balade dans Explorer, sur place.';
const REGLES_BADGES = {
  assidu: ['fidelite', 'streak_actuel', 7], super_assidu: ['fidelite', 'streak_actuel', 30],
  ...Object.fromEntries([10, 20, 40, 50, 75, 100, 150, 200, 300, 365, 400, 500, 600, 700, 1000].map((j) => [`connexion_${j}`, ['fidelite', 'streak_actuel', j]])),
  pilier_du_village: ['village', 'niveau', 5, 'Montez jusqu\'au niveau 5 : lire, voter, signaler, publier, explorer… presque tout rapporte des points.'],
  sentinelle: ['village', 'alertes', 5, 'Signalez 5 problèmes dans l\'onglet Alertes (lampadaire en panne, nid-de-poule, dépôt sauvage…).'],
  voisin_solidaire: ['village', 'annonces', 3, 'Publiez 3 annonces dans Coup de main, en offre ou en demande.'],
  protecteur_village: ['village', 'signalements_confirmes', 3, 'Signalez un contenu inapproprié : chaque signalement que la mairie confirme compte.'],
  premier_regard: ['photo', 'validations_donnees', 5], oeil_aiguise: ['photo', 'validations_donnees', 20],
  curateur_quartier: ['photo', 'validations_donnees', 50], curateur_village: ['photo', 'validations_donnees', 150],
  grand_curateur: ['photo', 'validations_donnees', 500], legende_galerie: ['photo', 'validations_donnees', 1000],
  explorateur_debutant: ['exploration', 'enigmes_trouvees', 3, ENIGMES], explorateur_confirme: ['exploration', 'enigmes_trouvees', 10, ENIGMES],
  grand_explorateur: ['exploration', 'enigmes_trouvees', 25, ENIGMES],
  chercheur_tresor: ['exploration', 'etapes_chasse_validees', 5, ETAPES], maitre_chasseur: ['exploration', 'etapes_chasse_validees', 20, ETAPES],
  legende_tresor: ['exploration', 'etapes_chasse_validees', 50, ETAPES],
  finisseur: ['exploration', 'chasses_terminees', 1, 'Terminez une chasse au trésor en entier, jusqu\'à la dernière étape.'],
  explorateur_assidu: ['exploration', 'streak_exploration_actuel', 5, 'Faites au moins une action d\'exploration (étape ou énigme) 5 jours d\'affilée.'],
  maitre_exploration: ['exploration', null, null, 'Validez 20 étapes de chasse au trésor ET résolvez 10 énigmes photo : il faut pratiquer les deux jeux.'],
  // Attribué à la lecture d'un article (worker/src/routes/actus.ts), pas par DEFINITIONS_BADGES.
  citoyen_eclaire: ['lecture', null, null, 'Lisez au moins un article dans chacune des 5 catégories d\'actualités.'],
  lecteur_assidu: ['lecture', 'articles_lus', 10], grand_lecteur: ['lecture', 'articles_lus', 50], erudit_village: ['lecture', 'articles_lus', 150],
  organisateur_debutant: ['evenements', 'evenements_crees', 3], grand_organisateur: ['evenements', 'evenements_crees', 10],
  pilier_evenements: ['evenements', 'evenements_crees', 25],
  evenement_reussi: ['evenements', 'evenements_reussis', 1, 'Organisez un événement qui réunit au moins 10 personnes inscrites (« Je viens »).'],
  toujours_partant: ['evenements', 'inscriptions_evenements', 5, 'Touchez « Je viens » sur 5 événements de l\'Agenda.'],
  voix_du_village: ['village', 'sondages_votes', 10, 'Votez à 10 sondages de la mairie (onglet Sondages).'],
  citoyen_engage: ['village', 'lois_avis', 10, 'Donnez votre avis (pour, contre, mitigé) sur 10 textes dans l\'onglet Lois.'],
  un_an_village: ['village', 'anciennete_jours', 365, 'Restez parmi nous : le badge arrive un an après votre inscription.'],
  gardien_memoire: ['memoire', 'souvenirs', 1], conteur_village: ['memoire', 'souvenirs', 5],
  ambassadeur: ['ambassadeur', 'parrainages_valides', 1], grand_ambassadeur: ['ambassadeur', 'parrainages_valides', 5],
  batisseur_village: ['ambassadeur', 'parrainages_valides', 15],
  passeur_villages: ['ambassadeur', 'parrainages_communes', 3, 'Invitez des proches qui habitent dans 3 communes différentes.'],
  premier_du_village: ['village', null, null, 'Soyez le premier de votre commune à publier une alerte (signalement, perdu ou trouvé) ou à créer une énigme photo. Il n\'y en a qu\'un par village !'],
  bien_arrive: ['village', null, null, 'Accomplissez les 6 missions de « Mes premiers pas » sur l\'accueil (+30 XP de bonus).'],
  curieux: ['rituels', 'questions_repondues', 30], tete_bien_faite: ['rituels', 'quiz_sans_faute', 10],
  quiz_7_jours: ['rituels', 'quiz_serie', 7, 'Jouez au quiz du village 7 jours de suite (votre série 🔥 s\'affiche sur l\'accueil).'],
  messager: ['ambassadeur', 'parrainages_valides', 3], heraut: ['ambassadeur', 'parrainages_valides', 10],
  phare_village: ['ambassadeur', 'parrainages_valides', 25], fondateur_villages: ['ambassadeur', 'parrainages_valides', 50],
  grand_passeur: ['ambassadeur', 'parrainages_communes', 10, 'Invitez des proches qui habitent dans 10 communes différentes.'],
  defricheur: ['ambassadeur', 'parrainages_pionniers', 3, 'Trois fois, invitez un proche dont la commune n\'avait encore aucun habitant inscrit.'],
  pionnier: ['ambassadeur', 'parrainages_pionniers', 1, 'Invitez un proche dont la commune n\'a encore aucun habitant inscrit : il ouvre la voie pour tout son village.'],
  denicheur: ['exploration', 'geocachettes_trouvees', 5, GEOCACHETTES], fureteur: ['exploration', 'geocachettes_trouvees', 10, GEOCACHETTES],
  grand_fureteur: ['exploration', 'geocachettes_trouvees', 25, GEOCACHETTES],
  globe_cacheur: ['exploration', 'geocachettes_communes', 3, 'Trouvez des géocachettes dans 3 communes différentes : la vôtre et celles que vous visitez.'],
  premier_trouveur: ['exploration', 'geocachettes_premieres', 1, 'Soyez le tout premier à trouver une géocachette : guettez les nouvelles (⭐ sur la carte).'],
  poseur: ['exploration', 'geocachettes_posees', 1, 'Cachez une boîte dans votre village (Explorer → Cacher une boîte) : le badge arrive quand elle est publiée.'],
  porteur: ['exploration', 'objets_deposes', 5, 'Prenez des objets voyageurs dans les géocachettes et déposez-les dans d’autres boîtes (Explorer → Objets voyageurs).'],
  grand_voyage: ['exploration', 'objet_voyage_km', 100, 'Créez un objet voyageur et lancez-le : le badge arrive quand il a parcouru 100 km de boîte en boîte.'],
};

// « Comment gagner des points ? » : miroir de XP_ACTIONS (worker/src/lib/gamification.ts).
const GAINS_XP = [
  ['🤝', 'Un proche invité qui utilise l\'appli 3 jours (+ bonus de palier jusqu\'à +1000)', 40], ['🏁', 'Terminer un parcours (chasse ou balade)', 50],
  ['📦', 'Trouver une géocachette', 30], ['🧭', 'Valider une étape de chasse au trésor', 20],
  ['🎁', 'Quelqu\'un trouve votre géocachette (10 fois par jour au plus)', 5], ['🔍', 'Résoudre une énigme photo', 15], ['🧠', 'Le quiz du village (+1, puis +2 par bonne réponse)', 7],
  ['🧩', 'Quelqu\'un trouve votre énigme photo', 3], ['❓', 'Répondre à la question du jour', 2], ['🏡', 'Terminer « Mes premiers pas » (une fois)', 30],
  ['🛡️', 'Un signalement confirmé par la mairie', 15], ['🎉', 'Votre événement réunit 10 inscrits', 15],
  ['🚨', 'Signaler un problème (Alertes)', 10], ['💬', 'Écrire sur le Mur des voisins (une fois par jour)', 10],
  ['📅', 'S\'inscrire à un événement', 5], ['📊', 'Voter à un sondage', 5], ['⚖️', 'Donner son avis sur une loi', 5],
  ['🤲', 'Publier une annonce Coup de main', 5], ['🔥', 'Ouvrir l\'application (une fois par jour)', 5],
  ['📰', 'Lire une actualité ou une loi', 1], ['📸', 'Valider une photo du jour', 1],
];
function ouvrirCommentGagnerPoints() {
  ouvrirModaleFormulaire('Comment gagner des points ?', `
    <p class="intro-gains-xp">Chaque action compte une fois : relire, revoter ou republier ne rapporte rien de plus.</p>
    <div class="liste-gains-xp">${GAINS_XP.map(([i, t, n]) => `<div><span>${i}</span><p>${t}</p><b>+${n}</b></div>`).join('')}</div>
    <p class="intro-gains-xp">Les points font monter votre niveau ; les badges récompensent ce que vous faites dans la durée.</p>`);
}
// premier_pas (retiré) : montré seulement à qui l'a.
const badgeAGagner = (cle) => Boolean(REGLES_BADGES[cle]);

// Où en est l'habitant pour un badge : { valeur, cible, ratio, texte } ou null si inconnu.
function progressionBadge(cle, compteurs) {
  const regle = REGLES_BADGES[cle];
  if (!regle || !compteurs) return null;
  if (cle === 'maitre_exploration') {
    const e = compteurs.etapes_chasse_validees ?? 0; const n = compteurs.enigmes_trouvees ?? 0;
    return { ratio: Math.min(1, e / 20, n / 10), texte: `${Math.min(e, 20)}/20 étapes · ${Math.min(n, 10)}/10 énigmes` };
  }
  const [, compteur, cible] = regle;
  const valeur = compteurs[compteur];
  if (valeur === null || valeur === undefined) return null;
  return { valeur, cible, ratio: Math.min(1, valeur / cible), texte: `${Math.min(valeur, cible)} / ${cible} ${UNITES_COMPTEURS[compteur] || ''}` };
}

function commentObtenirBadge(cle) {
  const regle = REGLES_BADGES[cle];
  if (!regle) return 'Ce badge n\'est plus attribué : il reste dans la collection de celles et ceux qui l\'ont obtenu.';
  return regle[3] || FAMILLES_BADGES.find((f) => f.cle === regle[0])?.comment || '';
}

// Fiche d'un badge (obtenu ou à gagner) : ce qu'il récompense, comment l'obtenir, où l'on en est.
function ouvrirFicheBadge(cle, data) {
  const info = LABELS_BADGES[cle];
  if (!info) return;
  const obtenu = data.badges.find((b) => b.cle_badge === cle);
  const prog = obtenu ? null : progressionBadge(cle, data.compteurs);
  const famille = FAMILLES_BADGES.find((f) => f.cle === REGLES_BADGES[cle]?.[0]);
  ouvrirModaleFormulaire(escapeAttr(info.nom), `
    <div class="fiche-badge ${obtenu ? 'obtenu' : 'a-gagner'}">
      <div class="medaille-fiche-badge">${info.icone}</div>
      <p class="statut-fiche-badge">${obtenu
        ? `✓ Obtenu le ${new Date(obtenu.obtenu_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`
        : '🔒 À gagner'}${famille ? ` · ${famille.icone} ${famille.nom}` : ''}</p>
      <p class="but-fiche-badge">${escapeAttr(info.description)}</p>
      ${obtenu ? '' : `<p class="titre-comment-badge">Comment l'obtenir</p><p class="comment-fiche-badge">${escapeAttr(commentObtenirBadge(cle))}</p>`}
      ${prog ? `<div class="progression-fiche-badge"><div class="barre-badge"><i style="width:${Math.round(prog.ratio * 100)}%"></i></div><small>${escapeAttr(prog.texte)}</small></div>` : ''}
    </div>`);
}

// Collection rangée par famille : badges obtenus, puis le prochain à gagner, le reste replié.
function htmlCollectionBadges(data) {
  const obtenus = new Set(data.badges.map((b) => b.cle_badge));
  const tuile = (cle, classe = '') => {
    const info = LABELS_BADGES[cle];
    const prog = obtenus.has(cle) ? null : progressionBadge(cle, data.compteurs);
    return `<button type="button" class="badge-item ${obtenus.has(cle) ? 'badge-obtenu' : 'badge-verrouille'} ${classe}" data-badge="${cle}">
      <div class="badge-icone">${info.icone}</div><div class="badge-nom">${escapeAttr(info.nom)}</div>
      ${prog && prog.ratio > 0 ? `<div class="mini-barre-badge"><i style="width:${Math.round(prog.ratio * 100)}%"></i></div>` : ''}
    </button>`;
  };
  return FAMILLES_BADGES.map((f) => {
    const cles = Object.keys(LABELS_BADGES)
      .filter((cle) => (REGLES_BADGES[cle]?.[0] ?? 'village') === f.cle && (badgeAGagner(cle) || obtenus.has(cle)))
      // Badges sans palier chiffré (Citoyen éclairé, Maître de l'exploration) en fin de famille.
      .sort((a, b) => (REGLES_BADGES[a]?.[2] ?? 1e9) - (REGLES_BADGES[b]?.[2] ?? 1e9));
    if (!cles.length) return '';
    const gagnes = cles.filter((c) => obtenus.has(c));
    const restants = cles.filter((c) => !obtenus.has(c));
    const [prochain, ...autres] = restants;
    return `<div class="famille-badges">
      <p class="titre-famille-badges">${f.icone} ${f.nom} <i>${gagnes.length}/${cles.length}</i></p>
      <div class="grille-badges">${gagnes.map((c) => tuile(c)).join('')}${prochain ? tuile(prochain, 'badge-prochain') : ''}${autres.map((c) => tuile(c, 'badge-replie')).join('')}</div>
      ${autres.length ? `<button type="button" class="voir-autres-badges">+ ${autres.length} autre${autres.length > 1 ? 's' : ''} à découvrir</button>` : ''}
    </div>`;
  }).join('');
}

// Prochain badge le plus proche (plus forte progression), pour la carte « Ma progression ».
function prochainBadge(data) {
  const obtenus = new Set(data.badges.map((b) => b.cle_badge));
  let meilleur = null;
  Object.keys(REGLES_BADGES).forEach((cle) => {
    if (obtenus.has(cle)) return;
    const prog = progressionBadge(cle, data.compteurs);
    if (!prog || prog.ratio >= 1) return;
    if (!meilleur || prog.ratio > meilleur.prog.ratio) meilleur = { cle, prog };
  });
  return meilleur;
}

function initialesProfil(prenom, nom) {
  return `${(prenom || '').charAt(0)}${(nom || '').charAt(0)}`.toUpperCase() || '🙂';
}

// Ancienneté façon Reddit ("6 mois") — pas de précision au jour près, juste un repère.
function formaterAnciennete(dateCreation) {
  const jours = Math.floor((Date.now() - new Date(dateCreation).getTime()) / 86400000);
  if (jours < 1) return 'Aujourd\'hui';
  if (jours < 30) return `${jours} jour${jours > 1 ? 's' : ''}`;
  if (jours < 365) { const mois = Math.floor(jours / 30); return `${mois} mois`; }
  const annees = Math.floor(jours / 365);
  return `${annees} an${annees > 1 ? 's' : ''}`;
}

async function chargerProfil() {
  const zone = document.getElementById('contenu-profil');
  if (!zone) return;
  zone.innerHTML = `<p class="dechets-vide">Chargement…</p>`;

  const res = await appelApi(`/${window.COMMUNE_SLUG}/profil`);
  if (!res.ok) {
    zone.innerHTML = `<p class="dechets-vide">Impossible de charger le profil.</p>`;
    return;
  }
  const data = await res.json();

  const xpDansNiveau = data.xp - data.xp_niveau_actuel;
  const xpPourNiveau = data.xp_niveau_suivant - data.xp_niveau_actuel;
  const pct = xpPourNiveau > 0 ? Math.round((xpDansNiveau / xpPourNiveau) * 100) : 100;
  // La photo perso remplace le logo de la commune (repli sur le logo, puis sur l'icône par défaut).
  const photoOuLogo = data.photo_profil_url || window.COMMUNE_LOGO_URL;
  // Collection des badges de parcours (badges-parcours.js) : catégorie affichée seulement s'il y a
  // quelque chose à montrer (badge gagné, parcours à badge à faire ou grand badge du village).
  const htmlParcours = data.parcours && typeof htmlCollectionParcours === 'function' ? htmlCollectionParcours(data.parcours) : '';

  // Compteurs des badges : renvoyés par GET /profil (2026-11-30).
  data.compteurs = {
    streak_actuel: data.streak_actuel, niveau: data.niveau, validations_donnees: data.validations_donnees,
    signalements_confirmes: data.signalements_confirmes, enigmes_trouvees: data.enigmes_trouvees,
    etapes_chasse_validees: data.etapes_chasse_validees, chasses_terminees: data.chasses_terminees,
    streak_exploration_actuel: data.streak_exploration_actuel, articles_lus: data.articles_lus,
    evenements_crees: data.evenements_crees, evenements_reussis: data.evenements_reussis,
    parrainages_valides: data.parrainages_valides, parrainages_communes: data.parrainages_communes,
    parrainages_pionniers: data.parrainages_pionniers, quiz_serie: data.quiz_serie,
    anciennete_jours: Math.floor((Date.now() - new Date(data.created_at).getTime()) / 86400000),
    ...(data.compteurs || {}),
  };
  const nbBadgesTotal = Object.keys(LABELS_BADGES).filter((c) => badgeAGagner(c) || data.badges.some((b) => b.cle_badge === c)).length;
  const derniersBadges = data.badges.filter((b) => LABELS_BADGES[b.cle_badge]).slice(-4).reverse();
  const prochain = prochainBadge(data);
  const p = data.participation;
  const participationVide = !p || (!p.score_citoyen && !p.historique_recent.length && !p.badges.some((b) => b.debloque) && !p.suspendu_jusqu_au);

  zone.innerHTML = `
    <div class="banniere-profil ${data.banniere_url ? 'avec-image' : ''}" style="${data.banniere_url ? `background-image:url('${escapeAttr(data.banniere_url)}');` : ''}">
      <label for="input-banniere-profil" id="btn-changer-banniere" class="bouton-changer-media bouton-changer-banniere" title="Changer la bannière" role="button">📷</label>
      <div class="badge-xp-commune badge-xp-profil-hero" style="--pct: ${pct};">
        <div class="interieur-badge-xp">
          ${data.photo_profil_url ? `<img src="${escapeAttr(data.photo_profil_url)}" alt="">` : `<span class="initiales-profil">${escapeAttr(initialesProfil(data.prenom, data.nom))}</span>`}
        </div>
        <div class="niveau-overlay-badge-xp">${data.niveau}</div>
        <label for="input-photo-profil" id="btn-changer-photo" class="bouton-changer-media bouton-changer-photo" title="Changer la photo" role="button">📷</label>
      </div>
    </div>
    <!-- Ouverts par les <label for> ci-dessus (geste natif) et non par input.click() : l'appli
         installée sur iPhone n'ouvrait pas le sélecteur de photos (2026-11-14). Champs invisibles
         mais pas display:none, pour la même raison. -->
    <input type="file" id="input-photo-profil" accept="image/jpeg,image/png,image/webp" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;">
    <input type="file" id="input-banniere-profil" accept="image/jpeg,image/png,image/webp" style="position:absolute;width:1px;height:1px;opacity:0;overflow:hidden;">

    <div class="identite-profil-hero">
      <strong>${escapeAttr(data.prenom)} ${escapeAttr(data.nom)} <button type="button" id="btn-editer-identite" title="Modifier mon nom" style="background:none;border:none;cursor:pointer;font-size:14px;padding:0 0 0 4px;">✏️</button></strong>
      <small>Niveau ${data.niveau} · membre depuis ${formaterAnciennete(data.created_at).toLowerCase()}</small>
      <div class="barre-xp-profil" role="img" aria-label="${xpDansNiveau} sur ${xpPourNiveau} points"><i style="width:${pct}%"></i></div>
      <small>Encore <b>${Math.max(0, xpPourNiveau - xpDansNiveau)} XP</b> avant le niveau ${data.niveau + 1}</small>
    </div>

    <div class="recap-stats-profil">
      <div><strong>${data.contributions_total}</strong><span>Contribution${data.contributions_total > 1 ? 's' : ''}</span></div>
      <div><strong>🔥 ${data.streak_actuel}</strong><span>jour${data.streak_actuel > 1 ? 's' : ''} d'affilée</span></div>
      <div><strong>🏅 ${data.badges.filter((b) => LABELS_BADGES[b.cle_badge]).length}</strong><span>badges</span></div>
    </div>

    <!-- Ma progression : toujours visible (prochain badge, derniers obtenus, collection). -->
    <div class="carte-progression-profil">
      <p class="titre-carte-progression">🏆 Ma progression <span>record 🔥 ${data.streak_record} jours</span></p>
      ${prochain ? `
        <button type="button" class="prochain-badge-profil" data-badge="${prochain.cle}">
          <span class="icone-prochain-badge">${LABELS_BADGES[prochain.cle].icone}</span>
          <span class="texte-prochain-badge"><small>Prochain badge</small><strong>${escapeAttr(LABELS_BADGES[prochain.cle].nom)}</strong>
            <span class="barre-badge"><i style="width:${Math.round(prochain.prog.ratio * 100)}%"></i></span>
            <small>${escapeAttr(prochain.prog.texte)}</small></span>
          <span class="chevron-prochain">›</span>
        </button>` : ''}
      ${derniersBadges.length ? `<p class="sous-titre-progression">Derniers badges obtenus</p>
        <div class="derniers-badges-profil">${derniersBadges.map((b) => `<button type="button" data-badge="${b.cle_badge}"><span>${LABELS_BADGES[b.cle_badge].icone}</span>${escapeAttr(LABELS_BADGES[b.cle_badge].nom)}</button>`).join('')}</div>` : ''}
      <button type="button" class="cta-inviter-progression"><span>🤝</span><span><b>Invitez un proche : +${XP_PAR_PROCHE} XP</b><small>${escapeAttr(texteProchainPalier(data.parrainage?.valides ?? 0))}</small></span><i>›</i></button>
      <button type="button" class="comment-gagner-points">💡 Comment gagner des points ?</button>
      <button type="button" class="voir-collection-badges" aria-expanded="false">Voir tous mes badges (${data.badges.filter((b) => LABELS_BADGES[b.cle_badge]).length}/${nbBadgesTotal}) ▾</button>
      <div class="collection-badges-profil" hidden>
        <p class="aide-collection-badges">Touchez un badge pour savoir comment l'obtenir.</p>
        ${htmlCollectionBadges(data)}
      </div>
    </div>

    ${htmlParcours ? `
    <div class="carte-categorie-profil" id="categorie-parcours-profil">
      <button type="button" class="entete-categorie-profil"><span>🗺️ Mes parcours</span><span class="chevron">▾</span></button>
      <div class="corps-categorie-profil" hidden>${htmlParcours}</div>
    </div>` : ''}

    ${participationVide ? `
    <div class="ligne-participation-vide"><span>🌱</span><p><strong>Participation citoyenne</strong>Participez à une action du village (nettoyage, plantation, atelier, réunion…) : la mairie la valide et vous gagnez vos premiers points citoyens.</p></div>` : `
    <div class="carte-categorie-profil">
      <button type="button" class="entete-categorie-profil"><span>🌍 Participation citoyenne · ${p.score_citoyen} pts</span><span class="chevron">▾</span></button>
      <div class="corps-categorie-profil" hidden>
        ${renderSectionParticipationCitoyenne(data.participation)}
      </div>
    </div>`}

    <p class="titre-groupe-profil">Faire vivre l'application</p>
    <div class="groupe-reglages-profil">
    <div class="carte-categorie-profil">
      <button type="button" class="entete-categorie-profil"><span>📣 Inviter des proches${data.parrainage?.valides ? ` · ${data.parrainage.valides} 🤝` : ''}</span><span class="chevron">▾</span></button>
      <div class="corps-categorie-profil" hidden>
        <!-- Parrainage (migration 126) : lien personnel, le proche choisit SA commune, où qu'elle soit. -->
        <p class="intro-invitation">Voisins, famille, amis d'un autre village : invitez-les avec <strong>votre lien personnel</strong>. Chacun s'inscrit dans <strong>sa propre commune</strong>, où qu'elle soit en France.</p>
        <div class="gain-invitation"><span>🎁</span><p><b>+${XP_PAR_PROCHE} XP par proche</b> (et +20 XP de bienvenue pour lui) dès qu'il s'est servi de l'application 3 jours différents. <b>Plus vous invitez, plus ça rapporte</b> : un bonus et un badge à chaque palier.</p></div>
        ${htmlEchelleParrainage(data.parrainage?.valides ?? 0)}
        ${data.parrainage && (data.parrainage.valides || data.parrainage.en_attente) ? `
          <div class="stats-invitation">
            <div><strong>${data.parrainage.valides}</strong><span>proche${data.parrainage.valides > 1 ? 's' : ''} inscrit${data.parrainage.valides > 1 ? 's' : ''}</span></div>
            <div><strong>${data.parrainage.dans_mon_village}</strong><span>dans mon village</span></div>
            <div><strong>${data.parrainage.ailleurs}</strong><span>ailleurs</span></div>
            ${data.parrainage.en_attente ? `<div><strong>${data.parrainage.en_attente}</strong><span>en attente</span></div>` : ''}
          </div>` : ''}
        <button type="button" id="btn-partager-commune" class="bouton-pilule-profil bouton-invitation-principal">📤 Partager mon lien d'invitation</button>
        <div class="cibles-invitation"><span>Message tout prêt pour :</span>
          <button type="button" data-cible-invitation="foyer">🏠 Mon foyer</button>
          <button type="button" data-cible-invitation="voisin">🏡 Un voisin</button>
          <button type="button" data-cible-invitation="ami">💌 Un ami ou une amie</button>
        </div>
        <button type="button" id="btn-qr-commune" class="bouton-pilule-profil" style="margin-top:8px;color:var(--eau);border-color:var(--eauL);">📱 Montrer mon QR code</button>
      </div>
    </div>

    <div class="carte-categorie-profil">
      <button type="button" class="entete-categorie-profil"><span>⭐ Noter l'application</span><span class="chevron">▾</span></button>
      <div class="corps-categorie-profil" hidden>
        <p style="font-size:12.5px;color:var(--roseau);margin:0 0 10px;">Ton avis nous aide à améliorer Plateforme-Agora.</p>
        <div class="etoiles-note" id="etoiles-note-app">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="etoile-note" data-note="${n}" aria-label="${n} étoile(s)">★</button>`).join('')}
        </div>
        <textarea id="commentaire-avis-app" placeholder="Ce qui te plaît, ce qui te manque… (facultatif)" maxlength="1000">${escapeAttr(data.mon_avis?.commentaire || '')}</textarea>
        <button type="button" id="btn-envoyer-avis" class="bouton-pilule-profil" style="color:var(--eau);border-color:var(--eauL);">Envoyer mon avis</button>
        <p id="msg-avis-app" style="font-size:12px;margin-top:6px;"></p>
      </div>
    </div>
    </div>
  `;

  // Badges : fiche au toucher (obtenu ou à gagner), collection dépliable, familles dépliables.
  zone.querySelectorAll('[data-badge]').forEach((b) => b.addEventListener('click', () => ouvrirFicheBadge(b.dataset.badge, data)));
  zone.querySelector('.comment-gagner-points').addEventListener('click', ouvrirCommentGagnerPoints);
  zone.querySelector('.cta-inviter-progression').addEventListener('click', () => partagerLienInvitation());
  zone.querySelectorAll('[data-cible-invitation]').forEach((b) => b.addEventListener('click', () => partagerLienInvitation(b.dataset.cibleInvitation)));
  const btnCollection = zone.querySelector('.voir-collection-badges');
  btnCollection.addEventListener('click', () => {
    const collection = zone.querySelector('.collection-badges-profil');
    collection.hidden = !collection.hidden;
    btnCollection.setAttribute('aria-expanded', String(!collection.hidden));
    btnCollection.textContent = btnCollection.textContent.replace(/[▾▴]$/, collection.hidden ? '▾' : '▴');
  });
  zone.querySelectorAll('.voir-autres-badges').forEach((b) => b.addEventListener('click', () => {
    b.closest('.famille-badges').classList.add('depliee');
    b.remove();
  }));

  const categorieParcours = document.getElementById('categorie-parcours-profil');
  if (categorieParcours) {
    initCollectionParcours(categorieParcours, data.parcours, data.prenom);
    // Arrivée depuis « Voir ma collection » de l'animation de déblocage : catégorie dépliée.
    if (window.OUVRIR_COLLECTION_PARCOURS) {
      window.OUVRIR_COLLECTION_PARCOURS = false;
      categorieParcours.querySelector('.corps-categorie-profil').hidden = false;
      categorieParcours.querySelector('.chevron').textContent = '▲';
      setTimeout(() => categorieParcours.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
    }
  }
  initUploadsMediaProfil();
  initNoterApplication(data.mon_avis);
  initReglagesRgpdProfil(data);
  initEditionIdentite(data);
  initInviterVoisins();
}

// ── Inviter mes voisins : QR code de la commune + partage du lien ──

function initInviterVoisins() {
  const btnQr = document.getElementById('btn-qr-commune');
  const btnPartage = document.getElementById('btn-partager-commune');
  // Lien personnel (GET /profil/invitation, migration 126), chargé une fois au premier toucher.
  let invitation = null;
  const chargerInvitation = async () => {
    if (invitation) return invitation;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/invitation`);
    invitation = res.ok ? await res.json() : null;
    return invitation;
  };

  btnQr?.addEventListener('click', async () => {
    const overlay = ouvrirModaleFormulaire('Mon QR code d\'invitation', `<div id="zone-qr-commune" style="text-align:center;"><p class="dechets-vide">Chargement…</p></div>`);
    const inv = await chargerInvitation();
    const zone = overlay.querySelector('#zone-qr-commune');
    if (!inv) { zone.innerHTML = `<p class="dechets-vide">Impossible de générer le QR code.</p>`; return; }
    zone.innerHTML = `
      <div class="cadre-qr-commune">${inv.svg}</div>
      <p style="font-size:13px;color:var(--boue);margin-top:10px;">Faites scanner ce code : votre proche choisit sa commune et crée son compte.</p>
      <p style="font-size:12px;font-family:'DM Mono',monospace;word-break:break-all;color:var(--roseau);">${escapeAttr(inv.lien)}</p>
    `;
  });

  btnPartage?.addEventListener('click', () => partagerLienInvitation());
}

// Partage du lien personnel (aussi appelé par la célébration et « Invitez un proche »).
let invitationProfil = null;
// Messages tout prêts selon la personne invitée (« Mes premiers pas », 2026-12-01).
const TEXTES_INVITATION = {
  general: 'Je t\'invite sur Plateforme-Agora, l\'application des villages : actualités de la mairie, entraide, agenda, balades… Choisis ta commune et crée ton compte :',
  foyer: 'Je me suis inscrit sur l\'application de notre village : alertes, poubelles, agenda, quiz du jour… Inscris-toi aussi, ça prend une minute :',
  voisin: 'Bonjour ! Notre village a son application (perdu/trouvé, entraide, agenda, alertes). Plus on est nombreux, plus elle est utile : rejoignez-nous !',
  ami: 'Coucou ! J\'utilise Plateforme-Agora, l\'appli des villages : actus de la mairie, entraide, agenda, quiz du jour… Inscris-toi dans TA commune, où qu\'elle soit en France, ça prend une minute :',
};
async function partagerLienInvitation(cible) {
  const texte = TEXTES_INVITATION[typeof cible === 'string' ? cible : 'general'] || TEXTES_INVITATION.general;
  if (!invitationProfil) {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/invitation`);
    invitationProfil = res.ok ? await res.json() : null;
  }
  const inv = invitationProfil;
  if (!inv) { afficherToastMessage('Lien d\'invitation indisponible, réessayez.', 'erreur'); return; }
  if (navigator.share) {
    try { await navigator.share({ title: 'Plateforme-Agora', text: texte, url: inv.lien }); }
    catch { /* partage annulé par l'utilisateur */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(inv.lien);
    afficherToastMessage('Lien copié : collez-le dans un message.', 'succes');
  } catch {
    afficherToastMessage(inv.lien, 'info');
  }
}

// ── Paliers du parrainage (miroir de PALIERS_PARRAINAGE, worker/src/lib/parrainage.ts) ──
const XP_PAR_PROCHE = 40;
const PALIERS_PARRAINAGE = [
  { n: 1, bonus: 20, badge: 'ambassadeur' }, { n: 3, bonus: 50, badge: 'messager' },
  { n: 5, bonus: 100, badge: 'grand_ambassadeur' }, { n: 10, bonus: 200, badge: 'heraut' },
  { n: 15, bonus: 300, badge: 'batisseur_village' }, { n: 25, bonus: 500, badge: 'phare_village' },
  { n: 50, bonus: 1000, badge: 'fondateur_villages' },
];
const prochainPalierParrainage = (total) => PALIERS_PARRAINAGE.find((p) => p.n > total) || null;

function texteProchainPalier(total) {
  const p = prochainPalierParrainage(total);
  if (!p) return 'Tous les paliers atteints : chaque proche rapporte encore +40 XP.';
  const reste = p.n - total;
  return `Encore ${reste} proche${reste > 1 ? 's' : ''} pour ${LABELS_BADGES[p.badge].icone} ${LABELS_BADGES[p.badge].nom} (+${p.bonus} XP bonus)`;
}

// Échelle des paliers : atteints en couleur, le prochain mis en avant avec sa jauge.
function htmlEchelleParrainage(total) {
  const prochain = prochainPalierParrainage(total);
  const precedent = [...PALIERS_PARRAINAGE].reverse().find((p) => p.n <= total)?.n ?? 0;
  const pct = prochain ? Math.round(((total - precedent) / (prochain.n - precedent)) * 100) : 100;
  return `<div class="echelle-parrainage">
      ${PALIERS_PARRAINAGE.map((p) => `<div class="palier-parrainage ${p.n <= total ? 'atteint' : ''} ${p === prochain ? 'prochain' : ''}">
        <span class="icone-palier">${LABELS_BADGES[p.badge].icone}</span><b>${p.n}</b><small>+${p.bonus}</small></div>`).join('')}
    </div>
    <div class="jauge-palier-parrainage"><div class="barre-badge"><i style="width:${pct}%"></i></div><small>${escapeAttr(texteProchainPalier(total))}</small></div>`;
}

// ── Modifier son prénom / nom ──

function initEditionIdentite(data) {
  const btn = document.getElementById('btn-editer-identite');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const html = `
      <form id="form-identite">
        <label style="display:block;font-size:12.5px;color:var(--roseau);margin-bottom:3px;">Prénom</label>
        <input type="text" id="edit-prenom" maxlength="80" autocomplete="given-name" required value="${escapeAttr(data.prenom || '')}">
        <label style="display:block;font-size:12.5px;color:var(--roseau);margin:10px 0 3px;">Nom</label>
        <input type="text" id="edit-nom" maxlength="80" autocomplete="family-name" required value="${escapeAttr(data.nom || '')}">
        <button type="submit" style="margin-top:12px;">Enregistrer</button>
      </form>
    `;
    const overlay = ouvrirModaleFormulaire('Modifier mon identité', html);
    overlay.querySelector('#form-identite').addEventListener('submit', async (e) => {
      e.preventDefault();
      const prenom = overlay.querySelector('#edit-prenom').value.trim();
      const nom = overlay.querySelector('#edit-nom').value.trim();
      if (!prenom || !nom) return;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/identite`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prenom, nom }),
      });
      if (res.ok) {
        fermerModaleFormulaire(overlay);
        afficherToastMessage('Identité mise à jour.', 'succes');
        chargerProfil();
      } else {
        const d = await res.json();
        afficherToastMessage(texteErreur(d), 'erreur');
      }
    });
  });
}

// ── Noter l'application (1 à 5 étoiles + commentaire), destiné au futur back-office ──

function initNoterApplication(monAvis) {
  const zoneEtoiles = document.getElementById('etoiles-note-app');
  if (!zoneEtoiles) return;
  let note = monAvis?.note || 0;

  const peindreEtoiles = () => {
    zoneEtoiles.querySelectorAll('.etoile-note').forEach((etoile) => {
      etoile.classList.toggle('active', Number(etoile.dataset.note) <= note);
    });
  };
  peindreEtoiles();

  zoneEtoiles.querySelectorAll('.etoile-note').forEach((etoile) => {
    etoile.addEventListener('click', () => { note = Number(etoile.dataset.note); peindreEtoiles(); });
  });

  document.getElementById('btn-envoyer-avis').addEventListener('click', async () => {
    const msg = document.getElementById('msg-avis-app');
    if (!note) { msg.style.color = 'var(--rouge)'; msg.textContent = 'Choisis une note (1 à 5 étoiles).'; return; }
    const commentaire = document.getElementById('commentaire-avis-app').value.trim();
    const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/avis`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note, commentaire }),
    });
    if (res.ok) { msg.style.color = 'var(--prairie)'; msg.textContent = 'Merci pour ton avis ! 🙏'; }
    else { msg.style.color = 'var(--rouge)'; msg.textContent = 'Erreur, réessaie.'; }
  });
}

// ── Photo de profil et bannière personnelles ──

function initUploadsMediaProfil() {
  const inputPhoto = document.getElementById('input-photo-profil');
  const inputBanniere = document.getElementById('input-banniere-profil');

  inputPhoto?.addEventListener('change', (e) => {
    if (e.target.files[0]) envoyerMediaProfil('photo', e.target.files[0]);
  });
  inputBanniere?.addEventListener('change', (e) => {
    if (e.target.files[0]) envoyerMediaProfil('banniere', e.target.files[0]);
  });
}

async function envoyerMediaProfil(type, fichier) {
  // Pas de compresserImage() : elle convertit systématiquement en JPEG, ce qui détruirait la
  // transparence d'un PNG (même raison que le logo de la commune et de l'annuaire).
  const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/${type}`, {
    method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
  });
  if (res.ok) {
    chargerProfil();
  } else {
    const data = await res.json();
    afficherToastMessage(data.erreur || 'Échec de l\'envoi.', 'erreur');
  }
}

// ── Déconnexion + volets repliables des catégories — attachés une seule fois (éléments
// statiques de index.html), pas à chaque rechargement du profil. ──

function initBoutonDeconnexionProfil() {
  const btn = document.getElementById('btn-deconnexion');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    await appelApi(`/${window.COMMUNE_SLUG}/auth/logout`, { method: 'POST' });
    document.location.href = 'connexion.html';
  });
}


const LABELS_ROLE_COMPTE_LIE = { admin: 'Admin', elu: 'Élu', maire: 'Maire', superadmin: 'Superadmin' };

// Comptes reliés par le staff (voir backoffice) : bascule en un clic, sans mot de passe ni
// déconnexion — contrairement au bouton manuel ci-dessus qui reste le repli pour une commune
// pas encore reliée.
async function chargerComptesLies() {
  const zone = document.getElementById('liste-comptes-lies');
  if (!zone) return;
  const res = await appelApi(`/${window.COMMUNE_SLUG}/auth/mes-communes-liees`);
  if (!res.ok) { zone.innerHTML = ''; return; }
  const { comptes } = await res.json();
  if (!comptes.length) { zone.innerHTML = ''; return; }

  zone.innerHTML = `
    <p style="font-size:11.5px;color:var(--roseau);margin:0 0 6px;font-weight:600;">Comptes reliés</p>
    ${comptes.map((c) => `
      <button type="button" class="bouton-deconnexion-profil btn-basculer-compte-lie" data-id="${c.user_id}"
        style="color:var(--eau);border-color:var(--eauL);margin-top:6px;display:flex;justify-content:space-between;align-items:center;padding-inline:16px;">
        <span>🏛️ ${escapeAttr(c.commune_nom)}</span>
        <span style="font-size:11px;color:var(--roseau);">${LABELS_ROLE_COMPTE_LIE[c.role] ?? c.role}</span>
      </button>
    `).join('')}
  `;
  zone.querySelectorAll('.btn-basculer-compte-lie').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/auth/basculer/${btn.dataset.id}`, { method: 'POST' });
      if (!res.ok) { btn.disabled = false; afficherToastMessage('Impossible de basculer vers ce compte.', 'erreur'); return; }
      const { slug } = await res.json();
      document.location.href = `/${slug}/`;
    });
  });
}

function initTogglesCategoriesProfil() {
  document.getElementById('onglet-profil')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.entete-categorie-profil');
    if (!btn) return;
    const corps = btn.nextElementSibling;
    const seraOuvert = corps.hidden;
    corps.hidden = !seraOuvert;
    btn.querySelector('.chevron').textContent = seraOuvert ? '▲' : '▾';
  });
}

// ── Score de participation citoyenne — système séparé de l'XP/niveau ci-dessus, voir
// worker/src/lib/points-citoyens.ts. Les badges sont récupérés dynamiquement (contrairement
// à LABELS_BADGES codé en dur) car pilotés en base par le superadmin. ──

function renderSectionParticipationCitoyenne(participation) {
  if (!participation) return '';

  const badgesDebloques = participation.badges.filter((b) => b.debloque).length;

  return `
    <div class="carte-dashboard carte-score-citoyen">
      <div class="palier-cercle">${participation.palier_actuel ? '🌍' : '🌱'}</div>
      <div class="details-score-citoyen">
        <strong>${participation.palier_actuel ? escapeAttr(participation.palier_actuel.nom) : 'Pas encore de palier'}</strong>
        <div class="jauge" style="margin-top:6px;"><div class="jauge-remplie" style="width:${participation.progression_pct}%"></div></div>
        <small style="color:var(--roseau);">${participation.palier_suivant
          ? `Prochain palier : ${escapeAttr(participation.palier_suivant.nom)}`
          : (participation.palier_actuel ? 'Palier maximum atteint 🎉' : 'Participez à une première action pour débuter')}</small>
        <p style="font-family:'DM Mono',monospace;font-size:13px;color:var(--prairie);font-weight:700;margin:6px 0 0;">${participation.score_citoyen} points</p>
      </div>
    </div>

    <div class="carte-dashboard streak-carte">
      <div><span class="streak-nombre">🔥 ${participation.streak_actuel}</span><span class="streak-label">action(s) d'affilée</span></div>
      <div><span class="streak-nombre">🏆 ${participation.streak_record}</span><span class="streak-label">record personnel</span></div>
    </div>

    ${participation.suspendu_jusqu_au ? `<p class="suspension-participation">⏸️ Inscriptions à de nouvelles actions suspendues jusqu'au ${new Date(participation.suspendu_jusqu_au).toLocaleDateString('fr-FR')} (plusieurs absences non signalées).</p>` : ''}

    <h3 style="font-size:15px;margin-top:18px;">Badges citoyens (${badgesDebloques}/${participation.badges.length})</h3>
    <div class="grille-badges">
      ${participation.badges.length ? participation.badges.map((b) => `
        <div class="badge-item ${b.debloque ? 'badge-obtenu' : 'badge-verrouille'}" title="${escapeAttr(b.description || '')}">
          <div class="badge-icone">${b.visuel_url ? `<img src="${b.visuel_url}" alt="">` : '🏅'}</div>
          <div class="badge-nom">${escapeAttr(b.nom)}</div>
        </div>
      `).join('') : '<p class="dechets-vide">Aucun badge citoyen pour l\'instant.</p>'}
    </div>

    <h3 style="font-size:15px;margin-top:18px;">Historique récent</h3>
    <div class="historique-participation">
      ${participation.historique_recent.length ? participation.historique_recent.map((h) => `
        <div class="ligne-toggle-onglet">
          <span>${escapeAttr(h.raison)}${h.valide_par_nom ? ` · validé par ${escapeAttr(h.valide_par_nom)}` : ''}</span>
          <span style="font-family:'DM Mono',monospace;color:${h.montant >= 0 ? 'var(--prairie)' : 'var(--rouge)'};">${h.montant >= 0 ? '+' : ''}${h.montant}</span>
        </div>
      `).join('') : '<p class="dechets-vide">Aucune activité pour l\'instant.</p>'}
    </div>
  `;
}

// ── Droits RGPD : export de mes données, suppression de mon compte ──

function initReglagesRgpdProfil(data) {
  const zone = document.getElementById('reglages-rgpd-profil');
  if (!zone) return;

  // Nom affiché aux autres habitants sur ses publications (voir worker/src/lib/nom-public.ts).
  const initiale = (data.nom || '').trim().charAt(0).toUpperCase();
  const choixNom = data.affichage_nom || 'initiale';
  const optionNom = (valeur, libelle) => `<option value="${valeur}" ${choixNom === valeur ? 'selected' : ''}>${libelle}</option>`;

  zone.innerHTML = `
    <label for="select-affichage-nom" style="display:block;font-size:13px;font-weight:600;margin-bottom:4px;">Mon nom sur mes publications et dans les classements</label>
    <select id="select-affichage-nom">
      ${optionNom('initiale', `${escapeAttr(data.prenom || '')} ${initiale ? initiale + '.' : ''} (prénom et initiale)`)}
      ${optionNom('anonyme', 'Anonyme')}
    </select>
    <p style="font-size:11.5px;color:var(--roseau);margin:4px 0 14px;">
      Ce que voient les autres habitants sur vos photos, messages, annonces et événements, y compris ceux déjà publiés, et dans les classements des chasses au trésor, y compris dans les autres villages où vous jouez.
      La mairie peut toujours vous identifier en cas de signalement.
    </p>

    <button type="button" id="btn-changer-mdp" class="bouton-pilule-profil" style="color:var(--eau);border-color:var(--eauL);">🔑 Changer mon mot de passe</button>
    <button type="button" id="btn-telecharger-donnees" class="bouton-pilule-profil" style="margin-top:8px;color:var(--eau);border-color:var(--eauL);">📥 Télécharger mes données</button>
    <button type="button" id="btn-supprimer-compte" class="bouton-pilule-profil" style="margin-top:8px;color:var(--rouge);border-color:var(--rouge);">🗑️ Supprimer mon compte</button>
    <p style="font-size:11.5px;color:var(--roseau);margin-top:6px;">
      La suppression efface définitivement vos données personnelles (email, mot de passe, nom).
      Le contenu que vous avez publié reste visible mais n'est plus rattaché à votre identité.
    </p>

    <div class="liens-legaux-profil">
      <a href="/confidentialite.html" target="_blank" rel="noopener">📄 Politique de confidentialité (RGPD)</a>
      <a href="/mentions-legales.html" target="_blank" rel="noopener">📄 Mentions légales</a>
      <a href="/conditions-utilisation.html" target="_blank" rel="noopener">📄 Conditions générales d'utilisation</a>
      <a href="/${window.COMMUNE_SLUG}/accessibilite" target="_blank" rel="noopener">📄 Accessibilité : non conforme</a>
    </div>
  `;

  zone.querySelector('#select-affichage-nom').addEventListener('change', async (e) => {
    const select = e.target;
    const precedent = data.affichage_nom || 'initiale';
    const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/affichage-nom`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ affichage_nom: select.value }),
    });
    if (res.ok) {
      data.affichage_nom = select.value;
      afficherToastMessage('Choix enregistré.', 'succes');
    } else {
      select.value = precedent;
      afficherToastMessage("Impossible d'enregistrer ce choix, réessayez dans un instant.", 'erreur');
    }
  });

  zone.querySelector('#btn-changer-mdp').addEventListener('click', () => {
    const html = `
      <form id="form-changer-mdp">
        <label style="display:block;font-size:12.5px;color:var(--roseau);margin-bottom:3px;">Mot de passe actuel</label>
        <input type="password" id="mdp-actuel" autocomplete="current-password" required>
        <label style="display:block;font-size:12.5px;color:var(--roseau);margin:10px 0 3px;">Nouveau mot de passe</label>
        <input type="password" id="mdp-nouveau" autocomplete="new-password" minlength="6" required>
        <label style="display:block;font-size:12.5px;color:var(--roseau);margin:10px 0 3px;">Confirmer le nouveau mot de passe</label>
        <input type="password" id="mdp-confirmation" autocomplete="new-password" minlength="6" required>
        <p id="msg-changer-mdp" style="font-size:12px;color:var(--rouge);margin-top:8px;"></p>
        <button type="submit" style="margin-top:12px;">Enregistrer</button>
      </form>
    `;
    const overlay = ouvrirModaleFormulaire('Changer mon mot de passe', html);
    window.ajouterBoutonsMotDePasse?.(overlay);
    overlay.querySelector('#form-changer-mdp').addEventListener('submit', async (e) => {
      e.preventDefault();
      const actuel = overlay.querySelector('#mdp-actuel').value;
      const nouveau = overlay.querySelector('#mdp-nouveau').value;
      const confirmation = overlay.querySelector('#mdp-confirmation').value;
      const msg = overlay.querySelector('#msg-changer-mdp');
      if (nouveau !== confirmation) { msg.textContent = 'Les deux mots de passe ne correspondent pas.'; return; }

      const res = await appelApi(`/${window.COMMUNE_SLUG}/profil/mot-de-passe`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mot_de_passe_actuel: actuel, nouveau_mot_de_passe: nouveau }),
      });
      if (res.ok) {
        fermerModaleFormulaire(overlay);
        afficherToastMessage('Mot de passe changé.', 'succes');
      } else {
        const d = await res.json();
        msg.textContent = typeof d.erreur === 'string' ? d.erreur : 'Mot de passe invalide (6 caractères minimum).';
      }
    });
  });

  zone.querySelector('#btn-telecharger-donnees').addEventListener('click', async () => {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/auth/mes-donnees`);
    if (!res.ok) { afficherToastMessage('Erreur lors de la récupération de vos données.', 'erreur'); return; }
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = 'mes-donnees-agora.json';
    lien.click();
    URL.revokeObjectURL(url);
  });

  zone.querySelector('#btn-supprimer-compte').addEventListener('click', async () => {
    if (!confirm('Supprimer définitivement votre compte ? Cette action est irréversible : votre email, votre nom et votre mot de passe seront effacés. Le contenu que vous avez publié restera visible mais anonyme.')) return;
    if (!confirm('Dernière confirmation : voulez-vous vraiment continuer ?')) return;

    const res = await appelApi(`/${window.COMMUNE_SLUG}/auth/moi`, { method: 'DELETE' });
    if (res.ok) {
      document.location.href = 'connexion.html';
    } else {
      afficherToastMessage('Erreur lors de la suppression du compte.', 'erreur');
    }
  });
}
