// outils/verifier-backoffice/verifier.cjs — filet de sécurité du backoffice (2026-12-02).
//
// Ouvre CHAQUE écran du backoffice (13 vues + les 5 onglets de la fiche commune + la fiche d'un
// prospect + la carte et les réponses reçues de la prospection) dans Chrome sans fenêtre, avec
// les fichiers LOCAUX de frontend/ et une API ENTIÈREMENT SIMULÉE (données fictives ci-dessous) :
// aucune requête ne part vers plateforme-agora.fr ni vers le Worker, aucun identifiant n'est
// demandé, rien n'est écrit nulle part. Toute erreur JavaScript ou Alpine est listée par écran.
//
// Usage (une fois : npm install dans ce dossier) :
//   cd outils/verifier-backoffice && npm install && node verifier.cjs
//   CHROME="chemin/vers/chrome" node verifier.cjs   (si Chrome n'est pas au chemin Windows habituel)
//   node verifier.cjs --captures                    (enregistre aussi une capture par écran dans captures/)
//   node verifier.cjs --instantane=avant.json       (enregistre le texte visible de chaque écran : à
//                                                    comparer avec un 2e instantané après une retouche)
//   BO_RACINE="autre/frontend" node verifier.cjs    (vérifie une autre copie de frontend/, ex. une ancienne version)
// Code de sortie 1 s'il y a au moins une erreur : à lancer avant ET après toute retouche du backoffice.
//
// Contrôles préalables (sans navigateur) :
// - chaque propriété de l'état Alpine n'est définie que dans UN fichier parmi js/app.js et
//   js/espaces/*.js (sinon la dernière fusionnée écrase l'autre sans aucun message) ;
// - chaque script chargé par index.html existe, chaque espace est chargé ET fusionné ;
// - chaque <div data-inclure="vues/…"> pointe vers un fichier existant, et chaque fichier de vues/
//   est inclus exactement une fois (aucun morceau orphelin ou en double).
// Dans le navigateur : plus aucun repère data-inclure ni message « n'a pas pu être chargée ».
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const RACINE = path.resolve(process.env.BO_RACINE || path.join(__dirname, '../../frontend'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CAPTURES = process.argv.includes('--captures');
const INSTANTANE = (process.argv.find((a) => a.startsWith('--instantane=')) || '').split('=')[1] || null;
// Captures : --theme=clair|sombre (sinon thème de l'appareil simulé : clair), --mobile (390 px de large).
const THEME = ({ clair: 'light', sombre: 'dark' })[(process.argv.find((a) => a.startsWith('--theme=')) || '').split('=')[1]] || null;
const MOBILE = process.argv.includes('--mobile');
// Seules les polices de la marque (Google Fonts) peuvent sortir, et seulement pour les captures :
// le rendu doit être fidèle. Tout le reste (tuiles de carte, API…) reste bloqué ou simulé.
const POLICES = /^https:\/\/fonts\.(googleapis|gstatic)\.com$/;
const HOTE = 'https://bo.test';
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json' };

// ── Données fictives ─────────────────────────────────────────────────────────────────────────
const AUJ = new Date().toISOString().slice(0, 10);
const IL_Y_A = (j) => new Date(Date.now() - j * 86400000).toISOString();
// Date à heure fixe (j jours avant aujourd'hui, à h:m UTC) : l'instantané ne varie pas d'une minute à l'autre.
const A_HEURE = (j, hm) => new Date(new Date(AUJ + 'T' + hm + ':00Z').getTime() - j * 86400000).toISOString();
const COMMUNE = {
  id: 'c1', nom: 'Village-Test', slug: 'village-test', code_insee: '80999', population: 420, departement: '80',
  statut_client: 'active', formule: 'autonomie', forfait: '', quota_go: 1, espace_officiel: true, niveau_national: false,
  created_at: IL_Y_A(40), prochaine_echeance: null, lat: 50.05, lng: 1.9, logo_url: null, onglets_config: {},
  email_contact: 'mairie@village-test.example', telephone: '03 22 00 00 00', nb_utilisateurs: 12, stockage_octets: 1024,
  // Référent·e fictif (migration 142) : l'en-tête de la fiche n'affiche ce bloc que s'il existe.
  referent_nom: 'Camille Exemple', referent_fonction: 'Secrétaire de mairie', referent_email: 'secretariat@village-test.example', referent_telephone: '03 22 00 00 01',
};
const PROSPECT = {
  id: 'p1', nom: 'Village-Prospect', code_insee: '80998', statut: 'contacte', population: 300, departement: '80',
  contact_email: 'mairie@prospect.example', contact_telephone: '03 22 11 11 11', commune_id: null, enrichi_le: IL_Y_A(3),
  prochaine_relance_le: AUJ, lat: 50.1, lng: 1.8, nom_maire: 'Martin', prenom_maire: 'Claude', maire_civilite: 'M.', etoiles: 2,
  horaires_ouverture: null, created_at: IL_Y_A(100),
};
const UTILISATEUR = { id: 'u1', prenom: 'Camille', nom: 'Habitant', email: 'camille@exemple.example', role: 'citoyen', commune_id: 'c1', commune_nom: 'Village-Test', created_at: IL_Y_A(10), derniere_connexion: IL_Y_A(1), xp: 120, niveau: 2 };
const LISTES = [
  'communes', 'prospects', 'emails', 'anomalies', 'villages', 'appels', 'evenements', 'entrees', 'factures', 'devis', 'avoirs',
  'annonces', 'utilisateurs', 'avis', 'variantes', 'favoris', 'doublons', 'candidats', 'onglets', 'documents', 'comptes',
  'interactions', 'serie', 'tous', 'numeros_pris', 'onglets_gratuits', 'resultats', 'lignes', 'items', 'staff_liste',
];
function vide() {
  const o = { ok: true, total: 0, pages: 1, page: 1 };
  for (const k of LISTES) o[k] = [];
  return o;
}

// Réponse simulée d'un chemin de l'API backoffice (après /api/backoffice). Les cas particuliers
// d'abord ; le reste reçoit un objet « vide » (listes vides) qui suffit à la plupart des écrans.
function reponseApi(chemin) {
  const [p] = chemin.split('?');
  if (p === '/auth/me') return { staff: { id: 's1', email: 'demo@exemple.example', role: 'admin', libelle: 'Démo', nom: 'Démo' } };
  // Communes clientes variées : statuts, forfaits (payant, gratuit, fondateur), notes, échéance proche.
  if (p === '/administration/communes') return { ...vide(), communes: [
    { ...COMMUNE, nb_citoyens: 12, nb_admin: 1, nb_elu: 2, forfait: 'Complet', quota_go: 2, note_moyenne: 4.6, nb_avis: 5 },
    { ...COMMUNE, id: 'c2', nom: 'Saint-Valery-les-Prés', slug: 'saint-valery-les-pres', population: 2840, nb_citoyens: 87, nb_admin: 2, nb_elu: 4, forfait: 'Fondateur', note_moyenne: 4.9, nb_avis: 14, prochaine_echeance: new Date(Date.now() + 25 * 86400000).toISOString().slice(0, 10) },
    { ...COMMUNE, id: 'c3', nom: 'Bourg-Éveillé', slug: 'bourg-eveille', population: 640, nb_citoyens: 33, nb_admin: 0, nb_elu: 0, forfait: 'Gratuit', note_moyenne: null, nb_avis: 0, espace_officiel: false },
    { ...COMMUNE, id: 'c4', nom: 'Les Hameaux-sur-Somme', slug: 'les-hameaux', population: 1250, nb_citoyens: 41, nb_admin: 1, nb_elu: 1, forfait: 'Complet', statut_client: 'suspendue', note_moyenne: 3.2, nb_avis: 3 },
    { ...COMMUNE, id: 'c5', nom: 'Bonvivre', slug: 'bonvivre', population: 900, nb_citoyens: 15, nb_admin: 1, nb_elu: 1, forfait: 'Gratuit', technique: true, note_moyenne: null, nb_avis: 0 },
  ], apercu: { nb_communes: 4, nb_citoyens: 173, note_moyenne: 4.5, nb_avis: 22 } };
  if (p === '/rituels') {
    const q = (id, question, choix, extra = {}) => ({ id, rang: Number(id.slice(1)), question, choix, masquee: false, servie_le: null, aujourdhui: false, ...extra });
    return {
      source: 'base', jour: AUJ,
      aujourdhui: { question: { id: 'q2', q: 'Vous avez un potager ?', choix: ['Oui', 'Un petit coin', 'Pas encore', 'Non merci'] },
        quiz: [{ id: 'z3', q: 'Quel fleuve traverse Paris ?', choix: ['La Loire', 'La Seine', 'Le Rhône'], bonne: 1, info: 'La Seine.' }, { id: 'z4', q: 'Combien de pattes a une araignée ?', choix: ['6', '8', '10'], bonne: 1, info: 'Huit.' }, { id: 'z5', q: 'Quel est le plus grand océan ?', choix: ['L’Atlantique', 'L’océan Indien', 'Le Pacifique'], bonne: 2, info: 'Le Pacifique.' }] },
      demain: { jour: IL_Y_A(-1).slice(0, 10), question: { id: 'q3', q: 'Chat ou chien ?', choix: ['Chat', 'Chien', 'Les deux', 'Aucun'] },
        quiz: [{ id: 'z6', q: 'Quel arbre produit les glands ?', choix: ['Le hêtre', 'Le chêne', 'Le châtaignier'], bonne: 1, info: 'Le chêne.' }, { id: 'z7', q: 'Qui élit le maire ?', choix: ['Les habitants', 'Le conseil municipal', 'Le préfet'], bonne: 1, info: 'Le conseil.' }, { id: 'z8', q: 'Combien de départements ?', choix: ['95', '101', '120'], bonne: 1, info: '101.' }] },
      questions: [
        q('q1', 'Plutôt marché du dimanche ou supermarché ?', ['Marché', 'Supermarché', 'Les deux'], { servie_le: IL_Y_A(1).slice(0, 10) }),
        q('q2', 'Vous avez un potager ?', ['Oui', 'Un petit coin', 'Pas encore', 'Non merci'], { servie_le: AUJ, aujourdhui: true }),
        q('q3', 'Chat ou chien ?', ['Chat', 'Chien', 'Les deux', 'Aucun']),
        q('q4', 'Vous lisez le bulletin municipal ?', ['En entier', 'En diagonale', 'Rarement'], { masquee: true }),
      ],
      quiz: [
        q('z3', 'Quel fleuve traverse Paris ?', ['La Loire', 'La Seine', 'Le Rhône'], { bonne: 1, info: 'La Seine prend sa source sur le plateau de Langres.', servie_le: AUJ, aujourdhui: true }),
        q('z6', 'Quel arbre produit les glands ?', ['Le hêtre', 'Le chêne', 'Le châtaignier'], { bonne: 1, info: 'Le chêne ; le hêtre donne des faînes.' }),
        q('z9', 'Quel fleuve a donné son nom au département dont Amiens est la préfecture ?', ['La Somme', 'L’Oise', 'L’Authie'], { bonne: 0, info: 'La Somme, qui se jette dans la Manche par une baie célèbre pour ses phoques.', masquee: true }),
      ],
      cycle: { questions: 3, quiz: 1 }, minimum: { questions: 7, quiz: 21 },
    };
  }
  if (p === '/vie-plateforme') return {
    parrainages: { total: 31, en_attente: 4, valides: 26, annules: 1, crees_30j: 14, valides_30j: 11, entre_communes: 9, premiers_habitants: 2, sans_points: 1, plafond_30j: 10,
      plus_actifs: [
        { commune_id: 'c1', commune_nom: 'Village-Test', commune_slug: 'village-test', nom: 'Camille Habitant', crees_30j: 10, valides_30j: 10, en_attente: 0, au_plafond: true },
        { commune_id: 'c2', commune_nom: 'Saint-Valery-les-Prés', commune_slug: 'saint-valery', nom: 'Lou Martin', crees_30j: 3, valides_30j: 1, en_attente: 2, au_plafond: false },
      ] },
    moderation: {
      par_type_30j: { retrait: 3, suspension: 1, masquage_partage: 1, restauration: 1 },
      par_motif_30j: [{ motif: 'publicite', libelle: 'Publicité excessive ou répétée', n: 3 }, { motif: 'hors_sujet', libelle: 'Sans rapport avec la vie locale', n: 1 }],
      suspendues: [{ commune_id: 'c1', commune_nom: 'Village-Test', commune_slug: 'village-test', fiche_nom: 'Boulangerie du Pont', categorie: 'commerce', jusqu_au: IL_Y_A(-12).slice(0, 10), motif: 'Publicité excessive ou répétée' }],
      recentes: Array.from({ length: 10 }, (_, i) => ({
        id: 'd' + i, commune_id: i % 2 ? 'c2' : 'c1', commune_nom: i % 2 ? 'Saint-Valery-les-Prés' : 'Village-Test', commune_slug: i % 2 ? 'saint-valery' : 'village-test',
        type: ['retrait', 'suspension', 'masquage_partage', 'restauration', 'fin_suspension'][i % 5], motif: i % 5 < 2 ? 'Publicité excessive ou répétée' : null,
        jusqu_au: i % 5 === 1 ? IL_Y_A(-12).slice(0, 10) : null, auteur_prevenu: i % 3 !== 0, created_at: A_HEURE(i + 1, '10:00'),
        fiche_nom: i % 2 ? 'Comité des fêtes' : 'Boulangerie du Pont', categorie: i % 2 ? 'association' : 'commerce',
      })),
    },
    fiches: { responsables_actifs: 7, fiches_tenues: 6, par_categorie: { association: 4, commerce: 1, artisan: 1 }, demandes_en_attente: 2, publications_30j: 12, masquees_a_revoir: 1,
      par_commune: [
        { commune_id: 'c1', commune_nom: 'Village-Test', commune_slug: 'village-test', fiches_tenues: 4, demandes: 1, plus_ancienne_demande: IL_Y_A(12), publications_30j: 9, masquees: 1 },
        { commune_id: 'c2', commune_nom: 'Saint-Valery-les-Prés', commune_slug: 'saint-valery', fiches_tenues: 2, demandes: 1, plus_ancienne_demande: IL_Y_A(2), publications_30j: 3, masquees: 0 },
      ] },
    notifications: { appareils: 58, personnes: 47, par_commune: [
      { commune_id: 'c1', commune_nom: 'Village-Test', commune_slug: 'village-test', appareils: 40, personnes: 33, habitants: 52, part: 63, technique: false },
      { commune_id: 'c2', commune_nom: 'Saint-Valery-les-Prés', commune_slug: 'saint-valery', appareils: 12, personnes: 10, habitants: 41, part: 24, technique: false },
      { commune_id: 'cx', commune_nom: 'Explorateurs', commune_slug: 'explorateurs', appareils: 6, personnes: 4, habitants: 0, part: null, technique: false },
    ] },
    explorateurs: { comptes: 23, nouveaux_30j: 5, actifs_30j: 7, bientot_anonymises: 1, jamais_joue: 6, etapes_validees: 88, enigmes_trouvees: 14, chasses_terminees: 9 },
  };
  if (p === '/quota-resend') return { jour: 34, limite_jour: 100, mois: 610, limite_mois: 3000, maj_le: IL_Y_A(0), remise_a_zero: IL_Y_A(0), refus: null };
  if (p === '/administration/parametres-entreprise') return { parametres: {} };
  // Argent : douze mois d'encaissements, une incohérence, un churn ; factures et devis variés.
  if (p === '/administration/chiffre-affaires') {
    const mois = Array.from({ length: 12 }, (_, k) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 11 + k); return d.toISOString().slice(0, 7); });
    const montants = [0, 0, 250, 0, 188, 500, 250, 0, 750, 420, 250, 690];
    return {
      ca_reel: { total: 3298, nb_factures: 11, par_mois: mois.map((m, k) => ({ mois: m, montant: montants[k] })), par_annee: [{ annee: 2026, montant: 3298 }] },
      en_attente: { total: 500, nb_factures: 2 },
      projection: { total: 4120, nb_communes: 9, incoherences: [{ id: 'c4', nom: 'Les Hameaux-sur-Somme', forfait: 'Complet' }] },
      churn: { nb: 1, prix_annuel_perdu_total: 250, evenements: [{ commune_id: 'c4', commune_nom: 'Les Hameaux-sur-Somme', type: 'resiliation', ancien_forfait: 'Complet', duree_engagement_mois: 12, prix_annuel_perdu_annualise: 250, created_at: IL_Y_A(20) }] },
    };
  }
  if (p === '/administration/factures') return { factures: [
    { id: 'f1', numero: 'F-2026-0007', nom_destinataire: 'Commune de Village-Test', objet: 'Abonnement Autonomie 2026-2027', montant_ttc: 250, date_echeance: IL_Y_A(12).slice(0, 10), statut: 'emise', commune_id: 'c1', duree_engagement_mois: 12, total_avoirs_ttc: 0, avoirs: [] },
    { id: 'f2', numero: 'F-2026-0006', nom_destinataire: 'Commune de Saint-Valery-les-Prés', objet: 'Abonnement Accompagné — fondatrice', montant_ttc: 412.5, date_echeance: IL_Y_A(-20).slice(0, 10), statut: 'deposee_chorus', commune_id: 'c2', duree_engagement_mois: 12, total_avoirs_ttc: 0, avoirs: [] },
    { id: 'f3', numero: 'F-2026-0005', nom_destinataire: 'Commune de Bourg-Éveillé', objet: 'Abonnement Autonomie', montant_ttc: 250, date_echeance: IL_Y_A(40).slice(0, 10), statut: 'payee', commune_id: 'c3', duree_engagement_mois: 12, total_avoirs_ttc: 0, avoirs: [] },
    { id: 'f5', numero: 'F-2026-0008', nom_destinataire: 'Commune de Village-Test', objet: 'Création du parcours patrimoine', montant_ttc: 1800, date_echeance: IL_Y_A(-25).slice(0, 10), statut: 'emise', commune_id: 'c1', duree_engagement_mois: null, total_avoirs_ttc: 0, avoirs: [] },
    { id: 'f4', numero: 'F-2026-0004', nom_destinataire: 'Association du Patrimoine', objet: 'Site vitrine', montant_ttc: 900, date_echeance: IL_Y_A(60).slice(0, 10), statut: 'annulee', commune_id: null, total_avoirs_ttc: 900, reste_ttc: 0, avoirs: [{ id: 'a1' }] },
  ] };
  if (p === '/administration/devis') return { devis: [
    { id: 'd1', numero: 'D-2026-0012', nom_destinataire: 'Association du Patrimoine', objet: 'Refonte du site vitrine', montant_ttc: 1200, statut: 'accepte', bon_commande_recu_le: IL_Y_A(3), facture_id: null },
    { id: 'd2', numero: 'D-2026-0011', nom_destinataire: 'Gîte des Prés', objet: 'Photos et textes', montant_ttc: 360, statut: 'envoye', bon_commande_recu_le: null, facture_id: null },
  ] };
  if (p === '/administration/activite') return {
    total: 5, taille: 50, evenements: [
      { type: 'article', auteur_nom: 'Dominique Mairie', titre: 'Marché de Noël samedi', commune_id: 'c1', commune_nom: 'Village-Test', created_at: A_HEURE(0, '09:12') },
      { type: 'compte', auteur_nom: 'Camille Habitant', commune_id: 'c1', commune_nom: 'Village-Test', created_at: A_HEURE(0, '08:05'), badge: 'Nouveau' },
      { type: 'alerte', auteur_nom: 'Lou Martin', titre: 'Lampadaire éteint rue de l’Église', commune_id: 'c2', commune_nom: 'Saint-Valery-les-Prés', created_at: A_HEURE(1, '17:40') },
      { type: 'mur', auteur_nom: 'Alex Conseiller', titre: 'Qui a perdu un chat roux ?', commune_id: 'c3', commune_nom: 'Bourg-Éveillé', created_at: A_HEURE(1, '11:20') },
      { type: 'sondage', auteur_nom: 'Dominique Mairie', titre: 'Horaires de la bibliothèque', commune_id: null, commune_nom: null, created_at: A_HEURE(3, '14:03') },
    { type: 'perdu', auteur_nom: 'Lou Martin', titre: 'Clés trouvées devant l’école', badge: 'trouvé', commune_id: 'c2', commune_nom: 'Saint-Valery-les-Prés', created_at: A_HEURE(3, '09:30') },
    { type: 'enigme', auteur_nom: 'Camille Habitant', titre: 'Indice : près du lavoir', commune_id: 'c1', commune_nom: 'Village-Test', created_at: A_HEURE(4, '16:10') },
    { type: 'rituel', auteur_nom: null, titre: '14 réponse(s) à la question du jour · 6 partie(s) de quiz', commune_id: 'c1', commune_nom: 'Village-Test', created_at: A_HEURE(4, '20:45') },
    { type: 'parrainage', auteur_nom: 'Alex Conseiller', titre: 'Parrainage validé (3e jour de connexion du proche)', badge: 'autre commune', commune_id: 'c3', commune_nom: 'Bourg-Éveillé', created_at: A_HEURE(5, '12:00') },
    { type: 'annuaire', auteur_nom: 'Dominique Mairie', titre: 'Comité des fêtes', badge: 'association', commune_id: 'c1', commune_nom: 'Village-Test', created_at: A_HEURE(5, '10:15') },
    { type: 'chasse', auteur_nom: 'Dominique Mairie', titre: 'Balade des moulins', badge: 'brouillon', commune_id: 'c1', commune_nom: 'Village-Test', created_at: A_HEURE(6, '15:00') },
    ],
    resume: { comptes_7j: 0, comptes_30j: 0, publications_7j: 0, publications_30j: 0, communes_actives: 0, total_communes_clientes: 1, auteurs_distincts: 0, publications_par_nouveau_compte: null, comptes_par_jour: 0 },
  };
  if (p === '/suivi/communes/c1/demarrage') return { faites: 3, total: 7, parcours: { libelle: 'Prise en main', prochaine_action: 'Aider la mairie à publier sa première actualité', onglet: 'echanges' }, etapes: [
    { cle: 'compte', groupe: 'mairie', libelle: 'Compte mairie créé', fait: true },
    { cle: 'logo', groupe: 'mairie', libelle: 'Logo et couleurs', fait: true },
    { cle: 'actu', groupe: 'mairie', libelle: 'Première actualité publiée', fait: false, detail: 'aucune pour l’instant' },
    { cle: 'dechets', groupe: 'mairie', libelle: 'Calendrier des déchets', fait: false },
    { cle: 'cgu', groupe: 'administratif', libelle: 'Accord de sous-traitance RGPD', fait: true },
    { cle: 'convention', groupe: 'administratif', libelle: 'Convention signée', fait: false },
    { cle: 'formule', groupe: 'administratif', libelle: 'Formule renseignée', fait: false },
  ] };
  if (p === '/administration/onboarding-drip/communes/c1') return { commune: { created_at: COMMUNE.created_at, forfait: '' }, emails_envoyes: [], evenements: [], jours_depuis_creation: 40 };
  if (p === '/administration/communes/c1') return {
    ...vide(), commune: COMMUNE, utilisateurs: [UTILISATEUR], citoyens: { total: 12, par_role: { citoyen: 11, admin: 1 } },
    stockage: { octets: 1024, nb_fichiers: 1 }, avis: { liste: [], nb: 0, note_moyenne: null }, acceptation_cgu: null,
  };
  if (p.startsWith('/administration/communes/c1/frequentation')) return {
    population: 420, inscrits: 12, actifs_aujourdhui: 4, actifs_semaine: 9, actifs_mois: 11,
    serie: Array.from({ length: 30 }, (_, i) => ({ jour: new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10), count: [2, 3, 1, 4, 6, 3, 2][i % 7] + (i > 20 ? 2 : 0) })),
  };
  if (p.startsWith('/administration/communes/c1/rgpd')) return { ...vide() };
  if (p.startsWith('/prospection/prospects/p1')) return { ...vide(), prospect: PROSPECT, interactions: [] };
  // Prospection : prospects variés (statuts, signaux 🔥/🔑, email rejeté, relance en retard).
  if (p === '/prospection/prospects') return { ...vide(), total: 6, taille: 100, total_inscrits: 1, total_maires_connectes: 1, prospects: [
    PROSPECT,
    { ...PROSPECT, id: 'p2', nom: 'Bourg-Éveillé', statut: 'a_contacter', inscrit: true, nom_maire: 'Dupont', population: 640, prochaine_relance_le: null },
    { ...PROSPECT, id: 'p3', nom: 'Les Hameaux-sur-Somme', statut: 'relance', maire_connecte: true, population: 1250, prochaine_relance_le: '2026-11-20' },
    { ...PROSPECT, id: 'p4', nom: 'Petit-Moulin', statut: 'rdv', population: 210, contact_email: null, nom_maire: null },
    { ...PROSPECT, id: 'p5', nom: 'Grand-Champ', statut: 'perdu', email_invalide: true, contact_email: 'ancienne@grand-champ.example' },
    { ...PROSPECT, id: 'p6', nom: 'Saint-Valery-les-Prés', statut: 'gagne', population: 2840, prochaine_relance_le: null },
  ] };
  if (p === '/prospection/apercu') return { total: 6, par_statut: { a_contacter: 1, contacte: 1, relance: 1, rdv: 1, gagne: 1, perdu: 1 }, a_relancer: 2, contactes_avec_commune: 14, contactes_sans_commune: 3, perdus_a_relancer: 1 };
  if (p === '/prospection/prospects-perdus') return { prospects: [{ id: 'p5', nom: 'Grand-Champ', departement: '80', perdu_le: '2026-10-02', raison_perdu: 'Déjà équipés d’une autre application', prochaine_relance_le: '2027-08-02' }] };
  if (p === '/prospection/stats-variantes') return { variantes: [
    { nom: 'A — sobre', premier_envoi_le: '2026-08-04', dernier_envoi_le: '2026-08-20', envoyes: 412, ouverts: 160, envoyes_matures: 412, taux_ouverture_mature: 39, cliques: 31, rejetes: 22, connectes: 9 },
    { nom: 'B — chaleureuse', premier_envoi_le: '2026-08-21', dernier_envoi_le: '2026-08-31', envoyes: 388, ouverts: 171, envoyes_matures: 388, taux_ouverture_mature: 44, cliques: 40, rejetes: 19, connectes: 14 },
  ] };
  // « Aujourd'hui » : toutes les rubriques remplies, pour exercer chaque gabarit de l'écran.
  if (p === '/prospection/appels-du-jour') return { aujourdhui: AUJ, appels: [
    { ...PROSPECT, id: 'p1', nom: 'Bourg-Éveillé', distance_km: 6, village_eveille: true, prochaine_relance_le: null, ouverture: { ouvert: true, libelle: "Ouverte jusqu'à 12 h" } },
    { ...PROSPECT, id: 'p2', nom: 'Village-Prospect', distance_km: 8, maire_connecte: true, prochaine_relance_heure: '14:00', ouverture: { ouvert: true, libelle: "Ouverte jusqu'à 17 h 30" } },
    { ...PROSPECT, id: 'p3', nom: 'Les Hameaux-sur-Somme', statut: 'relance', distance_km: 14, prochaine_relance_le: '2026-11-20', ouverture: { ouvert: false, libelle: 'Fermée · ouvre lundi à 9 h' } },
    { ...PROSPECT, id: 'p4', nom: 'Petit-Moulin', statut: 'a_contacter', distance_km: 21, contact_telephone: null, prochaine_relance_le: null, ouverture: null },
  ] };
  if (p === '/prospection/villages-eveilles') return { villages: [
    { commune_id: 'c9', nom: 'Bourg-Éveillé', slug: 'bourg-eveille', population: 640, depuis: IL_Y_A(2), habitants: 33, objectif: 64, prospect_id: 'p1', statut: 'contacte', contact_telephone: '03 22 33 44 55', departement: '80' },
    { commune_id: 'c8', nom: 'Val-des-Prés', slug: 'val-des-pres', population: 380, depuis: IL_Y_A(1), habitants: 21, objectif: 40, prospect_id: null, statut: null, contact_telephone: null, departement: '62' },
  ] };
  if (p === '/suivi/anomalies') return { anomalies: [
    { code: 'datatourisme', commune_id: null, gravite: 'haute', message: 'DATAtourisme : la clé est refusée (erreur 401 : expirée ou révoquée ?). Les fêtes et manifestations des offices de tourisme n’apparaissent plus dans « Agenda → Autour de moi » (sans message aux habitants). Vérifier la clé dans l’espace DATAtourisme, puis le secret du Worker.' },
    { commune_id: 'c1', commune_nom: 'Village-Test', commune_slug: 'village-test', gravite: 'haute', message: 'Formule non renseignée' },
    { commune_id: 'c1', commune_nom: 'Village-Test', commune_slug: 'village-test', gravite: 'haute', message: 'Convention en attente depuis 34 jours' },
    { commune_id: null, gravite: 'info', message: '11 communes fondatrices (plus de 10)' },
  ] };
  if (p === '/suivi/communes-suivies') return { staff: [{ id: 's1', libelle: 'Démo' }], nb_espaces_inutilises: 14300, communes: [
    { id: 'c3', nom: 'Bourg-Éveillé', faites: 1, total: 7, parcours: { etape: 'espace_ouvert', libelle: 'Espace ouvert', prochaine_action: 'Appeler la mairie', onglet: 'echanges' }, tache: null },
    { id: 'c2', nom: 'Saint-Valery-les-Prés', faites: 7, total: 7, parcours: { etape: 'abonnee', libelle: 'Fondatrice', prochaine_action: '', onglet: 'dossier' }, tache: null },
    { id: 'c1', nom: 'Village-Test', faites: 3, total: 7, parcours: { etape: 'prise_en_main', libelle: 'Prise en main', prochaine_action: 'Aider la mairie à publier sa première actualité', onglet: 'ensemble' }, tache: { cle: 'commune:c1:actu', assignee_staff_id: null, masquee_jusqu_au: null } },
  ] };
  if (p === '/administration/echeances') return { communes: [{ id: 'c1', nom: 'Village-Test', prochaine_echeance: new Date(Date.now() + 19 * 86400000).toISOString().slice(0, 10) }],
    factures: [{ id: 'f1', numero: 'F-2026-0007', nom_destinataire: 'Commune de Village-Test', montant_ttc: 250, date_echeance: IL_Y_A(-12).slice(0, 10), commune_id: 'c1', total_avoirs_ttc: 0, statut: 'emise' }] };
  if (p === '/prospection/emails-recus') return { a_traiter: 2, emails: [
    { id: 'e1', commune_nom: 'Village-Prospect', expediteur: 'mairie@prospect.example', categorie: 'verification_antispam', sujet: 'Vérification de votre message', texte: 'Votre message est en attente. Cliquez ici pour le débloquer : https://exemple.example/debloquer', created_at: AUJ + 'T08:30:00Z', prospect_id: 'p1' },
    { id: 'e2', commune_nom: 'Petit-Moulin', expediteur: 'secretariat@petit-moulin.example', categorie: 'fermeture', sujet: 'Absence', texte: 'La mairie est fermée jusqu’au 15 décembre.', created_at: AUJ + 'T07:10:00Z', prospect_id: 'p4' },
  ] };
  if (p === '/prospection/prospects-perdus-a-relancer') return { prospects: [{ id: 'p5', nom: 'Grand-Champ', raison_perdu: 'Déjà équipés d’une autre application, à revoir après les municipales', prochaine_relance_le: AUJ }] };
  if (p === '/administration/onboarding-drip/a-traiter') return { communes: [{ id: 'c7', nom: 'Sans-Contact-sur-Mer' }] };
  if (p === '/prospection/prospects-a-relancer') return { aujourdhui: AUJ, prospects: [] };
  // Lot 7 : utilisateurs variés (rôles, bloqué, superadmin), comptes liés, avis notés, activité sur
  // plusieurs jours, annonces en cours et terminées, journal du staff.
  const PERSONNES = [
    UTILISATEUR,
    { ...UTILISATEUR, id: 'u2', prenom: 'Dominique', nom: 'Mairie', email: 'secretariat@village-test.example', role: 'admin', niveau: 4 },
    { ...UTILISATEUR, id: 'u3', prenom: 'Alex', nom: 'Conseiller', email: 'alex@exemple.example', role: 'elu', niveau: 3 },
    { ...UTILISATEUR, id: 'u4', prenom: 'Sacha', nom: 'Bloqué', email: 'sacha@exemple.example', bloque_le: IL_Y_A(4), bloque_motif: 'Messages injurieux', derniere_connexion_streak: null },
    { ...UTILISATEUR, id: 'u5', prenom: 'Équipe', nom: 'Plateforme', email: 'equipe@exemple.example', role: 'superadmin', commune_nom: 'Plateforme-Agora' },
  ];
  if (p === '/administration/utilisateurs') return { utilisateurs: PERSONNES, total: PERSONNES.length, stats: { total: 1873, nouveaux_7j: 46, actifs_30j: 612 } };
  if (p.endsWith('/lies')) return { comptes: [{ user_id: 'u9', commune_nom: 'Saint-Valery-les-Prés', email: 'camille@exemple.example', role: 'admin' }] };
  if (p.startsWith('/administration/communes/c1/utilisateurs')) return { ...vide(), utilisateurs: PERSONNES.slice(0, 4), total: 4 };
  // Géocachettes à valider par Plateforme-Agora (2026-12-15) : une en attente avec récit, une signalée.
  if (p === '/geocachettes') return { objets: [
    { id: 'o1', nom: 'Le petit renard', mission: 'Je veux voir la mer', emoji: '🦊', statut: 'masque', created_at: IL_Y_A(9), nb_depots: 3, signalements: 1, commune: { id: 'c3', nom: 'Bourg-Éveillé', slug: 'bourg-eveille', departement: '80' } },
  ], motifs: { lieu: 'Lieu privé ou interdit sans accord', proche: 'Trop proche d’une autre cachette', contenu: 'Texte ou badge inadapté', position: 'Position trop imprécise' }, cachettes: [
    { id: 'g1', nom: 'Le banc des amoureux', histoire: 'Le banc où mes grands-parents se sont rencontrés, en 1952.', indice: 'Derrière le pied droit', badge_emoji: '🌷', taille: 'petite', difficulte: 1, en_famille: true, accessible: true, courte: false, lat: 50.06, lng: 1.86, precision_metres: 6, photo_url: null, photo_description: null, statut: 'en_attente', created_at: IL_Y_A(1), commune: { id: 'c3', nom: 'Bourg-Éveillé', slug: 'bourg-eveille', departement: '80' }, signalements: { inadaptee: 0, disparue: 0, abimee: 0 } },
    { id: 'g2', nom: 'La boîte du pont', histoire: null, indice: null, badge_emoji: '🌉', taille: 'micro', difficulte: 3, en_famille: false, accessible: false, courte: true, lat: 50.07, lng: 1.87, precision_metres: 14, photo_url: null, photo_description: null, statut: 'masquee', created_at: IL_Y_A(20), commune: { id: 'c3', nom: 'Bourg-Éveillé', slug: 'bourg-eveille', departement: '80' }, signalements: { inadaptee: 1, disparue: 0, abimee: 1 } },
  ] };
  if (p === '/administration/avis') return { total: 3, avis: [
    { id: 'a1', note: 5, commune_nom: 'Village-Test', commentaire: 'Enfin une appli simple pour savoir ce qui se passe au village. Les rappels de poubelles sont top !', created_at: IL_Y_A(1), updated_at: IL_Y_A(1), auteur: { id: 'u1', prenom: 'Camille', nom: 'Habitant', commune_id: 'c1' } },
    { id: 'a2', note: 3, commune_nom: 'Saint-Valery-les-Prés', commentaire: '', created_at: IL_Y_A(6), updated_at: IL_Y_A(6), auteur: { id: 'u7', prenom: 'Lou', nom: 'Martin', compte_supprime_le: null } },
    { id: 'a3', note: 1, commune_nom: 'Bourg-Éveillé', commentaire: 'Je ne reçois pas les notifications.', created_at: IL_Y_A(12), updated_at: IL_Y_A(3), auteur: { id: 'u8', compte_supprime_le: IL_Y_A(2) } },
  ], stats: { total: 22, moyenne: 4.5, repartition: { 5: 15, 4: 4, 3: 1, 2: 1, 1: 1 } } };
  if (p === '/annonces-plateforme') return { annonces: [
    { id: 'n1', type: 'nouveaute', texte: 'Nouveau : la question du jour et le quiz du village sont arrivés sur l’accueil !', action: 'partager', fin_le: IL_Y_A(-10), cible: 'toutes', nb_lues: 214 },
    { id: 'n2', type: 'maintenance', texte: 'Maintenance dimanche de 7 h à 8 h.', action: 'aucune', fin_le: IL_Y_A(15), cible: 'toutes', nb_lues: 380 },
  ] };
  if (p === '/annonces-plateforme/cibles') return { communes: [{ id: 'c1', nom: 'Village-Test', region: 'Hauts-de-France' }, { id: 'c2', nom: 'Saint-Valery-les-Prés', region: 'Hauts-de-France' }], regions: ['Hauts-de-France'] };
  if (p === '/administration/journal-activite') return { entrees: [{ id: 'j1', staff_nom: 'Démo', action: 'Facture soldée', details: 'F-2026-0005', created_at: IL_Y_A(2) }] };
  if (p.startsWith('/utilisateurs') || p.includes('/utilisateurs')) return { ...vide(), utilisateurs: [UTILISATEUR], total: 1 };
  return vide();
}

// ── Écrans à ouvrir ──────────────────────────────────────────────────────────────────────────
// Chaque écran = une petite fonction exécutée dans la page avec `app` (l'état Alpine), et en option la
// vue attendue après l'action (sinon : erreur).
const ECRANS = [
  ['Aujourd’hui', 'app.allerAujourdhui()'],
  ['Aujourd’hui (rien à faire)', "app.allerAujourdhui().then(() => Object.assign(app, { ajAppels: [], ajVillagesEveilles: [], ajAnomalies: [], suivi: { communes: [], staff: [] }, echeances: [], facturesEnAttente: [], ajEmailsRecus: [], ajProspectsPerdusRelance: [], onboardingSansContact: [], geoBo: [] }))"],
  ['Communes clientes', 'app.allerCommunes()'],
  ['Communes clientes (par étape)', "Promise.resolve(app.allerCommunes()).then(() => app.basculerVueCommunes('colonnes'))"],
  ['Communes clientes (recherche)', "Promise.resolve(app.allerCommunes()).then(() => { app.rechercheCommunes = 'valery'; })"],
  ['Prospection (liste)', 'app.allerProspection()'],
  ['Prospection (carte)', 'app.allerProspection().then(() => app.afficherCarte())'],
  ['Prospection (réponses reçues)', 'app.allerProspection().then(() => app.afficherEmailsRecus())'],
  ['Prospection (refus)', "app.allerProspection().then(() => app.ouvrirOutilProspection('refus'))"],
  ['Prospection (entonnoir)', "app.allerProspection().then(() => app.ouvrirOutilProspection('entonnoir'))"],
  ['Prospection (sélection)', "app.allerProspection().then(() => { app.basculer('p2'); app.basculer('p3'); })"],
  ['Utilisateurs (toute la France)', 'app.allerUtilisateursGlobal()'],
  ['Activité', 'app.allerActivite()'],
  ['Activité (menu des types)', "app.allerActivite().then(() => new Promise((ok) => setTimeout(ok, 200))).then(() => document.querySelector('.bo-filtres .bo-menu > button').click())"],
  ['Avis', 'app.allerAvis()'],
  ['Géocachettes', 'app.allerGeocachettes()', 'geocachettes'],
  ['Géocachettes (motif de refus déplié)', "app.allerGeocachettes().then(() => app.geoBoOuvrirRefus(app.geoBo[0]))", 'geocachettes'],
  ['Géocachettes (rien à examiner)', "app.allerGeocachettes().then(() => { app.geoBo = []; app.geoBoObjets = []; })", 'geocachettes'],
  ['Vie de la plateforme', 'app.allerViePlateforme()', 'vie_plateforme'],
  ['Rituels du jour', 'app.allerRituels()', 'rituels'],
  ['Rituels du jour (quiz + ajout)', "app.allerRituels().then(() => { app.changerOngletRituels('quiz'); app.ouvrirAjoutRituel(); })"],
  ['Rituels du jour (modification d’une question déjà posée)', "app.allerRituels().then(() => app.modifierRituel(app.ritListe()[0]))"],
  ['Vie de la plateforme (tout déplié)', "app.allerViePlateforme().then(() => { app.vieDecisionsToutes = true; app.vieNotificationsToutes = true; })"],
  ['Vie de la plateforme (rien encore)', "app.allerViePlateforme().then(() => { app.vie = { parrainages: { total: 0, en_attente: 0, valides: 0, annules: 0, crees_30j: 0, valides_30j: 0, entre_communes: 0, premiers_habitants: 0, sans_points: 0, plafond_30j: 10, plus_actifs: [] }, moderation: { par_type_30j: {}, par_motif_30j: [], suspendues: [], recentes: [] }, fiches: { responsables_actifs: 0, fiches_tenues: 0, par_categorie: {}, demandes_en_attente: 0, publications_30j: 0, masquees_a_revoir: 0, par_commune: [] }, notifications: { appareils: 0, personnes: 0, par_commune: [] }, explorateurs: null }; })"],
  ['Chiffre d’affaires', 'app.allerChiffreAffaires()'],
  ['Toutes les factures', 'app.allerToutesFactures()'],
  ['Facturation libre', 'app.allerFacturationLibre()'],
  ['Annonces', 'app.allerAnnonces()'],
  ['Réglages', 'app.allerReglages()'],
  ['Réglages (tout ouvert)', "Promise.resolve(app.allerReglages()).then(() => { for (const k of ['entreprise', 'signature', 'palier_gratuit', 'bareme_tarifaire', 'modele_email', 'modele_bienvenue', 'diagnostic_email', 'modele_fiche', 'contenu_texte', 'staff']) app.tiroirsOuverts[k] = true; })"],
  ['Fiche prospect', "app.ouvrirFicheUnifiee({ prospectId: 'p1' })"],
  ...['ensemble', 'echanges', 'dossier', 'configuration', 'utilisateurs'].map((o) =>
    [`Fiche commune — ${o}`, `app.ouvrirFicheUnifiee({ communeId: 'c1', onglet: '${o}' })`]),
  ['Utilisateurs d’une commune', "app.ouvrirFicheUnifiee({ communeId: 'c1' }).then(() => app.ouvrirUtilisateurs())"],
  // Le bouton « ← Retour à la commune » doit rouvrir la fiche (il menait à une vue disparue, corrigé le 2026-12-02).
  ['Retour à la commune depuis ses utilisateurs', "app.ouvrirFicheUnifiee({ communeId: 'c1' }).then(() => app.ouvrirUtilisateurs()).then(() => new Promise((ok) => setTimeout(ok, 400))).then(() => document.querySelector('.bo-retour').click())", 'fiche_unifiee'],
  ['Fiche utilisateur', 'app.allerUtilisateursGlobal().then(() => app.ouvrirUtilisateurGlobal(' + JSON.stringify(UTILISATEUR) + '))'],
  ['Fiche utilisateur bloqué', "app.allerUtilisateursGlobal().then(() => app.ouvrirUtilisateurGlobal(app.utilisateursGlobal.find((u) => u.bloque_le)))"],
  ['Annonces (saisie)', "app.allerAnnonces().then(() => Object.assign(app.annonceForm, { type: 'nouveaute', action: 'avis', texte: 'Donnez votre avis sur l’application en 30 secondes !' }))"],
];

async function preparerPage(navigateur, erreurs) {
  const page = await navigateur.newPage();
  await page.setViewport(MOBILE ? { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { width: 1280, height: 900 });
  if (THEME) {
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: THEME }]);
    await page.evaluateOnNewDocument((t) => { try { localStorage.setItem('bo_theme', t); } catch {} }, THEME);
  }
  await page.setBypassServiceWorker(true);
  await page.setRequestInterception(true);
  page.on('dialog', (d) => { erreurs.push('Fenêtre « ' + d.message().slice(0, 120) + ' »'); d.dismiss(); });
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !/Failed to load resource/.test(t)) erreurs.push(t.slice(0, 300));
    else if (/Alpine Expression Error/.test(t)) erreurs.push(t.slice(0, 300));
  });
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (CAPTURES && POLICES.test(u.origin)) return r.continue();
    if (u.origin !== HOTE) return r.respond({ status: 204, body: '' }); // tuiles de carte, polices : rien ne sort
    if (u.pathname.startsWith('/api/backoffice')) {
      const chemin = u.pathname.slice('/api/backoffice'.length) + u.search;
      return r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(reponseApi(chemin)) });
    }
    const fichier = path.join(RACINE, u.pathname.endsWith('/') ? u.pathname + 'index.html' : u.pathname);
    if (!fichier.startsWith(RACINE) || !fs.existsSync(fichier)) return r.respond({ status: 404, body: '' });
    r.respond({ status: 200, contentType: TYPES[path.extname(fichier)] || 'application/octet-stream', body: fs.readFileSync(fichier) });
  });
  return page;
}

// ── Contrôles sans navigateur ────────────────────────────────────────────────────────────────
function controlesStatiques() {
  const problemes = [];
  const dossierJs = path.join(RACINE, 'backoffice/js');
  const fichiers = [path.join(dossierJs, 'app.js'), ...fs.readdirSync(path.join(dossierJs, 'espaces')).map((f) => path.join(dossierJs, 'espaces', f))];
  const definitions = new Map(); // nom → fichiers qui le définissent
  for (const f of fichiers) {
    for (const ligne of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = /^    (?:async )?([A-Za-z_$][\w$]*)\s*[(:]/.exec(ligne);
      if (m) definitions.set(m[1], [...(definitions.get(m[1]) || []), path.basename(f)]);
    }
  }
  for (const [nom, ou] of definitions) if (ou.length > 1) problemes.push(`« ${nom} » défini plusieurs fois : ${ou.join(', ')}`);
  const index = fs.readFileSync(path.join(RACINE, 'backoffice/index.html'), 'utf8');
  for (const [, src] of index.matchAll(/<script src="(\/backoffice\/[^"?]+)/g)) {
    if (!fs.existsSync(path.join(RACINE, src))) problemes.push(`script introuvable : ${src}`);
  }
  // Chaque fichier d'espace doit être chargé par index.html ET fusionné par backoffice().
  const app = fs.readFileSync(path.join(dossierJs, 'app.js'), 'utf8');
  for (const f of fs.readdirSync(path.join(dossierJs, 'espaces'))) {
    if (!index.includes(`/backoffice/js/espaces/${f}`)) problemes.push(`espaces/${f} n'est pas chargé par index.html`);
    const fn = /^function (espace\w+)\(\)/m.exec(fs.readFileSync(path.join(dossierJs, 'espaces', f), 'utf8'));
    if (!fn) problemes.push(`espaces/${f} : pas de fonction espaceXxx()`);
    else if (!app.includes(`...${fn[1]}(),`)) problemes.push(`espaces/${f} : ${fn[1]}() n'est pas fusionné dans backoffice()`);
  }
  // Morceaux d'écran (js/vues.js) : chaque repère → un fichier existant ; chaque fichier → un repère.
  const dossierVues = path.join(RACINE, 'backoffice/vues');
  if (fs.existsSync(dossierVues)) {
    const pages = [path.join(RACINE, 'backoffice/index.html')];
    const tousLesMorceaux = [];
    (function parcourir(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) parcourir(p);
        else if (e.name.endsWith('.html')) tousLesMorceaux.push(path.relative(path.join(RACINE, 'backoffice'), p).split(path.sep).join('/'));
      }
    })(dossierVues);
    const inclus = new Map();
    for (const p of [...pages, ...tousLesMorceaux.map((m) => path.join(RACINE, 'backoffice', m))]) {
      const sansCommentaires = fs.readFileSync(p, 'utf8').replace(/<!--[\s\S]*?-->/g, ''); // les en-têtes citent leur repère
      for (const [, cible] of sansCommentaires.matchAll(/data-inclure="([^"]+)"/g)) {
        inclus.set(cible, (inclus.get(cible) || 0) + 1);
        if (!fs.existsSync(path.join(RACINE, 'backoffice', cible))) problemes.push(`morceau introuvable : ${cible} (repère dans ${path.basename(p)})`);
      }
    }
    for (const m of tousLesMorceaux) {
      const n = inclus.get(m) || 0;
      if (n !== 1) problemes.push(`vues : ${m} inclus ${n} fois (attendu : 1)`);
    }
    if (!/<script src="\/backoffice\/js\/vues\.js/.test(index)) problemes.push("index.html ne charge pas js/vues.js (les écrans ne seraient jamais insérés)");
    if (/<script src="\/backoffice\/vendor\/alpine/.test(index)) problemes.push("index.html charge Alpine directement : il démarrerait AVANT l'insertion des écrans (c'est js/vues.js qui le charge)");
  }
  return problemes;
}

(async () => {
  const statiques = controlesStatiques();
  console.log(statiques.length ? '✗ Contrôles du découpage' : '✓ Contrôles du découpage (doublons, scripts chargés, espaces fusionnés)');
  for (const p of statiques) console.log('    · ' + p);
  const navigateur = await puppeteer.launch({ executablePath: CHROME, headless: true });
  if (CAPTURES) fs.mkdirSync(path.join(__dirname, 'captures'), { recursive: true });
  let total = statiques.length;
  const instantane = {};
  for (const [nom, action, vueAttendue] of ECRANS) {
    const erreurs = [];
    const page = await preparerPage(navigateur, erreurs);
    await page.goto(HOTE + '/backoffice/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.Alpine && document.querySelector('[x-data]')?._x_dataStack, { timeout: 15000 });
    await attendre(1200); // init() : chargements de départ
    const avant = erreurs.length;
    await page.evaluate(`(async () => { const app = Alpine.$data(document.querySelector('[x-data]')); await ${action}; })()`)
      .catch((e) => erreurs.push('Action : ' + e.message.split('\n')[0]));
    await attendre(900);
    const etat = await page.evaluate(() => ({
      vue: Alpine.$data(document.querySelector('[x-data]')).vue,
      reperes: [...document.querySelectorAll('[data-inclure]')].map((e) => e.dataset.inclure),
      echecs: [...document.querySelectorAll('.bo-erreur-vue')].map((e) => e.textContent),
      // Texte visible + texte des blocs repliés (tiroirs fermés, onglets masqués), espaces normalisés.
      texte: (document.querySelector('.bo-main')?.innerText || '') + '\n── replié ──\n'
        + (document.querySelector('.bo-main')?.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    const visible = etat.vue;
    if (vueAttendue && visible !== vueAttendue) erreurs.push(`vue « ${visible} » au lieu de « ${vueAttendue} »`);
    for (const r of etat.reperes) erreurs.push(`repère non remplacé : ${r}`);
    for (const t of etat.echecs) erreurs.push(t);
    instantane[nom] = etat.texte.replace(/\b(Bonjour|Bonsoir)\b/g, 'Salutation'); // l'heure ne doit pas faire varier l'instantané
    if (CAPTURES) {
      await page.evaluate(() => document.fonts && document.fonts.ready);
      const suffixe = (THEME ? '-' + THEME : '') + (MOBILE ? '-mobile' : '');
      await page.screenshot({ path: path.join(__dirname, 'captures', nom.replace(/[^\p{L}\p{N}]+/gu, '-') + suffixe + '.png'), fullPage: true });
    }
    const uniques = [...new Set(erreurs)];
    total += uniques.length;
    console.log(`${uniques.length ? '✗' : '✓'} ${nom} (vue « ${visible} »)${avant ? ` — dont ${avant} au démarrage` : ''}`);
    for (const e of uniques) console.log('    · ' + e.replace(/\s+/g, ' '));
    await page.close();
  }
  await navigateur.close();
  if (INSTANTANE) {
    fs.writeFileSync(INSTANTANE, JSON.stringify(instantane, null, 1));
    console.log(`\nInstantané du texte visible de chaque écran : ${INSTANTANE}`);
  }
  console.log(total ? `\n${total} erreur(s).` : '\nAucune erreur : découpage cohérent et ' + ECRANS.length + ' écrans sans erreur.');
  process.exit(total ? 1 : 0);
})();
