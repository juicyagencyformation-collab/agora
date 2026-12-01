// frontend/backoffice/js/app.js — logique Alpine du tableau de bord backoffice.

// Instance Leaflet gardée hors de l'état réactif Alpine (un proxy réactif casserait Leaflet).
let carteLeaflet = null;
let couchePoints = null;

// Sélection sauvegardée avant l'ouverture d'un sélecteur de couleur natif (qui la fait perdre).
let selectionSauvegardee = null;

const COULEURS_STATUT = {
  a_contacter: '#94a3b8', contacte: '#38bdf8', relance: '#fbbf24',
  rdv: '#a78bfa', gagne: '#34d399', perdu: '#f87171', ne_plus_contacter: '#475569',
};

// Mêmes libellés que frontend/js/moderation.js (LABELS_ONGLET), pour rester cohérent avec ce
// que voit un admin/élu côté application citoyenne.
const LABELS_ONGLET = {
  actualites: 'Actualités', alertes: 'Alertes', thermometre: 'Thermomètre',
  mur: 'Mur des voisins', agenda: 'Agenda', coups_de_main: 'Coup de main',
  chasse_tresor: 'Chasse au trésor', conseil: 'Conseil',
  annuaire: 'Annuaire', bulletin: 'Bulletin municipal', photo_du_jour: 'Photo du jour', enigmes: 'Énigme photo',
  lois: 'Lois', memoire: 'Mémoire du village',
};

function backoffice() {
  return {
    // Vue de départ : « Aujourd'hui », l'écran par lequel commencer la journée (appels du jour en
    // tête) — depuis le 2026-11-19, au lieu de « Communes clientes ». Ses données (et celles des
    // communes) sont chargées par init() de toute façon.
    vue: 'aujourdhui',
    chargement: true,
    // Quota Resend (GET /quota-resend, migration 113) : relu toutes les 2 min tant que la page
    // « Aujourd'hui » est affichée et l'onglet visible — voir chargerQuotaResend().
    quotaResend: null,
    minuteurQuotaResend: null,
    staff: { nom: '' },
    apercu: {},
    // Tiroirs repliables (Communes clientes + Réglages) : état mémorisé pour garder
    // l'agencement préféré d'une visite à l'autre.
    tiroirsOuverts: (() => { try { return JSON.parse(localStorage.getItem('bo_tiroirs') || '{}'); } catch { return {}; } })(),
    communes: [],
    triCommunes: { cle: null, sens: 'asc' },
    pageCommunes: 1,
    paletteOuverte: false,
    paletteRecherche: '',
    paletteResultats: [],
    fiche: null,
    erreurChargement: '',
    frequentation: null,
    rapport: null,
    rapportDebut: '',
    rapportFin: '',
    rapportEnCours: false,
    rapportMsg: '',
    doublons: [],
    rgpd: null,
    qrCommune: '',
    chiffreAffaires: null,
    // — Activité (flux CRM cross-communes) —
    activite: [],
    resumeActivite: {
      comptes_7j: 0, comptes_30j: 0, publications_7j: 0, publications_30j: 0,
      communes_actives: 0, total_communes_clientes: null, auteurs_distincts: 0, publications_par_nouveau_compte: null, comptes_par_jour: 0,
    },
    pageActivite: 1,
    tailleActivite: 50,
    totalActivite: 0,
    filtreActiviteDepuis: 1,
    filtreActiviteTypes: [],
    filtreActiviteCommune: '',
    activiteCommune: [],       // flux borné à la commune ouverte, pour le tiroir de la fiche
    rolesGerables: ['citoyen', 'admin', 'elu', 'maire'],
    communeActiveId: null,
    communeActiveNom: '',
    utilisateurs: [],
    pageUtilisateurs: 1,
    totalUtilisateurs: 0,
    tailleUtilisateurs: 100,
    filtreUtilisateurRecherche: '',
    filtreUtilisateurRole: '',
    formUtilisateurOuvert: false,
    nouvelUtilisateur: { nom: '', prenom: '', email: '', role: 'citoyen', password: '' },
    // Onglet « Utilisateurs » (vue globale, toutes communes) — voir allerUtilisateursGlobal.
    utilisateursGlobal: [],
    pageUtilisateursGlobal: 1,
    totalUtilisateursGlobal: 0,
    statsUtilisateurs: null,
    filtresUtilisateursGlobal: { recherche: '', commune_id: '', role: '', statut: 'comptes', tri: 'inscription', sens: 'desc', techniques: false },
    retourUtilisateur: 'commune', // d'où vient la fiche utilisateur ouverte : 'commune' ou 'global'
    msgAccesUtilisateur: '',
    configCommuneEnCours: false,
    configCommuneMsg: '',
    // Onglet « Avis » (avis déposés depuis l'application) — voir allerAvis.
    avisGlobal: [],
    totalAvisGlobal: 0,
    pageAvisGlobal: 1,
    statsAvis: null,
    filtresAvis: { commune_id: '', note: '', commentaire: false },
    utilisateurEdite: null,
    utilisateurEnCours: false,
    msgUtilisateurs: '',
    resetMdpResultat: '',
    comptesLies: [],
    lienCommuneIds: [],
    lienRole: '', // toujours choisi explicitement, jamais de valeur par défaut (voir lierCompte)
    msgLienCompte: '',
    coordsEnCours: false,
    coordsMsg: '',
    accesEnCours: false,
    accesMsg: '',
    accesGeneres: null,
    connexionMaireEnCours: false,
    lienConnexionEnCours: false,
    lienConnexionGenere: null,
    forfaitNom: '',
    forfaitQuota: '',
    forfaitEnCours: false,
    forfaitMsg: '',
    presetEnCours: false,
    presetMsg: '',
    ongletsCommune: [],
    onboardingDrip: null,
    onboardingDripEnCours: false,
    onboardingDripMsg: '',
    onboardingDripRapport: null,
    presentEnCours: false,
    presentMsg: '',
    modele: { objet: '', corps_html: '', preview_text: '', angle_teste: '', signature_image_url: null, logo_image_url: null },
    modeEditeurEmail: 'visuel', // 'visuel' | 'code'
    modeleEnCours: false,
    modeleMsg: '',
    variantes: [],          // liste courte des variantes de l'email de présentation (A/B testing)
    varianteEditeeId: null, // id de la variante actuellement chargée dans l'éditeur
    varianteEnCours: false,
    varianteMsg: '',
    vueVarianteEmail: 'edition', // 'edition' | 'comparaison' — bascule dans le tiroir Modèle d'email
    apercuInboxMode: 'mobile', // 'mobile' | 'desktop' — bascule de l'aperçu boîte de réception
    testVarianteEnCours: false,
    testVarianteMsg: '',
    // Modèles génériques (bienvenue à la 1ère inscription, relance douce en cas d'inactivité) :
    // même mécanisme A/B que l'email de présentation ci-dessus (table modeles_email, routes
    // /administration/modeles-email/:cle), mais fonctions partagées entre les deux plutôt que
    // dupliquées — voir chargerModelesGeneriques et consorts.
    modelesGeneriques: {
      bienvenue_inscription: {
        variantes: [], editeeId: null,
        modele: { nom: '', objet: '', corps_html: '', preview_text: '', angle_teste: '' },
        enCours: false, msg: '', vue: 'edition', testEnCours: false, testMsg: '', modeEditeur: 'visuel',
      },
      relance_inactivite: {
        variantes: [], editeeId: null,
        modele: { nom: '', objet: '', corps_html: '', preview_text: '', angle_teste: '' },
        enCours: false, msg: '', vue: 'edition', testEnCours: false, testMsg: '', modeEditeur: 'visuel',
      },
      // Séquence d'onboarding/upsell des communes gratuites (voir backoffice/onboarding-drip.ts) —
      // mêmes fonctions génériques, juste 4 cle de plus.
      onboarding_relance_j3: {
        variantes: [], editeeId: null,
        modele: { nom: '', objet: '', corps_html: '', preview_text: '', angle_teste: '' },
        enCours: false, msg: '', vue: 'edition', testEnCours: false, testMsg: '', modeEditeur: 'visuel',
      },
      onboarding_checkin_j7: {
        variantes: [], editeeId: null,
        modele: { nom: '', objet: '', corps_html: '', preview_text: '', angle_teste: '' },
        enCours: false, msg: '', vue: 'edition', testEnCours: false, testMsg: '', modeEditeur: 'visuel',
      },
      onboarding_encouragement_j7: {
        variantes: [], editeeId: null,
        modele: { nom: '', objet: '', corps_html: '', preview_text: '', angle_teste: '' },
        enCours: false, msg: '', vue: 'edition', testEnCours: false, testMsg: '', modeEditeur: 'visuel',
      },
      onboarding_upsell: {
        variantes: [], editeeId: null,
        modele: { nom: '', objet: '', corps_html: '', preview_text: '', angle_teste: '' },
        enCours: false, msg: '', vue: 'edition', testEnCours: false, testMsg: '', modeEditeur: 'visuel',
      },
    },
    signatureEnCours: false,
    signatureMsg: '',
    logoEnCours: false,
    logoMsg: '',
    modeleFiche: { contenu_html: '' },
    modeEditeurFiche: 'visuel', // 'visuel' | 'code'
    modeleFicheEnCours: false,
    modeleFicheMsg: '',
    contenuTexte: {
      popup_verrouille_titre: '', popup_verrouille_corps: '',
      checklist_titre: '', checklist_item_profil: '', checklist_item_agenda: '', checklist_item_article: '', checklist_item_dechets: '', checklist_item_collegue: '',
    },
    contenuTexteEnCours: false,
    contenuTexteMsg: '',
    testEmailDest: '',
    testEmailEnCours: false,
    testEmailMsg: '',
    testEmailOk: false,
    testPresentationEnCours: false,
    testPresentationMsg: '',
    emailsRejetes: [],
    correctionEnCours: false,
    correctionMsg: '',
    // Ne sert plus qu'à recalculer le prix d'une commune déjà engagée sur 3 ans (mois offerts) — la
    // grille par tranches et le réglage des mois offerts ont été retirés des Réglages le 2026-11-04.
    grilleTarifaire: { tranches: [], mois_offerts_3ans: 0 },
    baremeTarifaire: {
      taux_base: 0, seuil_degressif: 0, taux_degressif: 0,
      prix_plancher: 0, supplement_accompagne: 0, prix_patrimoine_premium: 0, seuil_devis: 5000, seuil_gratuite: 100,
    },
    baremeEnCours: false,
    baremeMsg: '',
    // Textes des 3 offres (landing page) — voir GET/PUT /administration/offres-tarifaires-texte
    // et tarification.ts. Un seul champ plat par valeur (features = une ligne par item dans le
    // textarea), pas de structure imbriquée côté backoffice pour rester un simple formulaire.
    offresTexte: {
      offre_autonomie_label: '', offre_autonomie_titre: '', offre_autonomie_features: '',
      offre_accompagne_label: '', offre_accompagne_titre: '', offre_accompagne_features: '',
      offre_premium_label: '', offre_premium_titre: '', offre_premium_features: '',
    },
    offresTexteEnCours: false,
    offresTexteMsg: '',
    tarifApercuHabitants: 800, // population test pour l'aperçu live du tiroir tarification
    ongletsDisponibles: [],
    ongletsGratuitsSelection: [],
    ongletsGratuitsEnCours: false,
    ongletsGratuitsMsg: '',
    parametresEntreprise: {},
    parametresEntrepriseEnCours: false,
    parametresEntrepriseMsg: '',
    staffListe: [],
    staffMsg: '',
    journalActivite: [],
    echeances: [],
    facturesEnAttente: [],
    onboardingSansContact: [],
    abonnementEnCours: false,
    abonnementMsg: '',
    // Coché par défaut : une commune qui passe en Premium le fait pour la 1re fois la plupart du
    // temps (création de la chasse au trésor) — à décocher à la main pour un renouvellement.
    premiumPremiereAnnee: true,
    nouveauDevis: { objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: 12, validite_jours: 30 },
    devisFormule: '', // formule utilisée pour préremplir objet/montant_ht du devis, voir preremplirDevis()
    // Bloc « 💶 Abonnement » (onglet Dossier) : devis → bon de commande → activer et facturer → payée.
    abo: { formule: 'autonomie', fondatrice: false, montant: '', reference: '', enCours: false, msg: '' },
    devisListe: [],
    facturesListe: [],
    devisEnCours: false,
    devisMsg: '',
    // — Facturation libre (hors commune) — voir allerFacturationLibre()
    // — Convention « Commune fondatrice » de la fiche ouverte — voir creerConvention()
    convention: null,
    conventionNumerosPris: [],
    conventionOngletsGratuits: [], // palier gratuit : seuls les autres onglets peuvent être « offerts »
    miseEnServiceDebut: '',
    conventionEnCours: false,
    conventionMsg: '',
    // — Lien d'accord du maire (accord de sous-traitance RGPD sans compte) — voir demanderAccordMaire()
    accordMaireEnCours: false,
    accordMaireMsg: '',
    // — Annonces de la plateforme (bandeau de l'accueil de l'app) — voir allerAnnonces()
    annonces: [],
    annoncesCibles: { communes: [], regions: [] },
    annonceForm: { type: 'astuce', texte: '', action: 'aucune', destinataires: 'tous', cible: 'toutes', communes_ids: [], regions: [], fin: '' },
    annonceEnCours: false,
    annonceMsg: '',
    nouveauDevisLibre: { nom_destinataire: '', adresse_destinataire: '', objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: null, validite_jours: 30 },
    // — Toutes les factures (vue d'ensemble, communes + libres) — voir allerToutesFactures()
    toutesFacturesListe: [],
    // Fenêtre « Avoirs » d'une facture (2026-11-22) : null = fermée.
    avoirFenetre: null,
    filtreFactureStatut: '',
    filtreFactureRecherche: '',
    triFactures: { cle: null, sens: 'desc' },

    // — Prospection —
    statuts: ['a_contacter', 'contacte', 'relance', 'rdv', 'gagne', 'perdu', 'ne_plus_contacter'],
    typesInteraction: ['note', 'appel', 'email', 'courrier', 'rdv'],
    prospects: [],
    apProsp: {},
    statsVariantes: [],
    prospectsPerdus: [], // pipeline de relance des refus — voir GET /prospects-perdus
    rattrapageEnCours: false,
    rattrapageMsg: '',
    selectionProspects: {}, // id -> true
    pageProspects: 1,
    totalProspects: 0,
    tailleProspects: 100,
    lotEnCours: false,
    lotMsg: '',
    lotEchecs: [],
    statutLotChoisi: '',
    statutLotEnCours: false,
    envoiLigneId: null,   // id du prospect dont l'envoi ligne est en cours
    dernierEnvoiId: null, // id du dernier prospect envoyé (pour le ✓)
    filtreStatut: '',
    filtreDep: '',
    filtreRecherche: '',
    filtreTri: 'nom',
    filtreInscrits: false, // "🔥 s'est inscrit" — voir declencherBienvenuePremiereInscription côté serveur
    totalInscrits: 0,
    filtreMaireConnecte: false, // "🔑 le maire s'est connecté" — signal le plus fiable, voir /stats-variantes
    totalMairesConnectes: 0,
    sousVueProspection: 'liste', // 'liste' | 'carte' | 'recues'
    favoris: [], // prospects et communes étoilés, panneau de gauche — voir GET /prospection/favoris
    // Tableau de bord "Aujourd'hui" — n'a besoin que de ces deux-là en propre : échéances,
    // onboarding bloqué et emails rejetés réutilisent tels quels echeances/facturesEnAttente/
    // onboardingSansContact/emailsRejetes, déjà chargés à chaque boot par chargerCommunes()
    // (dernier appel de init()) — pas la peine de les refetcher en double pour cette vue.
    ajProspectsRelance: [],
    // File d'appels (GET /prospection/appels-du-jour) : communes proches d'Eaucourt, 15 affichées
    // par défaut. Le rayon choisi est mémorisé sur cet appareil (simple confort).
    ajAppels: [],
    ajAppelsRayon: (() => { try { return Number(localStorage.getItem('bo_rayon_appels')) || 30; } catch { return 30; } })(),
    ajAppelsTous: false,
    ajAppelsErreur: '',
    ajVillagesEveilles: [], // « 🌅 Mairie à présenter » — GET /prospection/villages-eveilles (migration 130)
    menuMobile: false, // menu de navigation replié sur téléphone
    ajProspectsPerdusRelance: [], // refus dus aujourd'hui — voir GET /prospects-perdus-a-relancer
    ajDateAujourdhui: '',
    ajEmailsRecus: [],
    ajAnomalies: [], // incohérences forfait/formule/convention/DPA — voir backoffice/suivi-communes.ts
    demarrage: null, // liste de démarrage de la commune ouverte (fiche) — même source
    // Onglet de la fiche d'une commune cliente (étape 2 du remaniement) : ensemble, echanges,
    // dossier, utilisateurs, configuration. Une fiche de simple prospect n'a pas d'onglets.
    ongletFiche: 'ensemble',
    // Étape 3 : communes « en mouvement » avec leur parcours et leur tâche (GET /suivi/communes-suivies),
    // partagé par les tâches de « Aujourd'hui » et la vue en colonnes de « Communes clientes ».
    suivi: null,
    vueCommunes: 'liste',
    documents: [],
    typesDocuments: {},
    imageSignature: null, // signature manuscrite du Prestataire (data URI), voir chargerImageSignature
    signatureMsg: '',
    docForm: { type: 'convention', libelle: '', signe_le: '' },
    docEnCours: false,
    docMsg: '',
    COLONNES_PARCOURS: [
      ['espace_ouvert', 'Espace ouvert'], ['prise_en_main', 'Prise en main'], ['active', 'Active'],
      ['abonnee', 'Fondatrice / Payante'], ['a_renouveler', 'À renouveler'], ['suspendue', 'Suspendue'],
    ],
    ONGLETS_FICHE: [
      ['ensemble', 'Vue d’ensemble'], ['echanges', 'Échanges'], ['dossier', 'Dossier'],
      ['utilisateurs', 'Utilisateurs'], ['configuration', 'Configuration'],
    ],
    // Qualification d'un appel (menus déroulants de la fiche prospect) : les clés sont les seules
    // valeurs acceptées par le Worker (QUALIFICATION dans worker/src/backoffice/prospection.ts).
    QUALIFICATION: [
      ['interlocuteur', 'Interlocuteur', [['secretaire', 'Secrétaire'], ['maire', 'Maire'], ['adjoint', 'Adjoint(e)'], ['autre', 'Autre']]],
      ['outil_actuel', 'Outil actuel', [['rien', 'Rien de particulier'], ['papier', 'Bulletin, affiches'], ['facebook', 'Facebook'],
        ['site_web', 'Site internet'], ['panneaupocket', 'PanneauPocket'], ['intramuros', 'IntraMuros'], ['illiwap', 'Illiwap'], ['autre_appli', 'Autre application']]],
      ['irritant', 'Ce qui lui pèse', [['temps', 'Manque de temps'], ['portee', 'Les infos ne touchent pas tout le monde'],
        ['appels', 'Trop d’appels des habitants'], ['dechets', 'Calendrier des déchets'], ['cout', 'Coût de l’outil actuel'],
        ['satisfait', 'Rien, l’outil actuel convient'], ['autre', 'Autre']]],
      ['decideur', 'Qui décide', [['maire', 'Le maire'], ['conseil', 'Le conseil municipal'], ['interlocuteur', 'Mon interlocuteur'], ['inconnu', 'Je ne sais pas']]],
      ['nb_communes', 'Communes gérées', [['1', 'Une seule'], ['2', 'Deux'], ['3_ou_plus', 'Trois ou plus']]],
    ],
    MODELES_EMAIL_APPEL: [
      ['suite_appel', 'Suite à l’appel (démo + rappel)'],
      ['confirmation_demo', 'Confirmation de démo'],
      ['pour_le_maire', 'Pour convaincre le maire (avec le prix)'],
    ],
    relanceLotEnCours: false,
    relanceLotMsg: '',
    emailsRecus: [],
    emailsRecusATraiter: 0,
    syncEmailsRecusEnCours: false,
    syncEmailsRecusMsg: '',
    filtreEmailsRecusTraite: '0',
    filtreEmailsRecusCategorie: '',
    emailRecuEnCours: null,
    importDep: '',
    importPopMax: '',
    importEnCours: false,
    importMsg: '',
    syncMairesEnCours: false,
    syncMairesMsg: '',
    prospect: null,
    interactions: [],
    enrichEnCours: false,
    prospEnCours: false,
    prospMsg: '',
    nouvInteraction: { type: 'note', contenu: '' },
    fermeture: { ouvert: false, dateRetour: '', enCours: false },
    emailLibre: { ouvert: false, objet: '', message: '', inclureFiche: true, enCours: false, msg: '' },
    // Brouillon Outlook (.eml) — voir preparerBrouillonOutlook()
    outlook: { ouvert: false, modele: 'presentation', modeleLibre: '', objet: '', message: '', inclureCarte: true,
      docs: { fiche: false, affiche: false, explorez: false, stickers: false, dossier: false, plaquette: true }, enCours: false, msg: '' },
    DOCUMENTS_OUTLOOK: [['plaquette', '📘 Plaquette'], ['dossier', '📜 Dossier conseil'], ['fiche', '🖨 Fiche + QR'],
      ['affiche', '🪧 Affiche habitants'], ['explorez', '🗺️ Affiche « Explorez le village »'], ['stickers', '🏷 Stickers']],
    // Résultat d'un appel téléphonique — voir POST /prospects/:id/resultat-appel.
    appel: { resultat: '', date: '', heure: '', note: '', enCours: false, msg: '' },
    carteVisiteHtml: null,
    carteVisiteMsg: '',
    conversion: { ouvert: false, enCours: false, succes: false, erreur: '', nom: '', slug: '', maireEmail: '', mairePrenom: '', maireNom: '', mairePassword: '', url: '' },

    async init() {
      try {
        const { staff } = await boFetch('/auth/me');
        this.staff = staff;
        this.testEmailDest = staff.email || '';
        try { await this.chargerVariantes(); } catch {}
        try { await this.chargerModelesGeneriques('bienvenue_inscription'); } catch {}
        try { await this.chargerModelesGeneriques('relance_inactivite'); } catch {}
        try { await this.chargerModelesGeneriques('onboarding_relance_j3'); } catch {}
        try { await this.chargerModelesGeneriques('onboarding_checkin_j7'); } catch {}
        try { await this.chargerModelesGeneriques('onboarding_encouragement_j7'); } catch {}
        try { await this.chargerModelesGeneriques('onboarding_upsell'); } catch {}
        try { this.modeleFiche.contenu_html = (await boFetch('/fiche-contenu')).contenu_html; } catch {}
        try { this.contenuTexte = await boFetch('/contenu-texte'); } catch {}
        try { this.grilleTarifaire = await boFetch('/administration/grille-tarifaire'); } catch {}
        try { this.baremeTarifaire = await boFetch('/administration/bareme-tarifaire'); } catch {}
        try { this.offresTexte = await boFetch('/administration/offres-tarifaires-texte'); } catch {}
        try {
          const r = await boFetch('/administration/onglets-gratuits');
          this.ongletsDisponibles = r.tous;
          this.ongletsGratuitsSelection = r.onglets;
        } catch {}
        try { this.statsVariantes = (await boFetch('/prospection/stats-variantes')).variantes; } catch {}
        try { this.prospectsPerdus = (await boFetch('/prospection/prospects-perdus')).prospects; } catch {}
        await this.rechargerFavoris();
        try { this.parametresEntreprise = (await boFetch('/administration/parametres-entreprise')).parametres; } catch {}
        this.chargerAujourdhui(); // pas de await : le badge se met à jour dès que ça arrive, ne bloque pas le reste de init()
      } catch {
        redirigerVersConnexion();
        return;
      }
      await this.chargerCommunes();
    },

    async chargerCommunes() {
      this.chargement = true;
      this.erreurChargement = '';
      try {
        const [apercu, liste] = await Promise.all([
          boFetch('/administration/apercu'),
          boFetch('/administration/communes'),
        ]);
        this.apercu = apercu;
        this.communes = liste.communes;
        try { this.emailsRejetes = (await boFetch('/administration/emails-rejetes')).emails; } catch {}
        try {
          const r = await boFetch('/administration/echeances');
          this.echeances = r.communes;
          this.facturesEnAttente = r.factures;
        } catch {}
        try { this.onboardingSansContact = (await boFetch('/administration/onboarding-drip/a-traiter')).communes; } catch {}
      } catch (e) {
        // Ne pas rester silencieusement vide : afficher la cause (souvent une migration manquante).
        this.erreurChargement = e.message || 'Erreur de chargement des communes';
      } finally {
        this.chargement = false;
      }
    },

    // Fiche unifiée (2026-10-06) : il n'existait jusqu'ici qu'une fiche prospect (pipeline
    // commercial) ET une fiche commune (gestion client), séparées, alors que commune_id se pose
    // dès le premier email envoyé — bien avant qu'un prospect soit "gagné". Pour la grande
    // majorité des prospects déjà contactés, les deux fiches décrivaient la même réalité et il
    // fallait sauter de l'une à l'autre. Un seul point d'entrée désormais, qui charge l'un et/ou
    // l'autre selon ce qui existe réellement : un prospect sans commune (pas encore activé), une
    // commune sans prospect (Eaucourt, commune de démo... créées hors prospection), ou les deux.
    // Les deux tables/routes backend restent inchangées (zéro impact sur CA/churn/onboarding
    // automatique, qui ne connaissent que commune_id) — seule la présentation est fusionnée.
    async ouvrirFicheUnifiee({ prospectId = null, communeId = null, onglet = 'ensemble' } = {}) {
      this.chargement = true;
      this.menuMobile = false;
      this.vue = 'fiche_unifiee';
      this.ongletFiche = onglet;
      this.prospect = null;
      this.interactions = [];
      this.fiche = null;
      this.prospMsg = '';
      this.conversion = { ouvert: false, enCours: false, succes: false, erreur: '', nom: '', slug: '', maireEmail: '', mairePrenom: '', maireNom: '', mairePassword: '', url: '' };
      this.emailLibre = { ouvert: false, objet: '', message: '', inclureFiche: true, enCours: false, msg: '' };
      this.appel = { resultat: '', date: '', heure: '', note: '', enCours: false, msg: '' };
      this.carteVisiteHtml = null;
      this.carteVisiteMsg = '';
      this.coordsMsg = '';
      this.accesMsg = '';
      this.accesGeneres = null;
      this.lienConnexionGenere = null;
      this.forfaitMsg = '';
      this.presentMsg = '';
      this.frequentation = null;
      this.rapport = null;
      this.convention = null;
      this.conventionMsg = '';
      this.accordMaireMsg = '';
      this.rapportMsg = '';
      const aujourdhuiIso = new Date().toISOString().slice(0, 10);
      this.rapportFin = aujourdhuiIso;
      this.rapportDebut = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      this.doublons = [];
      this.rgpd = null;
      this.qrCommune = '';
      this.activiteCommune = [];
      try {
        if (prospectId) {
          const d = await boFetch('/prospection/prospects/' + prospectId);
          this.prospect = d.prospect;
          this.interactions = d.interactions;
          if (this.prospect.commune_id) communeId = this.prospect.commune_id;
          // Auto-enrichissement du contact en arrière-plan (sans clic ni blocage de l'affichage).
          if (!this.prospect.enrichi_le && this.prospect.code_insee) {
            boFetch('/prospection/prospects/' + prospectId + '/enrichir', { method: 'POST' })
              .then((r) => { if (this.prospect && this.prospect.id === prospectId) this.prospect = { ...this.prospect, ...r.prospect }; })
              .catch(() => {});
          }
        }
        if (communeId) {
          this.fiche = await boFetch('/administration/communes/' + communeId);
          // Fiable dès l'ouverture de la fiche, pas seulement après avoir ouvert le panneau
          // Utilisateurs — rafraichirCompteursCommune() (statut, forfait, abonnement...) en
          // dépend et échouait silencieusement tant que ce panneau n'avait jamais été ouvert.
          this.communeActiveId = communeId;
          this.forfaitNom = this.fiche.commune.forfait || '';
          this.forfaitQuota = this.fiche.commune.quota_go ?? '';
          if (!this.fiche.commune.statut_client) this.fiche.commune.statut_client = 'active';
          if (!this.fiche.commune.formule) this.fiche.commune.formule = '';
          this.premiumPremiereAnnee = true;
          this.devisFormule = this.fiche.commune.formule;
          this.initAbonnement();
          this.qrCommune = this.genererQr(location.origin + '/' + this.fiche.commune.slug + '/');
          this.demarrage = null;
          boFetch('/suivi/communes/' + communeId + '/demarrage')
            .then((d) => { if (this.communeActiveId === communeId) this.demarrage = d; })
            .catch(() => {});
          this.chargerDocuments(communeId);
          try { this.frequentation = await boFetch('/administration/communes/' + communeId + '/frequentation'); } catch {}
          try { this.doublons = (await boFetch('/administration/communes/' + communeId + '/doublons')).doublons; } catch {}
          try { this.activiteCommune = (await boFetch('/administration/activite?commune_id=' + communeId + '&depuis=90')).evenements; } catch {}
          try { this.rgpd = await boFetch('/administration/communes/' + communeId + '/rgpd'); } catch {}
          try {
            const rc = await boFetch('/conventions/commune/' + communeId);
            this.convention = this.conventionPourFormulaire(rc.convention);
            this.conventionNumerosPris = rc.numeros_pris;
            this.conventionOngletsGratuits = rc.onglets_gratuits || [];
          } catch { this.convention = null; }
          // Le prix fondateur de la convention (ex. 188,50 €) prime sur le barème : recalcul une fois chargée.
          this.initAbonnement();
          this.nouveauDevis = { objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: 12, validite_jours: 30 };
          this.devisMsg = '';
          try { await this.chargerDevisFactures(communeId); } catch {}
          try { this.ongletsCommune = (await boFetch('/administration/communes/' + communeId + '/onglets')).onglets; } catch {}
          this.onboardingDripMsg = '';
          try { this.onboardingDrip = await boFetch('/administration/onboarding-drip/communes/' + communeId); } catch { this.onboardingDrip = null; }
          // Entré par la commune (pas par le prospect) : retrouve le prospect lié s'il existe,
          // pour afficher aussi la section Prospection sur la même fiche.
          if (!this.prospect) {
            try {
              const hp = await boFetch('/administration/communes/' + communeId + '/historique-prospection');
              if (hp.prospect) {
                const dp = await boFetch('/prospection/prospects/' + hp.prospect.id);
                this.prospect = dp.prospect;
                this.interactions = dp.interactions;
              }
            } catch {}
          }
          if (this.prospect) {
            try { this.carteVisiteHtml = (await boFetch('/prospection/prospects/' + this.prospect.id + '/carte-visite')).html; } catch {}
          }
        }
      } catch (e) {
        // Sans ce catch, un échec (session expirée, réseau...) laissait la vue sur la fiche avec
        // prospect/fiche à moitié chargés — le template reste affiché malgré son garde x-if le
        // temps que boFetch redirige, et plante sur des champs absents. On revient proprement à
        // la liste la plus probable plutôt que de laisser cet état incohérent.
        this.vue = prospectId ? 'prospection' : 'communes';
        alert(e.message || 'Impossible d\'ouvrir cette fiche');
      } finally {
        this.chargement = false;
      }
    },
    async ouvrirFiche(communeId) {
      await this.ouvrirFicheUnifiee({ communeId });
    },

    // Séquence d'onboarding/upsell (voir backoffice/onboarding-drip.ts) : déclenche MAINTENANT,
    // sans attendre le cron quotidien — pratique pour tester après avoir modifié created_at
    // et/ou ajouté des lignes dans activation_events pour cette commune depuis Supabase.
    async declencherSequenceOnboardingMaintenant() {
      if (!confirm('Ça va lancer la séquence pour TOUTES les communes éligibles à cet instant (pas seulement celle-ci) — de vrais emails peuvent partir. Continuer ?')) return;
      this.onboardingDripEnCours = true;
      this.onboardingDripMsg = '';
      this.onboardingDripRapport = null;
      try {
        const r = await boFetch('/administration/onboarding-drip/executer', { method: 'POST' });
        this.onboardingDripRapport = r.rapport;
        this.onboardingDrip = await boFetch('/administration/onboarding-drip/communes/' + this.fiche.commune.id);
        this.onboardingDripMsg = 'Séquence exécutée — détail ci-dessous, état de cette commune mis à jour ci-dessus.';
      } catch (e) {
        this.onboardingDripMsg = e.message || 'Échec';
      } finally {
        this.onboardingDripEnCours = false;
      }
    },

    // Le <select> est lié en x-model : fiche.commune.statut_client affiche déjà la nouvelle
    // valeur avant même que cet appel ne parte. rafraichirCompteursCommune() resynchronise sur
    // la vérité serveur dans les deux cas — si le PATCH échoue, ça annule le changement optimiste
    // au lieu de le laisser affiché sans être enregistré (voir son commentaire).
    async majStatutClient() {
      try {
        await boFetch('/administration/communes/' + this.fiche.commune.id + '/statut', {
          method: 'PATCH', body: JSON.stringify({ statut_client: this.fiche.commune.statut_client }),
        });
      } catch (e) {
        alert(e.message || 'Mise à jour impossible');
      } finally {
        await this.rafraichirCompteursCommune();
      }
    },

    async envoyerPresentationCommune() {
      if (!confirm('Envoyer l\'email de présentation à cette commune ?')) return;
      this.presentEnCours = true;
      this.presentMsg = '';
      try {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/envoyer-presentation', { method: 'POST' });
        this.presentMsg = 'Présentation envoyée à ' + r.email;
      } catch (e) {
        this.presentMsg = e.message || 'Envoi impossible';
      } finally {
        this.presentEnCours = false;
      }
    },

    async uploaderSignature(e) {
      const fichier = e.target.files && e.target.files[0];
      if (!fichier) return;
      this.signatureEnCours = true;
      this.signatureMsg = '';
      try {
        const r = await boFetch('/administration/signature', {
          method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
        });
        this.modele.signature_image_url = r.url;
        this.signatureMsg = 'Photo enregistrée.';
      } catch (err) {
        this.signatureMsg = err.message || 'Échec de l\'envoi';
      } finally {
        this.signatureEnCours = false;
        e.target.value = '';
      }
    },

    initEditeurFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (ed) ed.innerHTML = this.modeleFiche.contenu_html || '';
    },
    basculerModeFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (this.modeEditeurFiche === 'visuel') {
        if (ed) this.modeleFiche.contenu_html = ed.innerHTML;
        this.modeEditeurFiche = 'code';
      } else {
        this.modeEditeurFiche = 'visuel';
        if (ed) ed.innerHTML = this.modeleFiche.contenu_html || '';
      }
      this.synchroniserApercuFiche();
    },
    // Pousse le brouillon en cours (pas encore enregistré) dans l'iframe d'aperçu, par
    // postMessage — voir frontend/backoffice/js/fiche.js. Permet de voir le vrai rendu A4 sans
    // avoir à enregistrer à chaque essai.
    synchroniserApercuFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (this.modeEditeurFiche === 'visuel' && ed) this.modeleFiche.contenu_html = ed.innerHTML;
      const iframe = document.getElementById('apercu-fiche-iframe');
      if (!iframe || !iframe.contentWindow) return;
      iframe.contentWindow.postMessage({
        type: 'apercu-fiche',
        contenu_html: this.modeleFiche.contenu_html,
        logo_url: this.modele.logo_image_url || null,
      }, window.location.origin);
    },

    async enregistrerModeleFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (this.modeEditeurFiche === 'visuel' && ed) this.modeleFiche.contenu_html = ed.innerHTML;
      this.modeleFicheEnCours = true;
      this.modeleFicheMsg = '';
      try {
        await boFetch('/administration/modele-fiche', {
          method: 'PUT', body: JSON.stringify({ contenu_html: this.modeleFiche.contenu_html }),
        });
        this.modeleFicheMsg = 'Fiche enregistrée.';
      } catch (e) {
        this.modeleFicheMsg = e.message || 'Échec';
      } finally {
        this.modeleFicheEnCours = false;
      }
    },

    // Popup « module verrouillé » + checklist de démarrage (voir contenu-texte.ts) — un seul
    // bouton enregistre les deux, même endroit d'édition que les autres modèles.
    async enregistrerContenuTexte() {
      this.contenuTexteEnCours = true;
      this.contenuTexteMsg = '';
      try {
        await boFetch('/administration/contenu-texte', { method: 'PUT', body: JSON.stringify(this.contenuTexte) });
        this.contenuTexteMsg = 'Textes enregistrés.';
      } catch (e) {
        this.contenuTexteMsg = e.message || 'Échec';
      } finally {
        this.contenuTexteEnCours = false;
      }
    },

    async uploaderLogo(e) {
      const fichier = e.target.files && e.target.files[0];
      if (!fichier) return;
      this.logoEnCours = true;
      this.logoMsg = '';
      try {
        const r = await boFetch('/administration/logo-email', {
          method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
        });
        this.modele.logo_image_url = r.url;
        this.logoMsg = 'Logo enregistré.';
      } catch (err) {
        this.logoMsg = err.message || 'Échec de l\'envoi';
      } finally {
        this.logoEnCours = false;
        e.target.value = '';
      }
    },

    // — Éditeurs visuels (WYSIWYG). Les commandes agissent sur l'éditeur qui a le focus
    //   (grâce à @mousedown.prevent sur les boutons), donc valables pour l'email ET la fiche. —
    initEditeurEmail() {
      const ed = document.getElementById('editeur-email');
      if (ed) ed.innerHTML = this.modele.corps_html || '';
    },

    // — Variantes de l'email de présentation (A/B testing) —
    async rafraichirListeVariantes() {
      const r = await boFetch('/administration/modeles-presentation');
      this.variantes = r.variantes;
    },
    async chargerVariantes() {
      await this.rafraichirListeVariantes();
      const active = this.variantes.find((v) => v.actif) || this.variantes[0];
      if (active) await this.chargerVariante(active.id);
    },
    async chargerVariante(id) {
      const r = await boFetch('/administration/modeles-presentation/' + id);
      this.varianteEditeeId = id;
      this.modele = r.variante;
      this.varianteMsg = '';
      const ed = document.getElementById('editeur-email');
      if (ed && this.modeEditeurEmail === 'visuel') ed.innerHTML = this.modele.corps_html || '';
    },
    async nouvelleVariante() {
      const nom = prompt('Nom de la nouvelle variante (ex. « B - accroche courte ») :');
      if (!nom) return;
      // Reprend le contenu actuellement affiché comme point de départ (mode visuel : on le
      // récupère depuis l'éditeur avant de dupliquer).
      const ed = document.getElementById('editeur-email');
      if (this.modeEditeurEmail === 'visuel' && ed) this.modele.corps_html = ed.innerHTML;
      this.varianteEnCours = true;
      this.varianteMsg = '';
      try {
        const r = await boFetch('/administration/modeles-presentation', {
          method: 'POST',
          body: JSON.stringify({
            nom, objet: this.modele.objet, corps_html: this.modele.corps_html,
            preview_text: this.modele.preview_text || null, angle_teste: this.modele.angle_teste || null,
          }),
        });
        await this.chargerVariantes();
        await this.chargerVariante(r.variante.id);
        this.varianteMsg = 'Variante créée à partir du contenu actuel.';
      } catch (e) {
        this.varianteMsg = e.message || 'Échec';
      } finally {
        this.varianteEnCours = false;
      }
    },
    async activerVariante() {
      this.varianteEnCours = true;
      this.varianteMsg = '';
      try {
        const r = await boFetch('/administration/modeles-presentation/' + this.varianteEditeeId + '/activer', { method: 'POST' });
        await this.chargerVariantes();
        this.varianteMsg = `« ${r.nom} » est maintenant active — c'est elle qui part dans les envois.`;
      } catch (e) {
        this.varianteMsg = e.message || 'Échec';
      } finally {
        this.varianteEnCours = false;
      }
    },
    async supprimerVariante() {
      if (!confirm('Supprimer cette variante ? Cette action est définitive.')) return;
      this.varianteEnCours = true;
      this.varianteMsg = '';
      try {
        await boFetch('/administration/modeles-presentation/' + this.varianteEditeeId, { method: 'DELETE' });
        await this.chargerVariantes();
        this.varianteMsg = 'Variante supprimée.';
      } catch (e) {
        this.varianteMsg = e.message || 'Échec';
      } finally {
        this.varianteEnCours = false;
      }
    },

    // — Modèles génériques (bienvenue inscription, relance inactivité) : mêmes actions que
    //   ci-dessus pour l'email de présentation, mais paramétrées par `cle` et partagées entre
    //   les deux types plutôt que dupliquées. —
    async rafraichirListeVarianteGenerique(cle) {
      const r = await boFetch('/administration/modeles-email/' + cle);
      this.modelesGeneriques[cle].variantes = r.variantes;
    },
    async chargerModelesGeneriques(cle) {
      await this.rafraichirListeVarianteGenerique(cle);
      const etat = this.modelesGeneriques[cle];
      const active = etat.variantes.find((v) => v.actif) || etat.variantes[0];
      if (active) await this.chargerVarianteGenerique(cle, active.id);
    },
    async chargerVarianteGenerique(cle, id) {
      if (!id) return;
      const etat = this.modelesGeneriques[cle];
      const r = await boFetch('/administration/modeles-email/' + cle + '/' + id);
      etat.editeeId = id;
      etat.modele = r.variante;
      etat.msg = '';
      const ed = document.getElementById('editeur-email-' + cle);
      if (ed && etat.modeEditeur === 'visuel') ed.innerHTML = etat.modele.corps_html || '';
    },
    // Éditeur visuel (WYSIWYG) des modèles génériques — mêmes commandes que exec()/couleurTexte()
    // etc. ci-dessous (déjà cle-agnostiques, elles agissent sur l'élément focus du navigateur),
    // seuls le ciblage par id et la synchro avec le bon `modele` sont spécifiques à ce cle.
    initEditeurEmailGenerique(cle) {
      const ed = document.getElementById('editeur-email-' + cle);
      if (ed) ed.innerHTML = this.modelesGeneriques[cle].modele.corps_html || '';
    },
    basculerModeEditeurGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      const ed = document.getElementById('editeur-email-' + cle);
      if (etat.modeEditeur === 'visuel') {
        if (ed) etat.modele.corps_html = ed.innerHTML;
        etat.modeEditeur = 'code';
      } else {
        etat.modeEditeur = 'visuel';
        if (ed) ed.innerHTML = etat.modele.corps_html || '';
      }
    },
    async nouvelleVarianteGenerique(cle) {
      const nom = prompt('Nom de la nouvelle variante (ex. « B - ton plus direct ») :');
      if (!nom) return;
      const etat = this.modelesGeneriques[cle];
      // Reprend le contenu actuellement affiché comme point de départ (mode visuel : on le
      // récupère depuis l'éditeur avant de dupliquer).
      const ed = document.getElementById('editeur-email-' + cle);
      if (etat.modeEditeur === 'visuel' && ed) etat.modele.corps_html = ed.innerHTML;
      etat.enCours = true;
      etat.msg = '';
      try {
        const r = await boFetch('/administration/modeles-email/' + cle, {
          method: 'POST',
          body: JSON.stringify({
            nom, objet: etat.modele.objet, corps_html: etat.modele.corps_html,
            preview_text: etat.modele.preview_text || null, angle_teste: etat.modele.angle_teste || null,
          }),
        });
        await this.rafraichirListeVarianteGenerique(cle);
        await this.chargerVarianteGenerique(cle, r.variante.id);
        etat.msg = 'Variante créée à partir du contenu actuel.';
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },
    async activerVarianteGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      etat.enCours = true;
      etat.msg = '';
      try {
        const r = await boFetch('/administration/modeles-email/' + cle + '/' + etat.editeeId + '/activer', { method: 'POST' });
        await this.rafraichirListeVarianteGenerique(cle);
        etat.msg = `« ${r.nom} » est maintenant active — c'est elle qui part dans les envois.`;
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },
    async supprimerVarianteGenerique(cle) {
      if (!confirm('Supprimer cette variante ? Cette action est définitive.')) return;
      const etat = this.modelesGeneriques[cle];
      etat.enCours = true;
      etat.msg = '';
      try {
        await boFetch('/administration/modeles-email/' + cle + '/' + etat.editeeId, { method: 'DELETE' });
        await this.chargerModelesGeneriques(cle);
        etat.msg = 'Variante supprimée.';
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },
    async enregistrerVarianteGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      // En mode visuel, on récupère le HTML produit par l'éditeur avant d'enregistrer.
      const ed = document.getElementById('editeur-email-' + cle);
      if (etat.modeEditeur === 'visuel' && ed) etat.modele.corps_html = ed.innerHTML;
      etat.enCours = true;
      etat.msg = '';
      try {
        await boFetch('/administration/modeles-email/' + cle + '/' + etat.editeeId, {
          method: 'PUT',
          body: JSON.stringify({
            nom: etat.modele.nom, objet: etat.modele.objet, corps_html: etat.modele.corps_html,
            preview_text: etat.modele.preview_text || null, angle_teste: etat.modele.angle_teste || null,
          }),
        });
        await this.rafraichirListeVarianteGenerique(cle);
        etat.msg = 'Modèle enregistré.';
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },

    ouvrirEditionVarianteGenerique(cle, id) {
      this.modelesGeneriques[cle].vue = 'edition';
      this.chargerVarianteGenerique(cle, id);
    },

    // Envoie un test de la variante ouverte dans l'éditeur (pas forcément l'active) — même
    // logique que envoyerTestVariante, mais pour les modèles génériques (pas de suivi
    // ouverture/clic sur ceux-ci, voir commentaire de la route côté Worker).
    async envoyerTestGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      if (!etat.editeeId) return;
      etat.testEnCours = true;
      etat.testMsg = '';
      try {
        const r = await boFetch('/administration/email-test-generique/' + cle, {
          method: 'POST',
          body: JSON.stringify({ destinataire: this.testEmailDest, variante_id: etat.editeeId }),
        });
        etat.testMsg = `Envoyé à ${r.destinataire} (variante « ${r.variante || '—'} »).`;
      } catch (e) {
        etat.testMsg = e.message || 'Échec de l\'envoi';
      } finally {
        etat.testEnCours = false;
      }
    },

    // Aperçu rendu du corps pour les modèles génériques (bienvenue, relance inactivité,
    // séquence onboarding/upsell) : mêmes variables que rendrePresentation() côté serveur.
    // {{logo}}/{{signature_photo}} n'ont pas de champ d'upload dédié sur ces modèles (contrairement
    // à l'email de présentation) : ils retombent toujours sur le même repli générique, quelle que
    // soit la commune — l'aperçu doit montrer EXACTEMENT ce repli, pas les faire disparaître.
    // {{nom_maire}}/{{civilite_maire}}/{{salutation_maire}} : voir prospection.ts et
    // synchroniserMairesProspection() — non disponibles pour les modèles génériques (uniquement
    // pour la prospection), affichés ici avec un exemple pour que l'aperçu reste lisible.
    rendreApercuGenerique(corpsHtml) {
      return (corpsHtml || '')
        .replace(/\{\{commune\}\}/g, 'Commune Test')
        .replace(/\{\{url\}\}/g, 'https://plateforme-agora.fr/commune-test/')
        .replace(/\{\{lien_fiche\}\}/g, 'https://plateforme-agora.fr/backoffice/fiche?slug=commune-test&nom=Commune+Test')
        .replace(/\{\{logo\}\}/g, '<div style="font-weight:800;color:#2c5f2d;font-size:22px">Plateforme-Agora</div>')
        .replace(/\{\{signature_photo\}\}/g, '')
        .replace(/\{\{nom_maire\}\}/g, 'Line Evalet Taponat')
        .replace(/\{\{civilite_maire\}\}/g, 'Madame')
        .replace(/\{\{salutation_maire\}\}/g, 'Madame Line Evalet Taponat');
    },

    exec(commande, valeur = null) {
      document.execCommand(commande, false, valeur);
    },
    couleurTexte(couleur) {
      document.execCommand('styleWithCSS', false, true);
      document.execCommand('foreColor', false, couleur);
    },
    surligner(couleur) {
      document.execCommand('styleWithCSS', false, true);
      document.execCommand('hiliteColor', false, couleur);
    },
    // Sélecteur de couleur natif : on mémorise la sélection avant l'ouverture du sélecteur…
    sauvegarderSelection() {
      const sel = window.getSelection();
      selectionSauvegardee = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    },
    // …puis on la restaure avant d'appliquer la couleur choisie.
    restaurerSelection() {
      if (!selectionSauvegardee) return;
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(selectionSauvegardee);
    },
    couleurTexteLibre(couleur) {
      this.restaurerSelection();
      this.couleurTexte(couleur);
    },
    surlignerLibre(couleur) {
      this.restaurerSelection();
      this.surligner(couleur);
    },
    insererVariable(texte) {
      document.execCommand('insertText', false, texte);
    },
    insererLien() {
      // Le prompt fait perdre la sélection dans l'éditeur : on la sauvegarde puis on la restaure.
      const sel = window.getSelection();
      const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const url = prompt('Adresse du lien (https://… ou une variable comme {{url}}) :');
      if (!url) return;
      if (range) { sel.removeAllRanges(); sel.addRange(range); }
      // PAS execCommand('createLink', ...) : le navigateur fait passer la valeur par son propre
      // parseur d'URL avant de l'enregistrer. Une variable comme {{url}} y est alors résolue
      // comme un chemin relatif à LA PAGE DU BACKOFFICE elle-même et les accolades sont
      // pourcent-encodées — bug vécu le 2026-08-27 : {{url}} tapé ici a été sauvegardé comme
      // "https://plateforme-agora.fr/backoffice/%7B%7Burl%7D%7D" dans un email déjà envoyé,
      // jamais substitué puisque la sous-chaîne "{{url}}" n'existait plus telle quelle.
      // insertHTML insère la chaîne telle quelle, sans passer par ce parseur.
      const echapper = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const texteSelectionne = range ? range.toString() : '';
      const lien = `<a href="${echapper(url)}">${echapper(texteSelectionne || url)}</a>`;
      document.execCommand('insertHTML', false, lien);
    },
    insererBoutonCta() {
      const bouton = '<a href="{{url}}" style="background:#2c5f2d;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">Découvrir l\'application</a>&nbsp;';
      this.exec('insertHTML', bouton);
    },
    basculerModeEditeur() {
      const ed = document.getElementById('editeur-email');
      if (this.modeEditeurEmail === 'visuel') {
        if (ed) this.modele.corps_html = ed.innerHTML; // récupère le HTML avant de montrer le code
        this.modeEditeurEmail = 'code';
      } else {
        this.modeEditeurEmail = 'visuel';
        if (ed) ed.innerHTML = this.modele.corps_html || ''; // réinjecte dans l'éditeur
      }
    },

    async enregistrerModele() {
      // En mode visuel, on récupère le HTML produit par l'éditeur avant d'enregistrer.
      const ed = document.getElementById('editeur-email');
      if (this.modeEditeurEmail === 'visuel' && ed) this.modele.corps_html = ed.innerHTML;
      this.modeleEnCours = true;
      this.modeleMsg = '';
      try {
        await boFetch('/administration/modeles-presentation/' + this.varianteEditeeId, {
          method: 'PUT',
          body: JSON.stringify({
            nom: this.modele.nom, objet: this.modele.objet, corps_html: this.modele.corps_html,
            preview_text: this.modele.preview_text || null, angle_teste: this.modele.angle_teste || null,
          }),
        });
        await this.rafraichirListeVariantes();
        this.modeleMsg = 'Modèle enregistré.';
      } catch (e) {
        this.modeleMsg = e.message || 'Échec';
      } finally {
        this.modeleEnCours = false;
      }
    },

    classeForfait(forfait) {
      if (forfait === 'Gratuit') return 'gratuit';
      if (forfait === 'Fondateur') return 'fondateur';
      return 'complet';
    },
    titreForfait(forfait) {
      if (forfait === 'Gratuit') return 'Palier gratuit — pas (encore) une cliente payante';
      if (forfait === 'Fondateur') return 'Accès complet offert — pas une cliente payante';
      return 'Forfait payant';
    },

    async appliquerPresetOnglets(preset) {
      const libelle = preset === 'complet' ? 'Version complète (tous les modules)'
        : preset === 'fondateur' ? 'Fondateur (tous les modules, offert)'
        : 'Gratuit (périmètre défini dans Réglages)';
      if (!confirm(`Basculer cette commune sur le préréglage « ${libelle} » ?`)) return;
      this.presetEnCours = true;
      this.presetMsg = '';
      try {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/onglets/preset', {
          method: 'POST', body: JSON.stringify({ preset }),
        });
        this.forfaitNom = r.forfait;
        this.presetMsg = 'Appliqué : ' + r.forfait;
        try { this.ongletsCommune = (await boFetch('/administration/communes/' + this.fiche.commune.id + '/onglets')).onglets; } catch {}
      } catch (e) {
        this.presetMsg = e.message || 'Échec';
      } finally {
        // Le passage en "Gratuit" vide aussi prix_annuel_ttc/prochaine_echeance côté serveur
        // (voir POST .../onglets/preset) — sans ce rechargement, le tiroir Abonnement affichait
        // encore l'ancien prix : un "Enregistrer" sur ce formulaire aurait renvoyé cette valeur
        // périmée et annulé silencieusement le nettoyage fait par le serveur.
        await this.rafraichirCompteursCommune();
        this.presetEnCours = false;
      }
    },
    async toggleOngletCommune(o) {
      const nouveauActif = !o.actif;
      o.actif = nouveauActif;
      try {
        await boFetch('/administration/communes/' + this.fiche.commune.id + '/onglets/' + o.cle, {
          method: 'PATCH', body: JSON.stringify({ actif: nouveauActif }),
        });
      } catch (e) {
        o.actif = !nouveauActif;
        alert(e.message || 'Échec');
      }
    },

    async enregistrerForfait() {
      this.forfaitEnCours = true;
      this.forfaitMsg = '';
      try {
        const quota = this.forfaitQuota === '' || this.forfaitQuota === null ? null : Number(this.forfaitQuota);
        await boFetch('/administration/communes/' + this.fiche.commune.id + '/forfait', {
          method: 'PATCH', body: JSON.stringify({ forfait: this.forfaitNom || null, quota_go: quota }),
        });
        this.forfaitMsg = 'Enregistré.';
      } catch (e) {
        this.forfaitMsg = e.message || 'Échec';
      } finally {
        await this.rafraichirCompteursCommune(); // fiche + tableau "Communes clientes" à jour dans tous les cas
        this.forfaitEnCours = false;
      }
    },

    pourcentageStockage() {
      const q = this.fiche.commune.quota_go;
      if (!q) return 0;
      return Math.round((this.fiche.stockage.octets / (q * 1024 ** 3)) * 100);
    },
    classeJauge() {
      const p = this.pourcentageStockage();
      if (p >= 100) return 'bo-jauge__rempli--plein';
      if (p >= 80) return 'bo-jauge__rempli--alerte';
      return '';
    },

    // Ouvre une session côté app citoyenne pour le maire, sans toucher à son mot de passe —
    // à la différence de renvoyerAcces() ci-dessous. Réutilisable à volonté sur n'importe quelle
    // commune pour la configurer soi-même, sans jamais risquer de couper les vrais accès du maire.
    async seConnecterEnTantQueMaire() {
      this.connexionMaireEnCours = true;
      this.accesMsg = '';
      try {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/se-connecter-en-tant-que', { method: 'POST' });
        window.open('/' + r.slug + '/', '_blank', 'noopener');
      } catch (e) {
        this.accesMsg = e.message || 'Connexion impossible';
      } finally {
        this.connexionMaireEnCours = false;
      }
    },
    async renvoyerAcces() {
      if (!confirm('Régénérer un mot de passe temporaire et renvoyer l\'email au compte principal de la commune ? Écrase son mot de passe actuel (à réserver au cas où l\'accès a vraiment été perdu — pour te connecter toi-même, utilise plutôt « Se connecter en tant que »).')) return;
      this.accesEnCours = true;
      this.accesMsg = '';
      this.accesGeneres = null;
      try {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/renvoyer-acces', { method: 'POST' });
        this.accesMsg = 'Accès renvoyés à ' + r.email;
        // Affiché une seule fois ici (pas stocké ailleurs) : le mot de passe précédent n'est de
        // toute façon plus valable, celui-ci vient de le remplacer.
        this.accesGeneres = { email: r.email, motDePasse: r.mot_de_passe };
      } catch (e) {
        this.accesMsg = e.message || 'Envoi impossible';
      } finally {
        this.accesEnCours = false;
      }
    },
    copierAccesGeneres() {
      if (!this.accesGeneres) return;
      navigator.clipboard?.writeText(`${this.accesGeneres.email} / ${this.accesGeneres.motDePasse}`);
    },

    // Lien de connexion directe (usage unique, 48h) : n'expose ni l'email ni le mot de passe
    // dans l'URL (contrairement à un lien "tout-en-un" naïf) — juste un jeton opaque vérifié
    // côté serveur. Ne touche jamais au mot de passe existant du maire.
    async genererLienConnexion() {
      this.lienConnexionEnCours = true;
      this.accesMsg = '';
      this.lienConnexionGenere = null;
      try {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/lien-connexion', { method: 'POST' });
        this.lienConnexionGenere = { email: r.email, lien: r.lien };
      } catch (e) {
        this.accesMsg = e.message || 'Génération impossible';
      } finally {
        this.lienConnexionEnCours = false;
      }
    },
    copierLienConnexion() {
      if (!this.lienConnexionGenere) return;
      navigator.clipboard?.writeText(this.lienConnexionGenere.lien);
    },

    async recupererCoords() {
      this.coordsEnCours = true;
      this.coordsMsg = '';
      try {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/coordonnees', { method: 'POST' });
        this.fiche.commune.lat = r.lat;
        this.fiche.commune.lng = r.lng;
        this.coordsMsg = 'Coordonnées mises à jour.';
      } catch (e) {
        this.coordsMsg = e.message || 'Introuvables';
      } finally {
        this.coordsEnCours = false;
      }
    },

    async genererRapport() {
      this.rapportEnCours = true;
      this.rapportMsg = '';
      try {
        const params = new URLSearchParams({ debut: this.rapportDebut, fin: this.rapportFin });
        this.rapport = await boFetch('/administration/communes/' + this.fiche.commune.id + '/rapport?' + params);
      } catch (e) {
        this.rapportMsg = e.message || 'Échec de la génération du rapport';
      } finally {
        this.rapportEnCours = false;
      }
    },

    allerCommunes() {
      this.vue = 'communes';
      this.fiche = null;
    },

    // — Tableau de bord "Aujourd'hui" — regroupe prospects à relancer + réponses reçues (propres
    // à cette vue) avec échéances/onboarding bloqué/emails rejetés (déjà chargés par
    // chargerCommunes(), voir le commentaire sur ajProspectsRelance). Rappelée aussi bien depuis
    // init() (pour que le badge du menu soit à jour partout, pas seulement une fois la vue
    // visitée) que depuis allerAujourdhui() (pour un état frais à chaque visite). —
    // Suivi du quota Resend en tête d'« Aujourd'hui ». Une lecture = 1 lecture en base
    // (backoffice/quota-resend.ts) ; relu toutes les 2 min seulement si la page est visible.
    async chargerQuotaResend() {
      try { this.quotaResend = await boFetch('/quota-resend'); } catch { this.quotaResend = null; }
      this.minuteurQuotaResend ??= setInterval(() => {
        if (this.vue === 'aujourdhui' && !document.hidden) this.chargerQuotaResend();
      }, 2 * 60 * 1000);
    },
    // Carte complète du quota en haut d'« Aujourd'hui » seulement si un compteur passe à l'orange
    // ou au rouge, ou si Resend a refusé un envoi ; sinon une ligne discrète en bas de page.
    quotaEnAlerte() {
      const q = this.quotaResend;
      if (!q) return false;
      if (q.refus) return true;
      return [['jour', 'limite_jour'], ['mois', 'limite_mois']]
        .some(([v, l]) => q[v] !== null && q[v] !== undefined && q[l] && this.niveauQuota(q[v], q[l]) !== 'vert');
    },
    // Rubriques d'« Aujourd'hui » sans rien à traiter : résumées en une ligne « ✓ À jour ».
    rubriquesAJour() {
      return [
        [this.echeances.length + this.facturesEnAttente.length, 'facturation'],
        [this.ajEmailsRecus.length, 'réponses reçues'],
        [this.ajProspectsPerdusRelance.length, 'refus à relancer'],
        [this.ajAnomalies.length, 'anomalies'],
        [this.tachesVisibles().length, 'tâches'],
        [this.onboardingSansContact.length, 'onboarding'],
      ].filter(([n]) => n === 0).map(([, lib]) => lib);
    },
    niveauQuota(utilise, limite) {
      const part = (utilise ?? 0) / limite;
      return part >= 0.9 ? 'rouge' : part >= 0.7 ? 'orange' : 'vert';
    },
    async chargerAujourdhui() {
      this.chargerQuotaResend(); // pas de await : indépendant du reste du tableau de bord
      try {
        const [relance, perdus, recus] = await Promise.all([
          boFetch('/prospection/prospects-a-relancer'),
          boFetch('/prospection/prospects-perdus-a-relancer'),
          boFetch('/prospection/emails-recus?traite=0'),
        ]);
        this.ajProspectsRelance = relance.prospects;
        this.ajProspectsPerdusRelance = perdus.prospects;
        this.ajDateAujourdhui = relance.aujourdhui;
        this.ajEmailsRecus = recus.emails;
      } catch {}
      await this.chargerAppelsDuJour();
      // À part : une anomalie qui échoue à se calculer ne doit pas vider le reste de la page.
      try { this.ajAnomalies = (await boFetch('/suivi/anomalies')).anomalies; } catch {}
      await this.chargerSuivi();
    },
    async chargerSuivi() {
      try { this.suivi = await boFetch('/suivi/communes-suivies'); } catch {}
    },
    dateDans(jours) {
      return new Date(Date.now() + jours * 86400000).toISOString().slice(0, 10);
    },
    // Tâches à afficher : une par commune (sa prochaine action), sauf celles masquées (« Fait » ou
    // reportées) jusqu'à une date pas encore atteinte. L'administratif des abonnées passe en premier.
    tachesVisibles() {
      if (!this.suivi) return [];
      const aujourdhui = this.dateDans(0);
      const priorite = { a_renouveler: 0, abonnee: 1, prise_en_main: 2, espace_ouvert: 3, active: 4 };
      return this.suivi.communes
        .filter((c) => c.tache && !(c.tache.masquee_jusqu_au && c.tache.masquee_jusqu_au > aujourdhui))
        .sort((a, b) => (priorite[a.parcours.etape] ?? 9) - (priorite[b.parcours.etape] ?? 9) || a.nom.localeCompare(b.nom));
    },
    async agirTache(c, action, extra = {}) {
      try {
        await boFetch('/suivi/taches', { method: 'PUT', body: JSON.stringify({ cle: c.tache.cle, action, ...extra }) });
        await this.chargerSuivi();
      } catch (e) {
        alert(e.message || 'Action impossible');
      }
    },
    async ouvrirTache(c) {
      await this.ouvrirFiche(c.id);
      if (c.parcours.onglet) this.ongletFiche = c.parcours.onglet;
    },
    communesDeColonne(etape) {
      return (this.suivi?.communes || []).filter((c) => c.parcours.etape === etape);
    },
    async basculerVueCommunes(v) {
      this.vueCommunes = v;
      if (v === 'colonnes') await this.chargerSuivi();
    },
    async allerAujourdhui() {
      this.vue = 'aujourdhui';
      await this.chargerAujourdhui();
    },
    // Une ligne par commune (les anomalies arrivent une par problème, déjà triées par gravité) :
    // gravité affichée = la plus haute de la commune.
    anomaliesParCommune() {
      const groupes = new Map();
      for (const a of this.ajAnomalies) {
        const cle = a.commune_id || 'global';
        if (!groupes.has(cle)) groupes.set(cle, { cle, commune_id: a.commune_id, nom: a.commune_nom || 'Toutes les communes', slug: a.commune_slug, gravite: a.gravite, messages: [] });
        groupes.get(cle).messages.push(a.message);
      }
      return [...groupes.values()];
    },
    // À part : une file d'appels indisponible ne doit pas vider le reste du tableau de bord.
    async chargerAppelsDuJour() {
      try {
        const [r, v] = await Promise.all([
          boFetch('/prospection/appels-du-jour?rayon_km=' + this.ajAppelsRayon),
          boFetch('/prospection/villages-eveilles').catch(() => ({ villages: [] })),
        ]);
        this.ajAppels = r.appels;
        this.ajVillagesEveilles = v.villages || [];
        this.ajAppelsErreur = '';
      } catch (e) {
        this.ajAppelsErreur = e.message || 'File d\'appels indisponible';
      }
    },
    changerRayonAppels() {
      try { localStorage.setItem('bo_rayon_appels', String(this.ajAppelsRayon)); } catch {}
      this.ajAppelsTous = false;
      this.chargerAppelsDuJour();
    },
    appelsAffiches() {
      return this.ajAppelsTous ? this.ajAppels : this.ajAppels.slice(0, 15);
    },
    // Le badge compte ce qui est réellement à faire aujourd'hui : les 15 appels du jour, pas
    // l'arriéré de relances par email (jusqu'à 200 lignes, laissé par les envois d'août), ni les
    // emails rejetés (bounces des mêmes envois, ~200) — prospection par téléphone depuis le
    // 2026-11-19 ; les deux blocs restent affichés dans « Aujourd'hui », juste hors du compteur.
    totalAujourdhui() {
      return Math.min(this.ajAppels.length, 15) + this.ajVillagesEveilles.length + this.ajProspectsPerdusRelance.length + this.ajEmailsRecus.length + this.echeances.length
        + this.facturesEnAttente.length + this.onboardingSansContact.length + this.ajAnomalies.length
        + this.tachesVisibles().length;
    },
    // « Tout traiter » : même bascule intelligente que le bouton Relancer d'une fiche
    // (présentation ou relance J+3 selon l'état), appliquée à toute la liste d'un coup — voir
    // POST /prospects/relancer-lot. Plafonné à 40 par envoi (mêmes limites que l'envoi groupé
    // existant) : au-delà, on invite juste à recliquer plutôt que de tout tenter en une fois.
    async relancerTousLesProspects() {
      const nb = Math.min(this.ajProspectsRelance.length, 40);
      if (!confirm(`Envoyer la relance à ${nb} prospect(s) ? Chacun reçoit automatiquement le bon email (présentation ou relance).`)) return;
      this.relanceLotEnCours = true;
      this.relanceLotMsg = '';
      try {
        const ids = this.ajProspectsRelance.slice(0, 40).map((p) => p.id);
        const r = await boFetch('/prospection/prospects/relancer-lot', { method: 'POST', body: JSON.stringify({ ids }) });
        let msg = `${r.envoyes} envoyé(s)`;
        if (r.sans_email) msg += `, ${r.sans_email} sans email`;
        if (r.erreurs) msg += `, ${r.erreurs} en erreur`;
        if (this.ajProspectsRelance.length > 40) msg += ' — reclique pour la suite';
        this.relanceLotMsg = msg;
        await this.chargerAujourdhui();
      } catch (e) {
        this.relanceLotMsg = e.message || 'Envoi impossible';
      } finally {
        this.relanceLotEnCours = false;
      }
    },

    allerReglages() {
      this.vue = 'reglages';
    },

    // — Chiffre d'affaires : réel (factures encaissées) vs projection (abonnements actifs),
    //   jamais mélangés dans un même total (voir GET /administration/chiffre-affaires). —
    async allerChiffreAffaires() {
      this.vue = 'chiffre_affaires';
      this.erreurChargement = '';
      try {
        this.chiffreAffaires = await boFetch('/administration/chiffre-affaires');
      } catch (e) {
        this.erreurChargement = e.message || "Erreur de chargement du chiffre d'affaires";
      }
    },
    maxCaMois() {
      if (!this.chiffreAffaires) return 0;
      return Math.max(1, ...this.chiffreAffaires.ca_reel.par_mois.map((m) => m.montant));
    },
    libelleMois(cle) {
      const [annee, mois] = cle.split('-').map(Number);
      return new Date(annee, mois - 1, 1).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
    },
    libelleChurnType(t) {
      return t === 'passage_gratuit' ? 'Repassée en gratuit' : t === 'resiliation' ? 'Résiliée' : t;
    },

    // — Activité (flux CRM cross-communes) —
    async allerActivite() {
      this.vue = 'activite';
      this.pageActivite = 1;
      await this.chargerActivite();
    },
    appliquerFiltresActivite() {
      this.pageActivite = 1;
      this.chargerActivite();
    },
    async chargerActivite() {
      this.erreurChargement = '';
      const params = new URLSearchParams();
      if (this.filtreActiviteDepuis) params.set('depuis', this.filtreActiviteDepuis);
      if (this.filtreActiviteTypes.length) params.set('types', this.filtreActiviteTypes.join(','));
      if (this.filtreActiviteCommune) params.set('commune_id', this.filtreActiviteCommune);
      params.set('page', this.pageActivite);
      try {
        const r = await boFetch('/administration/activite' + (params.toString() ? '?' + params : ''));
        this.activite = r.evenements;
        this.totalActivite = r.total ?? r.evenements.length;
        this.tailleActivite = r.taille ?? 50;
        this.resumeActivite = r.resume;
      } catch (e) {
        this.erreurChargement = e.message || "Erreur de chargement de l'activité";
      }
    },
    basculerTypeActivite(type) {
      const i = this.filtreActiviteTypes.indexOf(type);
      if (i === -1) this.filtreActiviteTypes.push(type); else this.filtreActiviteTypes.splice(i, 1);
      this.appliquerFiltresActivite();
    },
    nbPagesActivite() {
      return Math.max(1, Math.ceil(this.totalActivite / this.tailleActivite));
    },
    allerPageActivite(delta) {
      const cible = Math.min(this.nbPagesActivite(), Math.max(1, this.pageActivite + delta));
      if (cible === this.pageActivite) return;
      this.pageActivite = cible;
      this.chargerActivite();
    },
    libelleTypeActivite(type) {
      const labels = {
        compte: 'Nouveau compte', article: 'Actu publiée', alerte: 'Signalement/alerte',
        mur: 'Post mur des voisins', agenda: 'Événement agenda', entraide: 'Coup de main',
        memoire: 'Mémoire du village', photo: 'Photo du jour', sondage: 'Sondage',
      };
      return labels[type] || type;
    },
    iconeTypeActivite(type) {
      const icones = {
        compte: '🆕', article: '📰', alerte: '🚨', mur: '💬', agenda: '📅',
        entraide: '🤝', memoire: '📖', photo: '📷', sondage: '📊',
      };
      return icones[type] || '•';
    },

    // — Prospection —
    async allerProspection() {
      this.vue = 'prospection';
      this.prospect = null;
      this.sousVueProspection = 'liste';
      this.pageProspects = 1;
      await this.chargerProspects();
    },

    // Filtres (statut/dept/recherche/tri) → on repart page 1.
    appliquerFiltres() {
      this.pageProspects = 1;
      this.chargerProspects();
    },
    urlExportProspects() {
      const params = new URLSearchParams();
      if (this.filtreStatut) params.set('statut', this.filtreStatut);
      if (this.filtreDep) params.set('departement', this.filtreDep);
      if (this.filtreRecherche) params.set('recherche', this.filtreRecherche);
      if (this.filtreMaireConnecte) params.set('maire_connecte', '1');
      return '/api/backoffice/prospection/prospects-export.csv' + (params.toString() ? '?' + params : '');
    },
    nbPagesProspects() {
      return Math.max(1, Math.ceil(this.totalProspects / this.tailleProspects));
    },
    allerPageProspects(delta) {
      const cible = Math.min(this.nbPagesProspects(), Math.max(1, this.pageProspects + delta));
      if (cible === this.pageProspects) return;
      this.pageProspects = cible;
      this.chargerProspects();
    },

    async afficherCarte() {
      this.sousVueProspection = 'carte';
      await this.$nextTick();
      this.initCarte();
      await this.chargerMarqueurs();
      if (carteLeaflet) carteLeaflet.invalidateSize();
    },

    async afficherEmailsRecus() {
      this.sousVueProspection = 'recues';
      await this.chargerEmailsRecus();
    },
    async chargerEmailsRecus() {
      const params = new URLSearchParams();
      if (this.filtreEmailsRecusTraite) params.set('traite', this.filtreEmailsRecusTraite);
      if (this.filtreEmailsRecusCategorie) params.set('categorie', this.filtreEmailsRecusCategorie);
      try {
        const r = await boFetch('/prospection/emails-recus?' + params);
        this.emailsRecus = r.emails;
        this.emailsRecusATraiter = r.a_traiter;
      } catch { /* liste vide plutôt que de casser l'écran */ }
    },
    // Comble les trous en repartant de la liste complète de Resend (voir
    // POST /prospection/emails-recus/synchroniser) : tourne déjà chaque nuit automatiquement,
    // ce bouton sert juste à ne pas attendre jusqu'au lendemain.
    async synchroniserEmailsRecus() {
      this.syncEmailsRecusEnCours = true;
      this.syncEmailsRecusMsg = '';
      try {
        const r = await boFetch('/prospection/emails-recus/synchroniser', { method: 'POST' });
        this.syncEmailsRecusMsg = `${r.verifies} vérifié(s) côté Resend, ${r.ajoutes} ajouté(s)`;
        await this.chargerEmailsRecus();
      } catch (e) {
        this.syncEmailsRecusMsg = e.message || 'Synchronisation impossible';
      } finally {
        this.syncEmailsRecusEnCours = false;
      }
    },
    async marquerEmailRecuTraite(email, traite) {
      this.emailRecuEnCours = email.id;
      try {
        await boFetch('/prospection/emails-recus/' + email.id, { method: 'PATCH', body: JSON.stringify({ traite }) });
        await this.chargerEmailsRecus();
      } catch (e) {
        alert(e.message || 'Mise à jour impossible');
      } finally {
        this.emailRecuEnCours = null;
      }
    },
    libelleCategorieEmailRecu(cat) {
      return {
        verification_antispam: '🔒 Vérification anti-spam', fermeture: '🏛 Fermeture',
        changement_email: '📧 Changement d\'adresse', autre: '❓ Autre',
      }[cat] || cat;
    },
    // Extrait le lien de déblocage d'un accusé Mailinblack (voir classifierParMotsCles côté
    // Worker) : le premier lien du texte qui ressemble à une invitation/vérification, sinon le
    // tout premier lien trouvé (repli si le texte ne suit pas exactement le même gabarit).
    lienDeblocageAntispam(texte) {
      const liens = (texte || '').match(/https?:\/\/[^\s\]"'<>]+/g) || [];
      return liens.find((u) => /invitation|verif|confirm|challenge/i.test(u)) || liens[0] || null;
    },
    // Répondre sans quitter le backoffice (voir POST /emails-recus/:id/repondre) : la réponse
    // est threadée côté client mail du destinataire (In-Reply-To/References sur l'email d'origine).
    toggleReponseEmailRecu(e) {
      e.reponseOuverte = !e.reponseOuverte;
      if (e.reponseOuverte && e.reponseTexte === undefined) e.reponseTexte = '';
    },
    async envoyerReponseEmailRecu(e) {
      if (!e.reponseTexte || !e.reponseTexte.trim()) return;
      e.reponseEnCours = true;
      e.reponseMsg = '';
      try {
        await boFetch('/prospection/emails-recus/' + e.id + '/repondre', {
          method: 'POST', body: JSON.stringify({ message: e.reponseTexte.trim() }),
        });
        await this.chargerEmailsRecus();
      } catch (err) {
        e.reponseMsg = err.message || 'Envoi impossible';
        e.reponseEnCours = false;
      }
    },
    // Actions rapides par catégorie (voir bloc HTML correspondant) : réutilisent les routes déjà
    // existantes de la fiche prospect (PATCH /prospects/:id, POST .../interactions), juste
    // paramétrées par e.prospect_id au lieu de this.prospect.id puisqu'on n'est pas sur la fiche.
    async corrigerEmailDepuisRecu(e) {
      const valeur = (e.nouvelEmail || '').trim();
      if (!valeur) return;
      e.actionEnCours = true;
      e.actionMsg = '';
      try {
        await boFetch('/prospection/prospects/' + e.prospect_id, {
          method: 'PATCH', body: JSON.stringify({ contact_email: valeur }),
        });
        await boFetch('/prospection/emails-recus/' + e.id, { method: 'PATCH', body: JSON.stringify({ traite: true }) });
        await this.chargerEmailsRecus();
      } catch (err) {
        e.actionMsg = err.message || 'Échec';
        e.actionEnCours = false;
      }
    },
    async reprogrammerRelanceDepuisRecu(e) {
      e.actionEnCours = true;
      e.actionMsg = '';
      try {
        const dateRetour = e.dateRetour;
        const dateRelance = dateRetour || new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
        const contenu = (dateRetour
          ? `Mairie fermée — retour prévu le ${this.formatDate(dateRetour)}`
          : 'Mairie fermée (date de retour non précisée) — relance reprogrammée dans 14 jours') + ' (depuis Réponses reçues)';
        await boFetch('/prospection/prospects/' + e.prospect_id + '/interactions', {
          method: 'POST', body: JSON.stringify({ type: 'ferme', contenu }),
        });
        await boFetch('/prospection/prospects/' + e.prospect_id, {
          method: 'PATCH', body: JSON.stringify({ prochaine_relance_le: dateRelance }),
        });
        await boFetch('/prospection/emails-recus/' + e.id, { method: 'PATCH', body: JSON.stringify({ traite: true }) });
        await this.chargerEmailsRecus();
      } catch (err) {
        e.actionMsg = err.message || 'Échec';
        e.actionEnCours = false;
      }
    },

    initCarte() {
      const el = document.getElementById('carte-prospection');
      if (!el) return;
      // Recrée la carte si l'ancienne instance pointe vers un DOM disparu (vue re-montée).
      if (carteLeaflet && carteLeaflet._container !== el) { carteLeaflet.remove(); carteLeaflet = null; }
      if (carteLeaflet) return;
      carteLeaflet = L.map(el, { scrollWheelZoom: true }).setView([46.6, 2.4], 6); // centre France
      L.tileLayer(
        'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
        { attribution: '© IGN-F/Geoportail', maxNativeZoom: 19, maxZoom: 20 },
      ).addTo(carteLeaflet);
      couchePoints = L.layerGroup().addTo(carteLeaflet);
    },

    async chargerMarqueurs() {
      if (!carteLeaflet || !couchePoints) return;
      const params = new URLSearchParams();
      if (this.filtreDep) params.set('departement', this.filtreDep);
      const { prospects } = await boFetch('/prospection/carte' + (params.toString() ? '?' + params : ''));
      couchePoints.clearLayers();
      const points = [];
      prospects.forEach((p) => {
        if (p.lat == null || p.lng == null) return;
        const couleur = COULEURS_STATUT[p.statut] || '#94a3b8';
        const marqueur = L.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 1, fillColor: couleur, fillOpacity: 0.9 });
        marqueur.bindTooltip(p.nom);
        marqueur.on('click', () => this.ouvrirProspect(p.id));
        marqueur.addTo(couchePoints);
        points.push([p.lat, p.lng]);
      });
      if (points.length) carteLeaflet.fitBounds(points, { padding: [30, 30], maxZoom: 12 });
    },

    async chargerProspects() {
      this.erreurChargement = '';
      const params = new URLSearchParams();
      if (this.filtreStatut) params.set('statut', this.filtreStatut);
      if (this.filtreDep) params.set('departement', this.filtreDep);
      if (this.filtreRecherche) params.set('recherche', this.filtreRecherche);
      if (this.filtreTri && this.filtreTri !== 'nom') params.set('tri', this.filtreTri);
      if (this.filtreInscrits) params.set('inscrits', '1');
      if (this.filtreMaireConnecte) params.set('maire_connecte', '1');
      params.set('page', this.pageProspects);
      try {
        const [apercu, liste] = await Promise.all([
          boFetch('/prospection/apercu'),
          boFetch('/prospection/prospects' + (params.toString() ? '?' + params : '')),
        ]);
        this.apProsp = apercu;
        this.prospects = liste.prospects;
        this.totalProspects = liste.total ?? liste.prospects.length;
        this.tailleProspects = liste.taille ?? 100;
        this.totalInscrits = liste.total_inscrits ?? 0;
        this.totalMairesConnectes = liste.total_maires_connectes ?? 0;
        this.selectionProspects = {};
        this.lotMsg = '';
      } catch (e) {
        this.erreurChargement = e.message || 'Erreur de chargement des prospects';
      }
    },

    // — Sélection groupée —
    estSelectionne(id) { return !!this.selectionProspects[id]; },
    basculer(id) {
      if (this.selectionProspects[id]) delete this.selectionProspects[id];
      else this.selectionProspects[id] = true;
      this.selectionProspects = { ...this.selectionProspects };
    },
    toutSelectionne() { return this.prospects.length > 0 && this.prospects.every((p) => this.selectionProspects[p.id]); },
    basculerTout() {
      if (this.toutSelectionne()) { this.selectionProspects = {}; return; }
      const s = { ...this.selectionProspects };
      this.prospects.forEach((p) => { s[p.id] = true; });
      this.selectionProspects = s;
    },
    nbSelection() { return Object.keys(this.selectionProspects).length; },

    // Envoi de la sélection traité UN PAR UN en séquence (comme rattraperActivation, dont le
    // pattern est éprouvé) plutôt qu'en un seul gros appel groupé /prospecter-lot : sur une
    // grande série, plusieurs envois lourds partant "en rafale" (ou même un seul appel groupé
    // trop long) saturaient le Worker/Resend (503) et faisaient courir une course sur le
    // rafraîchissement de session (401). Un par un, boFetch gère proprement le rafraîchissement
    // s'il expire en cours de route. Pas de plafond arbitraire à 40.
    // Les échecs (503 compris) sont mémorisés dans lotEchecs plutôt que perdus : le bouton
    // "Relancer les échecs" ne retape QUE ceux-là, jamais ceux déjà envoyés avec succès (voir
    // relancerEchecsLot ci-dessous) — sinon relancer toute la liste enverrait des doublons.
    async envoyerLotParIds(ids) {
      this.lotEnCours = true;
      this.lotMsg = '';
      const prospectsParId = new Map(this.prospects.map((p) => [p.id, p]));
      const echecs = [];
      let envoyes = 0, sansEmail = 0;
      for (let i = 0; i < ids.length; i++) {
        const p = prospectsParId.get(ids[i]);
        this.lotMsg = `${i + 1}/${ids.length}${p ? ' — ' + p.nom : ''}…`;
        try {
          await this.prospecterAvecRetry(ids[i]);
          envoyes += 1;
          if (p) {
            if (p.statut === 'a_contacter') p.statut = 'contacte';
            p.prochaine_relance_le = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
          }
        } catch (e) {
          if (e.status === 422) sansEmail += 1;
          else echecs.push({ id: ids[i], nom: p ? p.nom : ids[i] });
        }
        // Petite pause entre deux envois : laisse respirer le Worker/Resend, évite l'effet de
        // rafale qui causait les 503 quand beaucoup d'envois partaient en même temps.
        if (i < ids.length - 1) await new Promise((r) => setTimeout(r, 400));
      }
      this.lotEchecs = echecs;
      this.lotMsg = `${envoyes} envoyé(s), ${sansEmail} sans email${echecs.length ? `, ${echecs.length} en erreur (voir « Relancer les échecs » ci-dessus)` : ''}.`;
      try { this.apProsp = await boFetch('/prospection/apercu'); } catch {}
      this.lotEnCours = false;
    },
    // Un 503 est presque toujours transitoire (Worker/Resend momentanément saturé) : une seconde
    // tentative après une pause plus longue réussit souvent, sans risquer de double-envoi
    // puisqu'on ne retente QUE si la première tentative a explicitement échoué.
    async prospecterAvecRetry(id) {
      try {
        return await boFetch('/prospection/prospects/' + id + '/prospecter', { method: 'POST' });
      } catch (e) {
        if (e.status !== 503) throw e;
        await new Promise((r) => setTimeout(r, 2000));
        return await boFetch('/prospection/prospects/' + id + '/prospecter', { method: 'POST' });
      }
    },
    async envoyerLot() {
      const ids = Object.keys(this.selectionProspects);
      if (!ids.length) return;
      // Garde-fou : le bouton groupé sert à démarcher des prospects jamais contactés. Si la
      // sélection contient des prospects déjà à un statut ultérieur (contacté, relance, rdv,
      // gagné, perdu), on ne les renvoie pas ici pour ne pas gaspiller un email en double —
      // une relance volontaire d'un prospect déjà contacté passe par « Activer et renvoyer »
      // (rattrapage) ou par le bouton ✉ ligne par ligne, des actions délibérées et ciblées.
      const prospectsParId = new Map(this.prospects.map((p) => [p.id, p]));
      const dejaContactes = ids.filter((id) => prospectsParId.get(id)?.statut !== 'a_contacter');
      const aEnvoyer = ids.filter((id) => !dejaContactes.includes(id));
      this.selectionProspects = {};
      if (!aEnvoyer.length) {
        alert(`Les ${ids.length} prospect(s) sélectionné(s) sont déjà contacté(s) — aucun envoi pour éviter les doublons. Pour relancer volontairement un prospect déjà contacté, utilise le bouton ✉ sur sa ligne, ou « Activer et renvoyer » dans le rattrapage.`);
        return;
      }
      const avertissement = dejaContactes.length ? `\n\n⚠ ${dejaContactes.length} déjà contacté(s) dans la sélection : ignoré(s), pas de renvoi automatique.` : '';
      if (!confirm(`Envoyer la présentation à ${aEnvoyer.length} commune(s) ? Aucun espace ni mot de passe n'est créé : le lien de l'email mène à l'espace de la commune s'il existe, sinon à la démo. Traité un par un : ça peut prendre un moment pour une grande liste.${avertissement}`)) return;
      await this.envoyerLotParIds(aEnvoyer);
    },
    async relancerEchecsLot() {
      const ids = this.lotEchecs.map((e) => e.id);
      if (!ids.length) return;
      await this.envoyerLotParIds(ids);
    },

    async appliquerStatutLot() {
      const ids = Object.keys(this.selectionProspects);
      if (!ids.length || !this.statutLotChoisi) return;
      if (!confirm(`Passer ${ids.length} prospect(s) au statut « ${this.libelleStatut(this.statutLotChoisi)} » ?`)) return;
      this.statutLotEnCours = true;
      this.lotMsg = '';
      try {
        const r = await boFetch('/prospection/prospects/statut-lot', {
          method: 'PATCH', body: JSON.stringify({ ids, statut: this.statutLotChoisi }),
        });
        this.lotMsg = `${r.modifies} prospect(s) mis à jour.`;
        this.statutLotChoisi = '';
        this.selectionProspects = {};
        await this.chargerProspects();
      } catch (e) {
        this.lotMsg = e.message || 'Échec';
      } finally {
        this.statutLotEnCours = false;
      }
    },

    // Rattrapage traité un prospect à la fois (un appel /prospecter par prospect, pas un lot
    // groupé côté Worker) : hérite de la fiabilité déjà éprouvée du bouton d'envoi unitaire,
    // sans risque de limite cumulée sur une grosse liste. La barre de progression vient du fait
    // que ça peut prendre un moment si la liste est longue.
    async rattraperActivation() {
      this.rattrapageEnCours = true;
      this.rattrapageMsg = 'Recherche des prospects à rattraper…';
      let candidats;
      try {
        candidats = (await boFetch('/prospection/prospects/candidats-rattrapage')).candidats;
      } catch (e) {
        this.rattrapageMsg = e.message || 'Échec de la recherche';
        this.rattrapageEnCours = false;
        return;
      }
      if (!candidats.length) {
        this.rattrapageMsg = 'Aucun prospect à rattraper.';
        this.rattrapageEnCours = false;
        return;
      }
      if (!confirm(`Activer une commune gratuite et renvoyer la présentation (avec identifiants) à ${candidats.length} prospect(s) déjà contacté(s) ? Traité un par un, ça peut prendre un moment.`)) {
        this.rattrapageMsg = '';
        this.rattrapageEnCours = false;
        return;
      }
      let ok = 0, echecs = 0;
      for (let i = 0; i < candidats.length; i++) {
        const p = candidats[i];
        this.rattrapageMsg = `${i + 1}/${candidats.length} — ${p.nom}…`;
        try {
          await boFetch('/prospection/prospects/' + p.id + '/prospecter', { method: 'POST' });
          ok += 1;
        } catch (e) {
          echecs += 1;
        }
      }
      this.rattrapageMsg = `Terminé : ${ok} activé(s) et renvoyé(s), ${echecs} en échec (email manquant/invalide ou erreur).`;
      await this.chargerProspects();
      try { this.apProsp = await boFetch('/prospection/apercu'); } catch {}
      this.rattrapageEnCours = false;
    },

    async importer() {
      if (!this.importDep.trim()) { this.importMsg = 'Indique un département.'; return; }
      this.importEnCours = true;
      this.importMsg = '';
      try {
        const corps = { departement: this.importDep.trim() };
        if (this.importPopMax) corps.population_max = Number(this.importPopMax);
        const r = await boFetch('/prospection/importer', { method: 'POST', body: JSON.stringify(corps) });
        this.importMsg = `${r.importes} commune(s) importée(s), ${r.deja_presents} déjà présente(s).`;
        await this.chargerProspects();
      } catch (e) {
        this.importMsg = e.message || 'Import impossible';
      } finally {
        this.importEnCours = false;
      }
    },

    // Remplit nom_maire/maire_civilite sur les prospects déjà importés, depuis le Répertoire
    // National des Élus (un seul gros fichier national, voir prospection.ts) — à relancer de
    // temps en temps (élections, changement de maire), pas à chaque import.
    async synchroniserMaires() {
      this.syncMairesEnCours = true;
      this.syncMairesMsg = 'Téléchargement et indexation du Répertoire National des Élus…';
      try {
        const r = await boFetch('/prospection/synchroniser-maires', { method: 'POST' });
        this.syncMairesMsg = `${r.mis_a_jour} maire(s) identifié(s) sur ${r.total_prospects} prospect(s).`;
        await this.chargerProspects();
      } catch (e) {
        this.syncMairesMsg = e.message || 'Synchronisation impossible';
      } finally {
        this.syncMairesEnCours = false;
      }
    },

    // Envoi direct depuis une ligne de la liste (sans ouvrir la fiche). Crée la commune en
    // gratuit si elle n'existe pas encore (voir activerCommuneGratuite côté Worker) : confirmation
    // nécessaire, ce n'est plus un simple envoi d'email.
    async envoyerPresentationLigne(p) {
      if (this.envoiLigneId !== null || this.lotEnCours || this.rattrapageEnCours) return; // évite un envoi concurrent
      this.envoiLigneId = p.id;
      try {
        await boFetch('/prospection/prospects/' + p.id + '/prospecter', { method: 'POST' });
        // Reflète côté liste : statut → contacté (si à contacter) + relance à +7 jours.
        if (p.statut === 'a_contacter') p.statut = 'contacte';
        p.prochaine_relance_le = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
        this.dernierEnvoiId = p.id;
      } catch (e) {
        alert(e.message || 'Envoi impossible');
      } finally {
        this.envoiLigneId = null;
      }
    },

    async ouvrirProspect(id) {
      await this.ouvrirFicheUnifiee({ prospectId: id });
    },
    // Depuis la file d'appels : directement sur l'onglet « Échanges », là où se trouve le bloc
    // « Appel » quand la commune a déjà son espace (sinon il est caché sous la vue d'ensemble).
    async ouvrirProspectPourAppel(id) {
      await this.ouvrirFicheUnifiee({ prospectId: id, onglet: 'echanges' });
    },

    async prospecter() {
      if (!confirm('Envoyer la présentation à la mairie ? Aucun espace ni mot de passe n\'est créé : le lien de l\'email mène à l\'espace de la commune s\'il existe, sinon à la démo.')) return;
      this.prospEnCours = true;
      this.prospMsg = '';
      try {
        const r = await boFetch('/prospection/prospects/' + this.prospect.id + '/prospecter', { method: 'POST' });
        this.prospMsg = 'Présentation envoyée à ' + r.email;
        // Recharge la fiche pour refléter le nouveau statut, la relance et l'historique.
        const d = await boFetch('/prospection/prospects/' + this.prospect.id);
        this.prospect = d.prospect;
        this.interactions = d.interactions;
      } catch (e) {
        this.prospMsg = e.message || 'Envoi impossible';
      } finally {
        this.prospEnCours = false;
      }
    },

    // Bouton « 🔁 Relancer » : bascule côté serveur entre l'email de présentation (compte pas
    // encore créé) et l'email de relance J+3 de la séquence d'onboarding (compte déjà activé) —
    // voir POST /prospects/:id/relancer dans prospection.ts. Un compte déjà activé ne doit plus
    // recevoir un nouveau mot de passe à chaque relance, d'où les deux confirmations distinctes.
    async relancer() {
      const activee = !!this.prospect.commune_id;
      const message = activee
        ? 'Envoyer l\'email de relance à la mairie (compte déjà activé) ? Remet la prochaine relance à +7 jours.'
        : 'Envoyer la présentation à la mairie ? Aucun espace ni mot de passe n\'est créé : le lien de l\'email mène à l\'espace de la commune s\'il existe, sinon à la démo.';
      if (!confirm(message)) return;
      this.prospEnCours = true;
      this.prospMsg = '';
      try {
        const r = await boFetch('/prospection/prospects/' + this.prospect.id + '/relancer', { method: 'POST' });
        this.prospMsg = (r.type === 'relance_j3' ? 'Relance envoyée à ' : 'Présentation envoyée à ') + r.email;
        const d = await boFetch('/prospection/prospects/' + this.prospect.id);
        this.prospect = d.prospect;
        this.interactions = d.interactions;
      } catch (e) {
        this.prospMsg = e.message || 'Envoi impossible';
      } finally {
        this.prospEnCours = false;
      }
    },

    // Email libre : pas de modèle A/B, un mot personnalisé — la carte de visite (bouton app +
    // fiche à imprimer) est composée côté serveur, qui connaît le slug le plus à jour.
    // La plaquette se fabrique toujours ; les autres documents demandent l'espace de la commune
    // (plus jamais créé automatiquement depuis le 2026-11-25).
    documentOutlookDisponible(cle) {
      return cle === 'plaquette' || !!this.prospect?.commune_slug;
    },
    // Télécharge le brouillon .eml (worker : POST /prospection/prospects/:id/brouillon-outlook). Réponse
    // en fichier, pas en JSON : appel direct (avec un rafraîchissement de session si besoin).
    async preparerBrouillonOutlook() {
      const o = this.outlook;
      const documents = Object.keys(o.docs).filter((k) => o.docs[k] && this.documentOutlookDisponible(k));
      const corps = { modele: o.modele, documents, ...(o.modele === 'libre'
        ? { objet: o.objet.trim(), message: o.message.trim(), inclure_carte: o.inclureCarte && !!this.prospect.commune_slug } : {}) };
      o.enCours = true;
      o.msg = '';
      try {
        const appel = () => fetch(BO_API + '/prospection/prospects/' + this.prospect.id + '/brouillon-outlook', {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
        });
        let res = await appel();
        if (res.status === 401 && await lancerRafraichissement() === 'ok') res = await appel();
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).erreur || 'Préparation impossible');
        const disposition = res.headers.get('Content-Disposition') || '';
        const nom = decodeURIComponent((disposition.match(/filename\*=UTF-8''([^;]+)/) || [])[1] || 'Email.eml');
        const lien = document.createElement('a');
        lien.href = URL.createObjectURL(await res.blob());
        lien.download = nom;
        document.body.appendChild(lien); lien.click(); lien.remove();
        setTimeout(() => URL.revokeObjectURL(lien.href), 10000);
        o.msg = '✅ Brouillon téléchargé : ouvrez « ' + nom + ' », Outlook l\'affiche prêt à envoyer.';
        const d = await boFetch('/prospection/prospects/' + this.prospect.id);
        this.prospect = d.prospect;
        this.interactions = d.interactions;
      } catch (e) {
        o.msg = e.message || 'Préparation impossible';
      } finally {
        o.enCours = false;
      }
    },

    async envoyerEmailLibre() {
      if (!this.emailLibre.objet.trim() || !this.emailLibre.message.trim()) return;
      this.emailLibre.enCours = true;
      this.emailLibre.msg = '';
      try {
        await boFetch('/prospection/prospects/' + this.prospect.id + '/envoyer-email-libre', {
          method: 'POST', body: JSON.stringify({
            objet: this.emailLibre.objet.trim(), message: this.emailLibre.message.trim(),
            inclure_carte: this.emailLibre.inclureFiche && !!this.prospect.commune_slug,
          }),
        });
        this.emailLibre = { ouvert: false, objet: '', message: '', inclureFiche: true, enCours: false, msg: '' };
        const d = await boFetch('/prospection/prospects/' + this.prospect.id);
        this.prospect = d.prospect;
        this.interactions = d.interactions;
        this.prospMsg = 'Email libre envoyé.';
      } catch (e) {
        this.emailLibre.msg = e.message || 'Envoi impossible';
        this.emailLibre.enCours = false;
      }
    },

    // Copie la carte de visite en HTML riche (pas juste du texte) : collée dans Gmail/Outlook,
    // elle garde ses couleurs et sa mise en forme, comme si on avait copié un morceau de page web.
    async copierCarteVisite() {
      this.carteVisiteMsg = '';
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([this.carteVisiteHtml], { type: 'text/html' }),
            'text/plain': new Blob([this.carteVisiteHtml], { type: 'text/plain' }),
          }),
        ]);
        this.carteVisiteMsg = 'Copiée — colle-la dans ton email.';
      } catch {
        this.carteVisiteMsg = 'Copie impossible depuis ce navigateur — sélectionne l\'aperçu ci-dessus à la main (Ctrl/Cmd+C).';
      }
    },

    slugify(s) {
      return (s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    },

    ouvrirConversion() {
      this.conversion = {
        ouvert: true, enCours: false, succes: false, erreur: '',
        nom: this.prospect.nom, slug: this.slugify(this.prospect.nom),
        maireEmail: this.prospect.contact_email || '', mairePrenom: '', maireNom: '', mairePassword: '', url: '',
        envoyerEmail: true,
      };
    },

    async convertir() {
      this.conversion.enCours = true;
      this.conversion.erreur = '';
      try {
        const r = await boFetch('/onboarding/creer', {
          method: 'POST',
          body: JSON.stringify({
            prospect_id: this.prospect.id,
            nom: this.conversion.nom,
            slug: this.conversion.slug,
            population: this.prospect.population || null,
            maire: {
              email: this.conversion.maireEmail,
              prenom: this.conversion.mairePrenom,
              nom: this.conversion.maireNom,
              password: this.conversion.mairePassword,
            },
            envoyer_email: this.conversion.envoyerEmail,
          }),
        });
        // On ne touche pas à prospect.commune_id ici : le laisser nul maintient l'affichage du
        // bloc de succès (célébration + liens). Au prochain chargement de la fiche, la commune
        // liée est relue et l'état « déjà cliente » s'affiche normalement.
        this.conversion.succes = true;
        this.conversion.ouvert = false;
        this.conversion.url = r.url;
        this.conversion.slug = r.commune.slug;
        this.prospect.statut = 'gagne';
      } catch (e) {
        this.conversion.erreur = e.message || 'Création impossible';
      } finally {
        this.conversion.enCours = false;
      }
    },

    lienFiche(slug, nom) {
      return '/backoffice/fiche?slug=' + encodeURIComponent(slug) + '&nom=' + encodeURIComponent(nom);
    },

    async enrichir() {
      this.enrichEnCours = true;
      try {
        const r = await boFetch('/prospection/prospects/' + this.prospect.id + '/enrichir', { method: 'POST' });
        this.prospect = { ...this.prospect, ...r.prospect };
      } catch (e) {
        alert(e.message || 'Enrichissement impossible');
      } finally {
        this.enrichEnCours = false;
      }
    },

    async majProspect(patch) {
      try {
        await boFetch('/prospection/prospects/' + this.prospect.id, { method: 'PATCH', body: JSON.stringify(patch) });
        // Un changement de statut ou d'email ajoute une entrée automatique à l'historique : on
        // recharge. Fusion complète (pas juste email_invalide) : un passage à "perdu" calcule
        // perdu_le/prochaine_relance_le côté serveur (voir PATCH /prospects/:id), le client ne
        // les connaît pas avant ce rechargement.
        if (patch.statut !== undefined || patch.contact_email !== undefined) {
          const d = await boFetch('/prospection/prospects/' + this.prospect.id);
          this.prospect = { ...this.prospect, ...d.prospect };
          this.interactions = d.interactions;
        }
        // Entrée ou sortie du statut "perdu" : tableau "Pipeline de refus" à jour sans recharger
        // toute la page (léger, une seule fois par changement de statut, jamais en boucle).
        if (patch.statut !== undefined) {
          try { this.prospectsPerdus = (await boFetch('/prospection/prospects-perdus')).prospects; } catch {}
        }
      } catch (e) {
        alert(e.message || 'Mise à jour impossible');
        // Tous les champs modifiables ici (statut, étoiles, notes, relance...) sont liés en
        // x-model : la valeur affichée a déjà changé avant même cet appel. Sans ce rattrapage, un
        // échec de PATCH laissait la fiche sur la nouvelle valeur sans qu'elle soit réellement
        // enregistrée — l'ancienne valeur ne réapparaissait qu'au prochain rechargement de la
        // fiche, donnant l'impression que "ça ne persiste pas" (constaté le 2026-09-23 sur le
        // statut "Ne plus contacter"). On resynchronise donc sur la vérité serveur ici aussi.
        try {
          const d = await boFetch('/prospection/prospects/' + this.prospect.id);
          this.prospect = { ...this.prospect, ...d.prospect };
          this.interactions = d.interactions;
        } catch {}
      }
    },
    // Normalise le champ avant envoi : un champ vidé doit être enregistré comme "pas d'email"
    // (null), pas comme une chaîne vide qui échouerait à la validation email côté serveur.
    async corrigerEmailProspect() {
      const valeur = (this.prospect.contact_email || '').trim();
      await this.majProspect({ contact_email: valeur || null });
    },
    // Étoiles/favoris (panneau de gauche, voir GET /prospection/favoris) — recliquer l'étoile déjà
    // sélectionnée retire le favori (retombe à 0), pattern standard d'un contrôle à étoiles.
    async definirEtoiles(n) {
      const valeur = this.prospect.etoiles === n ? 0 : n;
      this.prospect.etoiles = valeur;
      await this.majProspect({ etoiles: valeur });
      await this.rechargerFavoris();
    },
    // Même contrôle pour une commune SANS fiche prospect (migration 099, ex. la vraie « eaucourt »,
    // créée avant la prospection) : étoiles enregistrées sur la commune elle-même.
    // Espace officiel / citoyen (migration 100) : à faire quand une mairie adopte son espace (ou
    // demande à le rendre aux habitants). Le serveur le fait aussi seul à la 1re connexion d'un
    // compte mairie.
    async basculerEspaceOfficiel() {
      const commune = this.fiche.commune;
      const officiel = !commune.espace_officiel;
      if (!confirm(officiel
        ? `Marquer l'espace de ${commune.nom} comme OFFICIEL ? La mairie en devient responsable du traitement et le bandeau « non géré par la mairie » disparaît.`
        : `Repasser l'espace de ${commune.nom} en ESPACE CITOYEN ? Léandre Sallé en redevient responsable et le bandeau réapparaît.`)) return;
      try {
        await boFetch('/administration/communes/' + commune.id + '/espace-officiel', { method: 'PATCH', body: JSON.stringify({ espace_officiel: officiel }) });
        commune.espace_officiel = officiel;
      } catch (e) { alert('Statut non modifié : ' + e.message); }
    },
    async definirEtoilesCommune(n) {
      const commune = this.fiche.commune;
      const valeur = commune.etoiles === n ? 0 : n;
      try {
        await boFetch('/administration/communes/' + commune.id + '/etoiles', { method: 'PATCH', body: JSON.stringify({ etoiles: valeur }) });
        commune.etoiles = valeur;
      } catch (e) { alert('Favori non enregistré : ' + e.message); }
      await this.rechargerFavoris();
    },
    async rechargerFavoris() {
      try { this.favoris = (await boFetch('/prospection/favoris')).favoris; } catch {}
    },
    ouvrirFavori(f) {
      return f.type === 'commune' ? this.ouvrirFiche(f.id) : this.ouvrirProspect(f.id);
    },
    // Deux favoris du même nom (eaucourt et eaucourt-sur-somme, la commune de test) : on affiche
    // l'adresse pour les distinguer.
    favoriHomonyme(f) {
      return this.favoris.filter((x) => x.nom === f.nom).length > 1;
    },

    // Lien d'appel direct (tel:) : chiffres et « + » seulement, comme l'attendent les téléphones.
    lienTel(numero) {
      return 'tel:' + String(numero || '').replace(/[^\d+]/g, '');
    },

    // Un seul geste après un appel : le serveur journalise l'appel et programme la suite (voir
    // suiteAppel dans prospection.ts). « Demande un mail » ouvre ensuite l'email libre pré-rempli.
    async enregistrerAppel() {
      const a = this.appel;
      if (!a.resultat) return;
      if (['rappeler', 'demo'].includes(a.resultat) && !a.date) { a.msg = 'Indique la date.'; return; }
      a.enCours = true;
      a.msg = '';
      try {
        const corps = { resultat: a.resultat };
        if (a.date && ['rappeler', 'demo'].includes(a.resultat)) corps.date = a.date;
        if (a.heure && ['rappeler', 'demo'].includes(a.resultat)) corps.heure = a.heure;
        if (a.note.trim()) corps.note = a.note.trim();
        const r = await boFetch('/prospection/prospects/' + this.prospect.id + '/resultat-appel', {
          method: 'POST', body: JSON.stringify(corps),
        });
        const d = await boFetch('/prospection/prospects/' + this.prospect.id);
        this.prospect = { ...this.prospect, ...d.prospect };
        this.interactions = d.interactions;
        const modele = { envoyer_mail: 'suite_appel', demo: 'confirmation_demo' }[a.resultat];
        this.appel = { resultat: '', date: '', heure: '', note: '', enCours: false,
          msg: 'Appel noté — suite prévue le ' + this.formatDate(r.prochaine_relance_le) + (r.prochaine_relance_heure ? ' à ' + r.prochaine_relance_heure : '') + '.' };
        if (modele) this.ouvrirModeleEmail(modele);
        this.chargerAppelsDuJour();
      } catch (e) {
        a.msg = e.message || 'Enregistrement impossible';
        a.enCours = false;
      }
    },
    // Mémo d'appel : sans outil noté, tous les rebonds ; sinon seulement celui qui correspond.
    rebondVisible(...outils) {
      const o = this.prospect?.qualification?.outil_actuel;
      return !o || outils.includes(o);
    },
    // Qualification : enregistrée à chaque choix (PATCH), rubriques vides retirées côté serveur.
    async majQualification(cle, valeur) {
      this.prospect.qualification = { ...(this.prospect.qualification || {}), [cle]: valeur || null };
      await this.majProspect({ qualification: this.prospect.qualification });
    },
    // Prix et dates lisibles au téléphone et dans les mails : 188,50 € (centimes seulement s'il y
    // en a, comme sur le site), « jeudi 26 novembre », « 14 h » / « 9 h 30 ».
    euros(n) {
      return Number(n).toLocaleString('fr-FR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
    },
    dateLongue(iso) {
      return iso ? new Date(iso + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
    },
    heureLisible(h) {
      if (!h) return '';
      const [hh, mm] = h.split(':');
      return Number(hh) + ' h' + (mm && mm !== '00' ? ' ' + mm : '');
    },
    // « M. le Maire » / « Mme la Maire » d'après le RNE (maire_civilite = Monsieur/Madame).
    leMaire() {
      const civ = this.prospect?.maire_civilite;
      return civ === 'Madame' ? 'Mme la Maire' : civ === 'Monsieur' ? 'M. le Maire' : 'votre maire';
    },
    // Les 3 mails d'après appel (lot 2) : pré-remplis dans « Email libre », à relire et ajuster
    // avant d'envoyer — rien ne part seul. Prix toujours calculé depuis le barème (prospect.tarif).
    modeleEmailAppel(cle) {
      const p = this.prospect;
      const base = window.location.origin;
      const demo = `👉 La démo en ligne : ${base}/bonvivre/`;
      const espace = p.commune_slug ? `👉 L'espace de ${p.nom}, déjà prêt : ${base}/${p.commune_slug}/` : '';
      const liens = [demo, espace].filter(Boolean).join('\n');
      const quand = p.prochaine_relance_le
        ? 'le ' + this.dateLongue(p.prochaine_relance_le) + (p.prochaine_relance_heure ? ' à ' + this.heureLisible(p.prochaine_relance_heure) : '')
        : '';
      const signature = '\n\nBelle journée,\nLéandre Sallé\nConseiller municipal à Eaucourt-sur-Somme';
      const t = p.tarif;
      const fondateur = t && !t.sur_devis && t.autonomie === 0
        ? `Avec ${t.habitants} habitants, ${p.nom} a droit à la version complète gratuitement, à vie.`
        : t && !t.sur_devis
        ? `En tant que commune fondatrice, ${p.nom} garde 35 % de réduction à vie sur la version complète : ${this.euros(t.fondateur_autonomie)} par an au lieu de ${this.euros(Math.round(t.autonomie))}.`
        : 'En tant que commune fondatrice, la commune garde 35 % de réduction à vie sur la version complète.';
      if (cle === 'confirmation_demo') {
        return {
          objet: 'Notre rendez-vous' + (quand ? ' ' + quand : '') + ' — Plateforme-Agora',
          message: `Bonjour,\n\nJe vous confirme notre rendez-vous ${quand} : 10 minutes pour vous montrer Plateforme-Agora telle qu'elle serait pour ${p.nom}.\n\nSi vous voulez y jeter un œil avant :\n${liens}\n\nEn cas d'empêchement, il suffit de répondre à ce mail.${signature}`,
        };
      }
      if (cle === 'pour_le_maire') {
        return {
          objet: `Plateforme-Agora pour ${p.nom} — de quoi en parler au maire`,
          message: `Bonjour,\n\nMerci encore pour notre échange. Pour vous faciliter la tâche auprès de ${this.leMaire()}, voici de quoi lui montrer Plateforme-Agora :\n\n${liens}\n\nEn trois points :\n• C'est gratuit pour démarrer : rien à voter pour essayer.\n• Les habitants sont prévenus directement sur leur téléphone.\n• ${fondateur}\n\nJe peux aussi venir le présenter directement, au moment qui vous arrange.${signature}`,
        };
      }
      return {
        objet: 'Suite à notre appel — Plateforme-Agora',
        message: `Bonjour,\n\nMerci pour votre accueil au téléphone. Comme convenu, voici de quoi découvrir Plateforme-Agora :\n\n${liens}\n\nLa version gratuite permet de tester sans engagement.${quand ? ` Je vous rappelle ${quand} pour en parler.` : ''}${signature}`,
      };
    },
    ouvrirModeleEmail(cle) {
      this.emailLibre = { ouvert: true, inclureFiche: true, enCours: false, msg: '', modele: cle, ...this.modeleEmailAppel(cle) };
      // Sur téléphone le panneau est loin sous les boutons : on y va directement.
      this.$nextTick(() => document.getElementById('bloc-email-libre')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    },

    async ajouterInteraction() {
      if (!this.nouvInteraction.contenu.trim()) return;
      try {
        const r = await boFetch('/prospection/prospects/' + this.prospect.id + '/interactions', {
          method: 'POST', body: JSON.stringify(this.nouvInteraction),
        });
        this.interactions.unshift(r.interaction);
        this.nouvInteraction = { type: 'note', contenu: '' };
      } catch (e) {
        alert(e.message || 'Ajout impossible');
      }
    },

    // Bouton rapide pour les réponses automatiques « mairie fermée/absente » (vacances, congés,
    // fermeture exceptionnelle) : journalise l'info ET reprogramme la relance en un seul geste,
    // au lieu de devoir ajouter une note puis recalculer la date à la main.
    async confirmerFermeture() {
      this.fermeture.enCours = true;
      try {
        const dateRetour = this.fermeture.dateRetour;
        // Sans date de retour indiquée dans le message, on retente dans 14 jours plutôt que de
        // laisser le prospect sans relance programmée (durée courante d'une fermeture ponctuelle).
        const dateRelance = dateRetour || new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
        const contenu = dateRetour
          ? `Mairie fermée — retour prévu le ${this.formatDate(dateRetour)}`
          : 'Mairie fermée (date de retour non précisée) — relance reprogrammée dans 14 jours';
        const r = await boFetch('/prospection/prospects/' + this.prospect.id + '/interactions', {
          method: 'POST', body: JSON.stringify({ type: 'ferme', contenu }),
        });
        this.interactions.unshift(r.interaction);
        this.prospect.prochaine_relance_le = dateRelance;
        await this.majProspect({ prochaine_relance_le: dateRelance });
        this.fermeture = { ouvert: false, dateRetour: '', enCours: false };
      } catch (e) {
        alert(e.message || 'Ajout impossible');
      } finally {
        this.fermeture.enCours = false;
      }
    },

    async corrigerEmailsInvalides() {
      this.correctionEnCours = true;
      this.correctionMsg = '';
      try {
        const r = await boFetch('/prospection/prospects/corriger-emails-invalides', { method: 'POST' });
        this.correctionMsg = `${r.corriges} email(s) corrigé(s) via l'annuaire, ${r.inchanges} toujours introuvable(s) ou inchangé(s).`;
      } catch (e) {
        this.correctionMsg = e.message || 'Échec';
      } finally {
        this.correctionEnCours = false;
      }
    },

    async envoyerTestPresentation() {
      this.testPresentationEnCours = true;
      this.testPresentationMsg = '';
      try {
        const r = await boFetch('/administration/email-test-presentation', {
          method: 'POST', body: JSON.stringify({ destinataire: this.testEmailDest }),
        });
        this.testPresentationMsg = `Envoyé à ${r.destinataire} (variante « ${r.variante || '—'} »). Ouvre-le et clique le bouton pour tester le suivi.`;
      } catch (e) {
        this.testPresentationMsg = e.message || 'Échec de l\'envoi';
      } finally {
        this.testPresentationEnCours = false;
      }
    },

    // Envoie la variante actuellement OUVERTE DANS L'ÉDITEUR (pas forcément l'active) — pour
    // relire un test avant d'activer une variante en cours de rédaction.
    async envoyerTestVariante() {
      if (!this.varianteEditeeId) return;
      this.testVarianteEnCours = true;
      this.testVarianteMsg = '';
      try {
        const r = await boFetch('/administration/email-test-presentation', {
          method: 'POST',
          body: JSON.stringify({ destinataire: this.testEmailDest, variante_id: this.varianteEditeeId }),
        });
        this.testVarianteMsg = `Envoyé à ${r.destinataire} (variante « ${r.variante || '—'} »).`;
      } catch (e) {
        this.testVarianteMsg = e.message || 'Échec de l\'envoi';
      } finally {
        this.testVarianteEnCours = false;
      }
    },

    // Vue comparaison (colonnes) : stats déjà chargées à l'init (this.statsVariantes),
    // rapprochées par nom de variante — pas de requête supplémentaire.
    statsPourVariante(nom) {
      return this.statsVariantes.find((v) => v.nom === nom) || null;
    },
    ouvrirEditionVariante(id) {
      this.vueVarianteEmail = 'edition';
      this.chargerVariante(id);
    },

    // Troncature réaliste de l'aperçu boîte de réception (n caractères selon mobile/desktop).
    tronquer(txt, n) {
      const t = txt || '';
      return t.length > n ? t.slice(0, n) + '…' : t;
    },

    // Aperçu rendu du corps HTML avec des valeurs d'exemple à la place des variables — même
    // substitution que côté serveur (rendrePresentation dans email-commune.ts), simplifiée
    // puisque c'est un aperçu, pas un envoi réel.
    rendreApercuEmail(corpsHtml) {
      const logo = this.modele.logo_image_url
        ? `<img src="${this.modele.logo_image_url}" style="max-height:56px;max-width:160px;object-fit:contain" alt="" />`
        : '<div style="font-weight:800;color:#2c5f2d;font-size:22px">Plateforme-Agora</div>';
      const signature = this.modele.signature_image_url
        ? `<img src="${this.modele.signature_image_url}" style="width:48px;height:48px;border-radius:50%;object-fit:cover" alt="" />`
        : '';
      return (corpsHtml || '')
        .replace(/\{\{commune\}\}/g, 'Commune Test')
        .replace(/\{\{url\}\}/g, 'https://plateforme-agora.fr/commune-test/')
        .replace(/\{\{lien_fiche\}\}/g, 'https://plateforme-agora.fr/backoffice/fiche?slug=commune-test&nom=Commune+Test')
        .replace(/\{\{logo\}\}/g, logo)
        .replace(/\{\{signature_photo\}\}/g, signature);
    },

    async envoyerEmailTest() {
      this.testEmailEnCours = true;
      this.testEmailMsg = '';
      this.testEmailOk = false;
      try {
        const r = await boFetch('/administration/email-test', {
          method: 'POST', body: JSON.stringify({ destinataire: this.testEmailDest }),
        });
        this.testEmailOk = true;
        this.testEmailMsg = `Email envoyé à ${r.destinataire} (depuis ${r.from}). Vérifie ta boîte de réception et les logs Resend.`;
      } catch (e) {
        this.testEmailMsg = e.message || 'Échec de l\'envoi';
      } finally {
        this.testEmailEnCours = false;
      }
    },

    async deconnexion() {
      try { await boFetch('/auth/logout', { method: 'POST' }); } catch {}
      location.href = '/backoffice/connexion';
    },

    // — Utilitaires d'affichage —
    classeNote(note) {
      if (note >= 4) return 'bo-note--haute';
      if (note >= 2.5) return 'bo-note--moyenne';
      return 'bo-note--basse';
    },
    formatDate(iso) {
      if (!iso) return '—';
      return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
    },
    formatOctets(o) {
      if (!o) return '0 o';
      const unites = ['o', 'Ko', 'Mo', 'Go'];
      const i = Math.floor(Math.log(o) / Math.log(1024));
      return Math.round((o / Math.pow(1024, i)) * 10) / 10 + ' ' + unites[i];
    },
    formatDateHeure(iso) {
      if (!iso) return '';
      return new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    },
    libelleStatut(s) {
      return { a_contacter: 'À contacter', contacte: 'Contacté', relance: 'Relancé', rdv: 'RDV', gagne: 'Gagné', perdu: 'Perdu', ne_plus_contacter: 'Ne plus contacter' }[s] || s;
    },
    libelleType(t) {
      return { note: 'Note', appel: 'Appel', email: 'Email', courrier: 'Courrier', rdv: 'RDV', statut: 'Statut', contact: 'Contact corrigé', ferme: 'Fermé/absent' }[t] || t;
    },
    libelleStatutClient(s) {
      return { active: 'Active', suspendue: 'Suspendue', resiliee: 'Résiliée' }[s] || 'Active';
    },
    toggleTiroir(cle) {
      this.tiroirsOuverts[cle] = !this.tiroirsOuverts[cle];
      localStorage.setItem('bo_tiroirs', JSON.stringify(this.tiroirsOuverts));
    },
    pct(n, total) {
      return total ? `${n} (${Math.round((n / total) * 100)}%)` : String(n);
    },
    periodeEnvoi(v) {
      if (!v.premier_envoi_le) return '—';
      const debut = this.formatDate(v.premier_envoi_le);
      const fin = this.formatDate(v.dernier_envoi_le);
      return debut === fin ? debut : debut + ' → ' + fin;
    },

    // — Palette de recherche globale (Ctrl/Cmd+K) —
    ouvrirPalette() {
      this.paletteOuverte = true;
      this.paletteRecherche = '';
      this.paletteResultats = [];
      this.$nextTick(() => this.$refs.paletteInput && this.$refs.paletteInput.focus());
    },
    fermerPalette() {
      this.paletteOuverte = false;
    },
    async rechercherPalette() {
      const q = this.paletteRecherche.trim();
      if (!q) { this.paletteResultats = []; return; }
      const qMin = q.toLowerCase();
      const communesTrouvees = this.communes
        .filter((c) => c.nom.toLowerCase().includes(qMin))
        .slice(0, 8)
        .map((c) => ({ type: 'commune', id: c.id, nom: c.nom }));

      let prospectsTrouves = [];
      try {
        const r = await boFetch('/prospection/prospects?recherche=' + encodeURIComponent(q));
        prospectsTrouves = r.prospects.slice(0, 8).map((p) => ({ type: 'prospect', id: p.id, nom: p.nom }));
      } catch { /* recherche prospects non bloquante */ }

      // Ignore une réponse arrivée après que la recherche ait changé entre-temps.
      if (this.paletteRecherche.trim() !== q) return;
      this.paletteResultats = [...communesTrouvees, ...prospectsTrouves];
    },
    allerVersResultatPalette(r) {
      this.fermerPalette();
      if (r.type === 'commune') this.ouvrirFiche(r.id);
      else this.ouvrirProspect(r.id);
    },
    genererQr(url) {
      try {
        const qr = qrcode(0, 'M');
        qr.addData(url);
        qr.make();
        return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
      } catch { return ''; }
    },
    pctRgpd(n) {
      const p = this.rgpd && this.rgpd.nb_citoyens;
      return p ? ` (${Math.round((n / p) * 100)} %)` : '';
    },

    // — Facturation (suivi des échéances, pas un système de paiement en ligne) —
    libelleOnglet(cle) {
      return LABELS_ONGLET[cle] || cle;
    },

    async enregistrerOngletsGratuits() {
      if (!confirm('Les modules ajoutés seront activés pour toutes les communes gratuites. Les modules retirés seront désactivés seulement pour les communes gratuites jamais utilisées (celles qui ont de vrais comptes les gardent). Continuer ?')) return;
      this.ongletsGratuitsEnCours = true;
      this.ongletsGratuitsMsg = '';
      try {
        const r = await boFetch('/administration/onglets-gratuits', {
          method: 'PUT',
          body: JSON.stringify({ onglets: this.ongletsGratuitsSelection }),
        });
        const libelles = (cles) => cles.map((cle) => this.libelleOnglet(cle)).join(', ');
        const parts = [];
        if (r.ajoutes.length) parts.push(`${libelles(r.ajoutes)} ajouté(s) pour ${r.nb_communes_gratuites} commune(s)`);
        if (r.retires.length) parts.push(`${libelles(r.retires)} retiré(s) pour ${r.nb_communes_gratuites - r.nb_communes_conservees} commune(s), ${r.nb_communes_conservees} déjà utilisée(s) le(s) garde(nt)`);
        this.ongletsGratuitsMsg = parts.length ? `Enregistré — ${parts.join(' ; ')}.` : 'Enregistré — aucun changement.';
      } catch (e) {
        this.ongletsGratuitsMsg = e.message || 'Échec';
      } finally {
        this.ongletsGratuitsEnCours = false;
      }
    },

    async enregistrerBareme() {
      this.baremeEnCours = true;
      this.baremeMsg = '';
      try {
        const b = this.baremeTarifaire;
        await boFetch('/administration/bareme-tarifaire', {
          method: 'PUT',
          body: JSON.stringify({
            taux_base: Number(b.taux_base) || 0,
            seuil_degressif: Number(b.seuil_degressif) || 0,
            taux_degressif: Number(b.taux_degressif) || 0,
            prix_plancher: Number(b.prix_plancher) || 0,
            supplement_accompagne: Number(b.supplement_accompagne) || 0,
            prix_patrimoine_premium: Number(b.prix_patrimoine_premium) || 0,
            seuil_devis: Math.round(Number(b.seuil_devis)) || 5000,
            seuil_gratuite: Math.max(0, Math.round(Number(b.seuil_gratuite)) || 0),
          }),
        });
        this.baremeMsg = 'Barème enregistré.';
      } catch (e) {
        this.baremeMsg = e.message || 'Échec';
      } finally {
        this.baremeEnCours = false;
      }
    },
    async enregistrerOffresTexte() {
      this.offresTexteEnCours = true;
      this.offresTexteMsg = '';
      try {
        await boFetch('/administration/offres-tarifaires-texte', { method: 'PUT', body: JSON.stringify(this.offresTexte) });
        this.offresTexteMsg = 'Textes des offres enregistrés.';
      } catch (e) {
        this.offresTexteMsg = e.message || 'Échec';
      } finally {
        this.offresTexteEnCours = false;
      }
    },
    // Un seul bouton pour les deux PUT (chiffres + textes) : côté backoffice ça reste UNE
    // tarification, la séparation en deux routes est un détail d'implémentation (voir
    // tarification.ts) qui n'a pas à se voir dans l'UI.
    async enregistrerTarification() {
      await Promise.all([this.enregistrerBareme(), this.enregistrerOffresTexte()]);
    },
    // Calcul du barème au nombre d'habitants — reproduit la formule de tarification.ts/accueil.html
    // (voir le commentaire en tête de tarification.ts pour la liste des copies). Paramétré par
    // habitants plutôt que lié à un seul champ : réutilisé à la fois par l'aperçu live du tiroir
    // tarification (calculerXxxPreview ci-dessous) ET par la suggestion de prix sur la fiche
    // commune / le formulaire de devis (calculerPrixFormule, preremplirDevis).
    calculerPrixAutonomie(habitants) {
      const b = this.baremeTarifaire;
      const hab = Math.max(0, Math.floor(Number(habitants)) || 0);
      if (this.estGratuitAVie(hab)) return 0;
      const seuil = Number(b.seuil_degressif) || 0;
      const brut = Math.min(hab, seuil) * (Number(b.taux_base) || 0)
        + Math.max(0, hab - seuil) * (Number(b.taux_degressif) || 0);
      return Math.max(brut, Number(b.prix_plancher) || 0);
    },
    calculerPrixAccompagne(habitants) {
      return this.calculerPrixAutonomie(habitants) + (Number(this.baremeTarifaire.supplement_accompagne) || 0);
    },
    // Autonomie gratuite à vie sous le seuil des Réglages (tarification.ts, estGratuitAVie) ;
    // population inconnue (0) : jamais gratuite par défaut.
    estGratuitAVie(habitants) {
      const hab = Math.floor(Number(habitants)) || 0;
      return hab > 0 && hab < (Number(this.baremeTarifaire.seuil_gratuite) || 0);
    },
    // premiereAnnee : la chasse au trésor (prix_patrimoine_premium) n'est facturée qu'une fois,
    // à la création — un renouvellement Premium ne la doit plus (voir tarification.ts).
    calculerPrixPremium(habitants, premiereAnnee) {
      const accompagne = this.calculerPrixAccompagne(habitants);
      return premiereAnnee ? accompagne + (Number(this.baremeTarifaire.prix_patrimoine_premium) || 0) : accompagne;
    },
    // null pour 'personnalise' ou vide : aucune suggestion possible, prix 100% libre.
    calculerPrixFormule(formule, habitants, premiereAnnee) {
      if (formule === 'autonomie') return this.calculerPrixAutonomie(habitants);
      if (formule === 'accompagne') return this.calculerPrixAccompagne(habitants);
      if (formule === 'premium') return this.calculerPrixPremium(habitants, premiereAnnee);
      return null;
    },
    libelleFormule(formule) {
      return { gratuit: 'Gratuit', autonomie: 'Autonomie', accompagne: 'Accompagné', premium: 'Premium' }[formule] || 'Personnalisé';
    },
    // Aperçu live du tiroir tarification — population test, pas celle d'une commune réelle.
    calculerAutonomiePreview() {
      return this.calculerPrixAutonomie(this.tarifApercuHabitants);
    },
    calculerAccompagnePreview() {
      return this.calculerPrixAccompagne(this.tarifApercuHabitants);
    },
    calculerPremiumPreview() {
      return this.calculerPrixPremium(this.tarifApercuHabitants, true); // aperçu = toujours 1re année
    },
    formaterPrixApercu(n) {
      return Math.round(n).toLocaleString('fr-FR') + ' €';
    },
    featuresListe(texte) {
      return (texte || '').split('\n').map((l) => l.trim()).filter(Boolean);
    },
    async chargerStaff() {
      if (this.staffListe.length) return; // déjà chargé, pas besoin de recharger à chaque ouverture du tiroir
      try {
        this.staffListe = (await boFetch('/administration/staff')).staff;
      } catch (e) {
        this.staffMsg = e.message || 'Échec du chargement';
      }
    },
    async toggleStaffActif(s) {
      const nouveauActif = !s.actif;
      if (!confirm(`${nouveauActif ? 'Réactiver' : 'Désactiver'} le compte de ${s.nom} ?`)) return;
      try {
        await boFetch('/administration/staff/' + s.id, { method: 'PATCH', body: JSON.stringify({ actif: nouveauActif }) });
        s.actif = nouveauActif;
      } catch (e) { alert(e.message || 'Échec'); }
    },
    // — Dossier documentaire (backoffice/documents-commune.ts) : documents signés, bucket privé —
    async chargerDocuments(communeId) {
      this.documents = [];
      this.docMsg = '';
      try {
        const r = await boFetch('/documents/communes/' + communeId);
        if (this.communeActiveId !== communeId) return;
        this.documents = r.documents;
        this.typesDocuments = r.types;
      } catch { /* table pas encore migrée : la liste reste vide */ }
    },
    // FormData (fichier) : pas boFetch, qui force un Content-Type JSON.
    async deposerDocument(evenement) {
      const formulaire = evenement.target;
      const fichier = formulaire.querySelector('input[type=file]').files[0];
      if (!fichier) { this.docMsg = 'Choisis un fichier.'; return; }
      const fd = new FormData();
      fd.set('type', this.docForm.type);
      if (this.docForm.libelle) fd.set('libelle', this.docForm.libelle);
      if (this.docForm.signe_le) fd.set('signe_le', this.docForm.signe_le);
      fd.set('fichier', fichier);
      this.docEnCours = true;
      this.docMsg = '';
      try {
        const res = await fetch('/api/backoffice/documents/communes/' + this.communeActiveId, { method: 'POST', credentials: 'include', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.erreur || 'Dépôt impossible');
        this.docForm = { type: 'convention', libelle: '', signe_le: '' };
        formulaire.reset();
        this.docMsg = 'Document déposé.';
        await this.chargerDocuments(this.communeActiveId);
      } catch (e) {
        this.docMsg = e.message;
      } finally {
        this.docEnCours = false;
      }
    },
    async supprimerDocument(d) {
      if (!confirm(`Supprimer définitivement « ${this.typesDocuments[d.type] || d.type} » (${d.nom_fichier}) ?`)) return;
      try {
        await boFetch('/documents/' + d.id, { method: 'DELETE' });
        await this.chargerDocuments(this.communeActiveId);
      } catch (e) { alert(e.message || 'Suppression impossible'); }
    },
    tailleLisible(octets) {
      return octets >= 1048576 ? (octets / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(octets / 1024)) + ' Ko';
    },

    // Rôle staff (migration 094) : un assistant ne voit pas les réglages qu'il ne peut de toute façon
    // pas modifier (le serveur les refuse aussi, voir exigerAdmin). Sans rôle connu : admin.
    estAdmin() {
      return this.staff?.role !== 'assistant';
    },
    async changerRoleStaff(s, role) {
      const libelle = role === 'assistant' ? 'assistant (réglages sensibles bloqués)' : 'administrateur (tout pouvoir)';
      if (!confirm(`Passer ${s.nom} (${s.email}) en ${libelle} ?`)) { this.staffListe = [...this.staffListe]; return; }
      try {
        await boFetch('/administration/staff/' + s.id, { method: 'PATCH', body: JSON.stringify({ role }) });
        s.role = role;
      } catch (e) { alert(e.message || 'Échec'); this.staffListe = [...this.staffListe]; }
    },
    async reinitialiserMdpStaff(s) {
      if (!confirm(`Générer un nouveau mot de passe provisoire pour ${s.nom} ?`)) return;
      try {
        const r = await boFetch('/administration/staff/' + s.id + '/reinitialiser-mdp', { method: 'POST' });
        this.staffMsg = `Nouveau mot de passe pour ${r.email} : ${r.mot_de_passe} — note-le, il ne sera plus affiché.`;
      } catch (e) { alert(e.message || 'Échec'); }
    },

    async chargerJournal() {
      if (this.journalActivite.length) return;
      try {
        this.journalActivite = (await boFetch('/administration/journal-activite')).entrees;
      } catch {}
    },

    async enregistrerParametresEntreprise() {
      this.parametresEntrepriseEnCours = true;
      this.parametresEntrepriseMsg = '';
      try {
        await boFetch('/administration/parametres-entreprise', {
          method: 'PUT', body: JSON.stringify(this.parametresEntreprise),
        });
        this.parametresEntrepriseMsg = 'Enregistré.';
      } catch (e) {
        this.parametresEntrepriseMsg = e.message || 'Échec';
      } finally {
        this.parametresEntrepriseEnCours = false;
      }
    },
    libelleTranche(t) {
      if (!t) return '';
      return t.population_max == null ? `> ${t.population_min - 1} hab.` : `${t.population_min}–${t.population_max} hab.`;
    },
    joursAvantEcheance(dateStr) {
      if (!dateStr) return null;
      return Math.ceil((new Date(dateStr) - new Date(new Date().toISOString().slice(0, 10))) / 86400000);
    },
    // Badge de santé d'une commune (tableau Communes clientes) : 🔴 attention requise
    // (statut non actif, email de contact rejeté, ou échéance dépassée), 🟡 échéance proche
    // (60 jours), 🟢 rien à signaler. Ne combine que des signaux déjà présents dans la liste,
    // sans requête supplémentaire par commune.
    santeCommune(c) {
      if (c.statut_client && c.statut_client !== 'active') {
        return { icone: '🔴', titre: 'Statut : ' + this.libelleStatutClient(c.statut_client) };
      }
      if (c.email_invalide) {
        return { icone: '🔴', titre: 'Email de contact rejeté (bounce) — à corriger' };
      }
      const j = this.joursAvantEcheance(c.prochaine_echeance);
      if (j !== null && j <= 0) {
        return { icone: '🔴', titre: 'Échéance dépassée le ' + this.formatDate(c.prochaine_echeance) };
      }
      if (j !== null && j <= 60) {
        return { icone: '🟡', titre: 'Échéance dans ' + j + ' j (' + this.formatDate(c.prochaine_echeance) + ')' };
      }
      return { icone: '🟢', titre: 'Rien à signaler' };
    },
    // Rang numérique du badge de santé, pour le tri (🔴 en premier = ce qui demande le plus
    // d'attention en tête de liste en tri ascendant).
    rangSante(c) {
      const icone = this.santeCommune(c).icone;
      return icone === '🔴' ? 0 : icone === '🟡' ? 1 : 2;
    },
    // Tri du tableau Communes clientes : clic sur un en-tête = trie par cette colonne (ré-clic =
    // inverse le sens). Client-side, la liste est déjà entièrement chargée.
    trierPar(cle) {
      if (this.triCommunes.cle === cle) {
        this.triCommunes.sens = this.triCommunes.sens === 'asc' ? 'desc' : 'asc';
      } else {
        this.triCommunes = { cle, sens: 'asc' };
      }
      this.pageCommunes = 1; // un nouveau tri repart de la première page
    },
    flecheTri(cle) {
      if (this.triCommunes.cle !== cle) return '';
      return this.triCommunes.sens === 'asc' ? ' ▲' : ' ▼';
    },
    // Seules les communes avec de vrais comptes (ou un forfait payant, pour qu'un client fraîchement
    // signé ne disparaisse pas) : les 14 000+ prospects auto-activés n'ont rien à faire ici.
    communesAvecUtilisateurs() {
      return this.communes.filter((c) => c.nb_citoyens > 0 || (c.forfait && c.forfait !== 'Gratuit'));
    },
    communesTriees() {
      const { cle, sens } = this.triCommunes;
      if (!cle) return this.communesAvecUtilisateurs();
      const valeur = (c) => {
        if (cle === 'sante') return this.rangSante(c);
        if (cle === 'statut_client') return this.libelleStatutClient(c.statut_client);
        return c[cle];
      };
      const copie = this.communesAvecUtilisateurs();
      copie.sort((a, b) => {
        let va = valeur(a), vb = valeur(b);
        // Valeurs manquantes toujours en fin de liste, quel que soit le sens.
        const videA = va === null || va === undefined || va === '';
        const videB = vb === null || vb === undefined || vb === '';
        if (videA && videB) return 0;
        if (videA) return 1;
        if (videB) return -1;
        if (typeof va === 'string') va = va.toLowerCase();
        if (typeof vb === 'string') vb = vb.toLowerCase();
        const cmp = va < vb ? -1 : va > vb ? 1 : 0;
        return sens === 'asc' ? cmp : -cmp;
      });
      return copie;
    },
    // Pagination du tableau (côté client : le tri porte sur des champs calculés comme
    // "santé", donc plus simple de trier/paginer la liste déjà chargée que de tout refaire
    // porter par le serveur). 100 par page, même taille que la liste des prospects.
    nbPagesCommunes() {
      return Math.max(1, Math.ceil(this.communesTriees().length / 100));
    },
    allerPageCommunes(delta) {
      const cible = Math.min(this.nbPagesCommunes(), Math.max(1, this.pageCommunes + delta));
      this.pageCommunes = cible;
    },
    communesPage() {
      const debut = (this.pageCommunes - 1) * 100;
      return this.communesTriees().slice(debut, debut + 100);
    },
    classeEcheance(dateStr) {
      const j = this.joursAvantEcheance(dateStr);
      if (j === null) return '';
      return j <= 0 ? 'bo-note--basse' : j <= 60 ? 'bo-note--moyenne' : '';
    },
    // Remplace l'ancienne suggestion par tranches (trancheSuggeree/appliquerTarifSuggere,
    // retirées le 2026-09-03) : le prix suggéré vient désormais du barème au nombre d'habitants
    // (voir calculerPrixFormule), la formule choisie étant mémorisée sur la commune (formule).
    // Même proratisation à 36 mois qu'avant (mois_offerts_3ans reste un paramètre commercial
    // général, pas propre à l'ancienne grille — pas de raison de le dupliquer).
    appliquerTarifFormule() {
      const prixBase = this.calculerPrixFormule(this.fiche.commune.formule, this.fiche.commune.population, this.premiumPremiereAnnee);
      if (prixBase === null) return;
      if (Number(this.fiche.commune.duree_engagement_mois) === 36) {
        const moisPayes = 36 - (Number(this.grilleTarifaire.mois_offerts_3ans) || 0);
        this.fiche.commune.prix_annuel_ttc = Math.round((prixBase / 12) * moisPayes);
      } else {
        this.fiche.commune.prix_annuel_ttc = Math.round(prixBase);
      }
    },
    async enregistrerAbonnement() {
      this.abonnementEnCours = true;
      this.abonnementMsg = '';
      try {
        await boFetch('/administration/communes/' + this.fiche.commune.id + '/abonnement', {
          method: 'PATCH',
          body: JSON.stringify({
            prix_annuel_ttc: this.fiche.commune.prix_annuel_ttc === '' || this.fiche.commune.prix_annuel_ttc == null ? null : Number(this.fiche.commune.prix_annuel_ttc),
            duree_engagement_mois: Number(this.fiche.commune.duree_engagement_mois) || 12,
            prochaine_echeance: this.fiche.commune.prochaine_echeance || null,
            formule: this.fiche.commune.formule || null,
          }),
        });
        this.abonnementMsg = 'Enregistré.';
      } catch (e) {
        this.abonnementMsg = e.message || 'Échec';
      } finally {
        await this.rafraichirCompteursCommune(); // tableau "Communes clientes" à jour (échéance/statut santé)
        this.abonnementEnCours = false;
      }
    },
    async marquerAbonnementPaye() {
      if (!confirm('Marquer cette échéance comme payée et avancer à la prochaine ?')) return;
      this.abonnementEnCours = true;
      this.abonnementMsg = '';
      try {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/abonnement/marquer-paye', { method: 'POST' });
        this.abonnementMsg = 'Payé — prochaine échéance : ' + this.formatDate(r.prochaine_echeance);
      } catch (e) {
        this.abonnementMsg = e.message || 'Échec';
      } finally {
        await this.rafraichirCompteursCommune();
        this.abonnementEnCours = false;
      }
    },

    // — Devis & facturation —
    // communeId omis/faux : recharge la facturation libre (hors commune, commune_id NULL en
    // base) au lieu de celle d'une fiche — voir allerFacturationLibre().
    async chargerDevisFactures(communeId) {
      const requete = communeId ? 'commune_id=' + communeId : 'sans_commune=1';
      const [d, f] = await Promise.all([
        boFetch('/administration/devis?' + requete),
        boFetch('/administration/factures?' + requete),
      ]);
      this.devisListe = d.devis;
      this.facturesListe = f.factures;
    },
    // Contexte de la vue actuelle, pour recharger la bonne liste après une action (bon de
    // commande reçu, facturation) sans dupliquer chargerDevisFactures pour chaque vue.
    communeIdFacturationActuelle() {
      return this.vue === 'facturation_libre' ? null : this.fiche.commune.id;
    },
    // Les <select> du formulaire travaillent en texte : '' = pas encore renseigné.
    // — Signature électronique du Prestataire (conventions.ts, /:id/signer) —
    async signerConvention() {
      if (!confirm('Signer électroniquement la convention et son DPA en annexe ?\n\nLe document est figé tel qu’il est maintenant : relisez-le avant (« Voir la convention + DPA »). Plus aucune information ne pourra être modifiée, sauf en annulant votre signature.')) return;
      this.conventionEnCours = true;
      try {
        await boFetch('/conventions/' + this.convention.id + '/signer', { method: 'POST' });
        const rc = await boFetch('/conventions/commune/' + this.fiche.commune.id);
        this.convention = this.conventionPourFormulaire(rc.convention);
        this.conventionMsg = 'Signée et figée. Ouvrez « Voir la convention + DPA » puis « Imprimer / PDF » pour l’enregistrer en PDF.';
      } catch (e) { alert(e.message || 'Signature impossible'); }
      finally { this.conventionEnCours = false; }
    },
    async annulerSignatureConvention() {
      if (!confirm('Annuler votre signature ? La convention redevient modifiable ; il faudra la signer à nouveau avant de l’envoyer. Si vous l’aviez déjà envoyée à la mairie, prévenez-la que cette version n’est plus valable.')) return;
      this.conventionEnCours = true;
      try {
        await boFetch('/conventions/' + this.convention.id + '/signature', { method: 'DELETE' });
        const rc = await boFetch('/conventions/commune/' + this.fiche.commune.id);
        this.convention = this.conventionPourFormulaire(rc.convention);
      } catch (e) { alert(e.message || 'Annulation impossible'); }
      finally { this.conventionEnCours = false; }
    },
    async chargerImageSignature() {
      try { this.imageSignature = (await boFetch('/administration/signature-prestataire')).image; } catch {}
    },
    // FormData (image) : pas boFetch, qui force un Content-Type JSON.
    async envoyerImageSignature(fichier) {
      const fd = new FormData();
      fd.set('fichier', fichier);
      this.signatureMsg = '';
      try {
        const res = await fetch('/api/backoffice/administration/signature-prestataire', { method: 'PUT', credentials: 'include', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.erreur || 'Enregistrement impossible');
        this.signatureMsg = 'Signature enregistrée : elle apparaîtra sur les conventions que vous signerez.';
        await this.chargerImageSignature();
        return true;
      } catch (e) { this.signatureMsg = e.message; return false; }
    },
    async deposerImageSignature(evenement) {
      const fichier = evenement.target.querySelector('input[type=file]').files[0];
      if (fichier && await this.envoyerImageSignature(fichier)) evenement.target.reset();
    },

    // — Zone de signature au doigt / stylet / souris (Pointer Events, canvas, aucune bibliothèque) —
    // Le cadre est blanc à l'écran mais l'image exportée est transparente, recadrée au plus près du
    // tracé (bornes suivies pendant le dessin) pour rester nette une fois réduite dans la convention.
    padVide: true,
    preparerPadSignature() {
      const canvas = this.$refs.padSignature;
      if (!canvas || canvas.dataset.pret || !canvas.clientWidth) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = canvas.clientWidth * ratio;
      canvas.height = canvas.clientHeight * ratio;
      const ctx = canvas.getContext('2d');
      ctx.scale(ratio, ratio);
      Object.assign(ctx, { lineWidth: 2.6, lineCap: 'round', lineJoin: 'round', strokeStyle: '#14213d', fillStyle: '#14213d' });
      canvas.bornes = null;
      let dernier = null;
      const point = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      const etendre = (p) => {
        const b = canvas.bornes;
        canvas.bornes = b ? { x1: Math.min(b.x1, p.x), y1: Math.min(b.y1, p.y), x2: Math.max(b.x2, p.x), y2: Math.max(b.y2, p.y) } : { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
      };
      canvas.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        dernier = point(e);
        etendre(dernier);
        ctx.beginPath(); ctx.arc(dernier.x, dernier.y, 1.3, 0, Math.PI * 2); ctx.fill();
        this.padVide = false;
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!dernier) return;
        const p = point(e);
        ctx.beginPath(); ctx.moveTo(dernier.x, dernier.y); ctx.lineTo(p.x, p.y); ctx.stroke();
        dernier = p;
        etendre(p);
      });
      for (const fin of ['pointerup', 'pointercancel']) canvas.addEventListener(fin, () => { dernier = null; });
      canvas.dataset.pret = '1';
    },
    effacerPadSignature() {
      const canvas = this.$refs.padSignature;
      if (!canvas) return;
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      canvas.bornes = null;
      this.padVide = true;
    },
    // PNG transparent recadré sur le tracé (+ petite marge), en pixels réels de l'écran.
    exporterPadSignature() {
      const canvas = this.$refs.padSignature;
      const b = canvas?.bornes;
      if (!b) return Promise.resolve(null);
      const ratio = canvas.width / canvas.clientWidth;
      const marge = 6;
      const x = Math.max(0, (b.x1 - marge) * ratio);
      const y = Math.max(0, (b.y1 - marge) * ratio);
      const l = Math.min(canvas.width - x, (b.x2 - b.x1 + 2 * marge) * ratio);
      const h = Math.min(canvas.height - y, (b.y2 - b.y1 + 2 * marge) * ratio);
      const recadre = document.createElement('canvas');
      recadre.width = Math.max(1, Math.round(l));
      recadre.height = Math.max(1, Math.round(h));
      recadre.getContext('2d').drawImage(canvas, x, y, l, h, 0, 0, recadre.width, recadre.height);
      return new Promise((ok) => recadre.toBlob(ok, 'image/png'));
    },
    async enregistrerPadSignature() {
      const image = await this.exporterPadSignature();
      if (!image) return;
      if (image.size > 1024 * 1024) { this.signatureMsg = 'Signature trop détaillée : effacez et recommencez plus simplement.'; return; }
      if (await this.envoyerImageSignature(new File([image], 'signature.png', { type: 'image/png' }))) this.effacerPadSignature();
    },
    async supprimerImageSignature() {
      if (!confirm('Supprimer l’image de votre signature ? Les conventions afficheront seulement la mention écrite.')) return;
      try {
        await boFetch('/administration/signature-prestataire', { method: 'DELETE' });
        this.imageSignature = null;
      } catch (e) { alert(e.message || 'Suppression impossible'); }
    },

    // Prix fondateur exact de la commune ouverte : offre Autonomie du barème actuel − 35 %, au centime.
    prixFondateurExact() {
      const hab = this.fiche?.commune.population;
      const prix = this.convention?.formule === 'accompagne' ? this.calculerPrixAccompagne(hab) : this.calculerPrixAutonomie(hab);
      return Math.round(prix * 0.65 * 100) / 100;
    },
    conventionPourFormulaire(c) {
      if (!c) return null;
      return { ...c, formule: c.formule || 'autonomie', option_reconduction: c.option_reconduction || '', onglets_offerts: c.onglets_offerts || [],
        citation_autorisee: c.citation_autorisee === null || c.citation_autorisee === undefined ? '' : String(c.citation_autorisee) };
    },
    async creerConvention() {
      this.conventionEnCours = true;
      this.conventionMsg = '';
      try {
        await boFetch('/conventions/commune/' + this.fiche.commune.id, { method: 'POST' });
        const rc = await boFetch('/conventions/commune/' + this.fiche.commune.id);
        this.convention = this.conventionPourFormulaire(rc.convention);
        this.conventionNumerosPris = rc.numeros_pris;
        this.conventionOngletsGratuits = rc.onglets_gratuits || [];
      } catch (e) { alert(e.message || 'Création impossible'); }
      finally { this.conventionEnCours = false; }
    },
    // Envoie au maire, à l'adresse de la mairie (modifiable), un lien pour donner l'accord de la
    // commune sans compte (backoffice/preuves-cgu.ts → routes/accord-maire.ts). Jamais automatique.
    async demanderAccordMaire() {
      const commune = this.fiche?.commune;
      if (!commune) return;
      const email = prompt('Envoyer au maire le lien d\'accord (un clic, sans compte) à cette adresse :', commune.email_mairie || commune.contact_email || '');
      if (email === null) return;
      this.accordMaireEnCours = true;
      this.accordMaireMsg = '';
      try {
        const r = await boFetch('/preuves-cgu/' + commune.id + '/demander-accord-maire', {
          method: 'POST', body: JSON.stringify(email.trim() ? { email: email.trim() } : {}),
        });
        this.accordMaireMsg = 'Lien envoyé à ' + r.envoye_a + '.';
        this.fiche.acceptation_cgu = { ...this.fiche.acceptation_cgu, derniere_demande_maire: { envoye_a: r.envoye_a, created_at: new Date().toISOString(), utilise_le: null } };
      } catch (e) { this.accordMaireMsg = e.message || 'Échec de l\'envoi'; }
      finally { this.accordMaireEnCours = false; }
    },
    async enregistrerConvention() {
      const c = this.convention;
      this.conventionEnCours = true;
      this.conventionMsg = '';
      const champs = ['statut', 'numero_fondatrice', 'signee_le', 'signataire_nom', 'signataire_qualite', 'deliberation_reference', 'deliberation_date',
        'option_reconduction', 'siret_commune', 'code_service_chorus', 'facturation_nom', 'facturation_email', 'date_debut_souhaitee'];
      const corps = Object.fromEntries(champs.map((k) => [k, c[k] ?? null]));
      corps.citation_autorisee = c.citation_autorisee === '' ? null : c.citation_autorisee === 'true';
      corps.formule = c.formule || 'autonomie';
      // Formule gratuite : pas de « première année offerte » (accès complet) mais des onglets offerts.
      corps.premiere_annee_offerte = c.formule !== 'gratuit' && !!c.premiere_annee_offerte;
      // Vide = pas de prix inscrit (la convention dit alors « grille du site − 35 % »).
      corps.prix_annuel_fondateur = c.prix_annuel_fondateur === '' || c.prix_annuel_fondateur === null || c.prix_annuel_fondateur === undefined
        ? null : Math.round(Number(c.prix_annuel_fondateur) * 100) / 100;
      corps.conditions_particulieres = (c.conditions_particulieres || '').trim() || null;
      corps.onglets_offerts = c.formule === 'gratuit' && c.onglets_offerts?.length ? c.onglets_offerts : null;
      if (['signee', 'annulee'].includes(c.statut) && !confirm(c.statut === 'signee'
        ? 'Marquer la convention comme signée ? Le lien de la secrétaire cessera de fonctionner.'
        : 'Annuler la convention ? Son numéro de commune fondatrice sera libéré et le lien de la secrétaire désactivé.')) {
        this.conventionEnCours = false;
        return;
      }
      try {
        const r = await boFetch('/conventions/' + c.id, { method: 'PATCH', body: JSON.stringify(corps) });
        this.convention = this.conventionPourFormulaire(r.convention);
        this.conventionMsg = 'Enregistré.';
      } catch (e) { this.conventionMsg = e.message || 'Échec de l\'enregistrement'; }
      finally { this.conventionEnCours = false; }
    },
    // — Offre de la convention (2026-11-23, migrations 119-120) : formule gratuite + onglets offerts
    // reconduits tacitement, ou première année offerte d'une formule payante —
    ongletsPayants() {
      return Object.keys(LABELS_ONGLET).filter((cle) => !this.conventionOngletsGratuits.includes(cle));
    },
    basculerOngletOffert(cle) {
      const l = this.convention.onglets_offerts || [];
      this.convention.onglets_offerts = l.includes(cle) ? l.filter((k) => k !== cle) : [...l, cle];
    },
    libellesOngletsOfferts() {
      const l = this.convention?.onglets_offerts || [];
      return l.length ? l.map((cle) => this.libelleOnglet(cle)).join(', ') : 'aucun onglet';
    },
    offreAMettreEnService() {
      const c = this.convention;
      return !!c && (c.formule === 'gratuit' || !!c.premiere_annee_offerte);
    },
    // Onglets de la commune qui portent aujourd'hui une date de fin d'offre (posée par la mise en service).
    ongletsOffertsEnCours() {
      return this.ongletsCommune.filter((o) => o.offert_jusqu_au && o.actif);
    },
    texteMiseEnService() {
      const c = this.convention || {};
      if (c.formule !== 'gratuit') return 'Ouvre tous les onglets pour 12 mois (première année offerte). Rappel dans Anomalies 30 jours avant la fin ; sans abonnement, retour au gratuit le lendemain.';
      if (!c.onglets_offerts?.length) return 'Ouvre la version gratuite seule (aucun onglet offert coché).';
      return `Ouvre la version gratuite + ${this.libellesOngletsOfferts()} pour 12 mois, reconduits tacitement 3 fois (enregistre d'abord la convention si tu viens de changer les cases). Les autres onglets payants se ferment ; rappel dans Anomalies 90 jours avant chaque reconduction.`;
    },
    etatReconduction() {
      const c = this.convention || {};
      if (c.formule !== 'gratuit') return 'Sans abonnement, fermeture automatique le lendemain.';
      if (c.offre_non_reconduite) return '⏹ Reconduction refusée : les onglets offerts se fermeront le lendemain.';
      if ((c.offre_reconductions || 0) >= 3) return '⏹ 4 ans atteints : les onglets offerts se fermeront le lendemain.';
      return `🔁 Reconduction tacite de 12 mois le lendemain (${(c.offre_reconductions || 0) + 1}/3). Pour l'arrêter : prévenir la mairie par mail au moins 2 mois avant, puis « Ne pas reconduire ».`;
    },
    async mettreEnServiceOffre() {
      const c = this.convention;
      const debut = this.miseEnServiceDebut || new Date().toISOString().slice(0, 10);
      const quoi = c.formule === 'gratuit'
        ? `Version gratuite + ${this.libellesOngletsOfferts()} offerts 12 mois, reconduits tacitement (tel qu'enregistré sur la convention). Les autres onglets payants se ferment.`
        : 'Tous les onglets offerts 12 mois. Sans abonnement, ils se fermeront seuls le lendemain de la fin.';
      if (!confirm(`Mettre en service l'offre à partir du ${this.formatDate(debut)} ?\n\n${quoi}`)) return;
      this.conventionEnCours = true;
      this.conventionMsg = '';
      try {
        const r = await boFetch('/conventions/' + c.id + '/mettre-en-service', { method: 'POST', body: JSON.stringify({ debut }) });
        this.conventionMsg = r.offert_jusqu_au
          ? `Offre en service : ${r.onglets_offerts.map((cle) => this.libelleOnglet(cle)).join(', ')} jusqu'au ${this.formatDate(r.offert_jusqu_au)} inclus. Envoie le mail de confirmation de mise en service à la mairie.`
          : 'Version gratuite en service. Envoie le mail de confirmation de mise en service à la mairie.';
        c.offre_reconductions = 0;
        c.offre_non_reconduite = false;
        try { this.ongletsCommune = (await boFetch('/administration/communes/' + this.fiche.commune.id + '/onglets')).onglets; } catch {}
        await this.rafraichirCompteursCommune();
        this.forfaitNom = this.fiche.commune.forfait || '';
      } catch (e) { this.conventionMsg = e.message || 'Mise en service impossible'; }
      finally { this.conventionEnCours = false; }
    },
    // Refus de reconduction notifié (par la mairie ou par toi, 2 mois avant) : modifiable même après signature.
    async basculerReconduction() {
      const c = this.convention;
      const refus = !c.offre_non_reconduite;
      if (!confirm(refus
        ? 'Ne pas reconduire l\'offre ? Les onglets offerts se fermeront le lendemain de leur date de fin.\n\nLa mairie doit en être prévenue par mail au moins 2 mois avant.'
        : 'Reprendre la reconduction tacite des onglets offerts ?')) return;
      this.conventionEnCours = true;
      try {
        const r = await boFetch('/conventions/' + c.id, { method: 'PATCH', body: JSON.stringify({ offre_non_reconduite: refus }) });
        this.convention = this.conventionPourFormulaire(r.convention);
        this.conventionMsg = refus ? 'Reconduction arrêtée.' : 'Reconduction tacite rétablie.';
      } catch (e) { this.conventionMsg = e.message || 'Échec'; }
      finally { this.conventionEnCours = false; }
    },
    elementsConvention() {
      const c = this.convention || {};
      const rempli = (v) => v !== null && v !== undefined && String(v).trim() !== '';
      return [
        { libelle: 'Numéro de commune fondatrice', fait: rempli(c.numero_fondatrice) },
        { libelle: 'Signataire', fait: rempli(c.signataire_nom) },
        { libelle: 'Délibération (numéro et date)', fait: rempli(c.deliberation_reference) && rempli(c.deliberation_date) },
        { libelle: 'Option de reconduction', fait: rempli(c.option_reconduction), facultatif: c.formule === 'gratuit' },
        { libelle: 'SIRET de la commune', fait: rempli(c.siret_commune) },
        { libelle: 'Email de facturation', fait: rempli(c.facturation_email), facultatif: c.formule === 'gratuit' },
        { libelle: 'Accord pour citer la commune', fait: rempli(c.citation_autorisee) },
        { libelle: 'Code service Chorus Pro', fait: rempli(c.code_service_chorus), facultatif: true },
        { libelle: 'Date de mise en service souhaitée', fait: rempli(c.date_debut_souhaitee), facultatif: true },
      ];
    },
    lienConvention() {
      return this.convention ? location.origin + '/convention.html?j=' + this.convention.jeton_formulaire : '';
    },
    async copierLienConvention() {
      try { await navigator.clipboard.writeText(this.lienConvention()); this.conventionMsg = 'Lien copié.'; }
      catch { this.conventionMsg = 'Copie impossible : sélectionnez le lien et copiez-le à la main.'; }
    },
    async allerAnnonces() {
      this.vue = 'annonces';
      this.annonceMsg = '';
      if (!this.annonceForm.fin) this.annonceForm.fin = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      try {
        const [liste, cibles] = await Promise.all([boFetch('/annonces-plateforme'), boFetch('/annonces-plateforme/cibles')]);
        this.annonces = liste.annonces;
        this.annoncesCibles = cibles;
      } catch (e) { this.annonceMsg = e.message || 'Chargement impossible'; }
    },
    async publierAnnonce() {
      this.annonceEnCours = true;
      this.annonceMsg = '';
      const f = this.annonceForm;
      try {
        await boFetch('/annonces-plateforme', {
          method: 'POST',
          body: JSON.stringify({
            type: f.type, texte: f.texte.trim(), action: f.action, destinataires: f.destinataires, cible: f.cible,
            communes_ids: f.communes_ids, regions: f.regions,
            fin_le: new Date(f.fin + 'T23:59:59').toISOString(), // jusqu'à la fin du jour choisi
          }),
        });
        this.annonceForm = { type: 'astuce', texte: '', action: 'aucune', destinataires: 'tous', cible: 'toutes', communes_ids: [], regions: [], fin: f.fin };
        this.annonceMsg = 'Annonce publiée.';
        this.annonces = (await boFetch('/annonces-plateforme')).annonces;
      } catch (e) {
        this.annonceMsg = e.message || 'Échec de la publication';
      } finally {
        this.annonceEnCours = false;
      }
    },
    async retirerAnnonce(a) {
      if (!confirm('Retirer cette annonce ? Elle disparaîtra pour tout le monde.')) return;
      try {
        await boFetch('/annonces-plateforme/' + a.id, { method: 'DELETE' });
        this.annonces = this.annonces.filter((x) => x.id !== a.id);
      } catch (e) { this.annonceMsg = e.message || 'Échec'; }
    },
    libelleTypeAnnonce(t) {
      return { astuce: '💡 Le saviez-vous ?', nouveaute: '✨ Nouveauté', info: 'ℹ️ Information', maintenance: '🔧 Maintenance' }[t] || t;
    },
    resumeCibleAnnonce(a) {
      const qui = a.destinataires === 'gestionnaires' ? ' · mairies seulement' : '';
      if (a.cible === 'toutes') return 'Toutes les communes' + qui;
      if (a.cible === 'regions') return a.regions.join(', ') + qui;
      const noms = a.communes_ids.map((id) => this.annoncesCibles.communes.find((cm) => cm.id === id)?.nom || '?');
      return noms.join(', ') + qui;
    },
    async allerFacturationLibre() {
      this.vue = 'facturation_libre';
      this.devisMsg = '';
      try { await this.chargerDevisFactures(null); } catch {}
    },
    async creerDevisLibre() {
      this.devisEnCours = true;
      this.devisMsg = '';
      try {
        await boFetch('/administration/devis', { method: 'POST', body: JSON.stringify(this.nouveauDevisLibre) });
        this.nouveauDevisLibre = { nom_destinataire: '', adresse_destinataire: '', objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: null, validite_jours: 30 };
        await this.chargerDevisFactures(null);
        this.devisMsg = 'Devis créé.';
      } catch (e) {
        this.devisMsg = e.message || 'Échec';
      } finally {
        this.devisEnCours = false;
      }
    },
    // — Bloc « 💶 Abonnement » (2026-11-20) : un seul geste à la fois, quelle que soit la formule —
    // Prix du site : public arrondi à l'euro (comme accueil.html), fondateur −35 % au centime près.
    // null = sur devis (au-delà du seuil des Réglages) ou population inconnue : montant à saisir.
    prixAbonnement(formule, fondatrice) {
      const hab = this.fiche?.commune?.population;
      if (!hab || hab > (Number(this.baremeTarifaire.seuil_devis) || 5000)) return null;
      const brut = formule === 'accompagne' ? this.calculerPrixAccompagne(hab) : this.calculerPrixAutonomie(hab);
      return fondatrice ? Math.round(brut * 0.65 * 100) / 100 : Math.round(brut);
    },
    // Prix fondateur EXACT inscrit dans la convention (ex. 188,50 € pour Fay-les-Étangs et Tourly) :
    // il prime sur le barème. Il vaut pour Autonomie, et pour Accompagné seulement quand la commune
    // y est déjà en fondatrice (services Accompagné offerts en « geste fondateur », article 6).
    // Décidé avec Léandre le 2026-11-20 : si le barème a baissé depuis la signature, la fondatrice
    // paie le plus bas des deux (Fay et Tourly : 162,50 € au lieu de 188,50 € au renouvellement).
    prixConvention(formule) {
      const prix = Number(this.convention?.prix_annuel_fondateur);
      if (!(prix > 0)) return null;
      const c = this.fiche.commune;
      const geste = formule === 'accompagne' && c.forfait === 'Fondateur' && c.formule === 'accompagne';
      if (formule !== 'autonomie' && !geste) return null;
      const bareme = this.prixAbonnement('autonomie', true);
      return bareme !== null ? Math.min(prix, bareme) : prix;
    },
    montantSuggere(formule, fondatrice) {
      return (fondatrice ? this.prixConvention(formule) : null) ?? this.prixAbonnement(formule, fondatrice);
    },
    // Repart de ce que la commune a déjà (renouvellement : même formule, même statut fondateur).
    initAbonnement() {
      const c = this.fiche.commune;
      const formule = ['autonomie', 'accompagne'].includes(c.formule) ? c.formule : 'autonomie';
      const fondatrice = c.forfait === 'Fondateur';
      this.abo = { formule, fondatrice, montant: this.montantSuggere(formule, fondatrice) ?? '', reference: '', enCours: false, msg: '' };
    },
    recalculerAbonnement() {
      this.abo.montant = this.montantSuggere(this.abo.formule, this.abo.fondatrice) ?? '';
    },
    // Devis d'abonnement en cours (créé depuis ce bloc, pas encore facturé ni abandonné).
    devisAbonnement() {
      return this.devisListe.find((d) => d.formule && !d.facture_id && !['refuse', 'expire'].includes(d.statut)) || null;
    },
    factureAPayer() {
      return this.facturesListe.find((f) => !['payee', 'annulee'].includes(f.statut)) || null;
    },
    // 0 devis à créer · 1 bon de commande attendu · 2 à activer · 3 facture à encaisser
    etapeAbonnement() {
      if (this.factureAPayer()) return 3;
      const d = this.devisAbonnement();
      return d ? (d.bon_commande_recu_le ? 2 : 1) : 0;
    },
    estPayante() {
      const f = this.fiche?.commune?.forfait;
      return !!f && f !== 'Gratuit';
    },
    // Fondatrice en formule gratuite (convention non annulée, migration 120) qui ne paie rien : le bloc
    // Abonnement n'a rien à facturer et replie le formulaire de devis.
    gratuiteParConvention() {
      const cv = this.convention;
      return !!cv && cv.statut !== 'annulee' && cv.formule === 'gratuit' && !this.fiche?.commune?.prix_annuel_ttc;
    },
    resumeAbonnement() {
      const c = this.fiche?.commune;
      if (this.gratuiteParConvention()) {
        return 'Commune fondatrice · Gratuit + onglets offerts (convention)'
          + (c.formule && c.formule !== 'gratuit' ? ` · fiche encore en ${this.libelleFormule(c.formule)} : « 🎁 Mettre en service » dans la convention` : '');
      }
      if (!this.estPayante()) return 'Gratuit';
      return [c.forfait === 'Fondateur' ? (c.prix_annuel_ttc ? 'Commune fondatrice' : 'Commune fondatrice, accès offert') : c.forfait,
        c.formule ? this.libelleFormule(c.formule) : '⚠️ formule non enregistrée',
        c.prix_annuel_ttc ? this.euros(Number(c.prix_annuel_ttc)) + ' / an' : null,
        c.prochaine_echeance ? 'échéance le ' + this.formatDate(c.prochaine_echeance) : null].filter(Boolean).join(' · ');
    },
    async actionAbonnement(fn) {
      this.abo.enCours = true;
      this.abo.msg = '';
      try {
        await fn();
        await this.chargerDevisFactures(this.fiche.commune.id);
      } catch (e) {
        this.abo.msg = e.message || 'Échec';
      } finally {
        this.abo.enCours = false;
      }
    },
    creerDevisAbonnement() {
      const a = this.abo, c = this.fiche.commune;
      if (!(Number(a.montant) > 0)) { a.msg = 'Indique le montant annuel.'; return; }
      const libelle = this.libelleFormule(a.formule) + (a.fondatrice ? ', commune fondatrice (−35 % à vie)' : '');
      return this.actionAbonnement(async () => {
        await boFetch('/administration/devis', {
          method: 'POST',
          body: JSON.stringify({
            commune_id: c.id, nom_destinataire: c.nom, objet: 'Abonnement annuel Plateforme-Agora — ' + libelle,
            montant_ht: Number(a.montant), taux_tva: 0, duree_engagement_mois: 12, validite_jours: 30,
            formule: a.formule, fondatrice: a.fondatrice,
          }),
        });
        a.msg = 'Devis créé : ouvre-le, enregistre-le en PDF et envoie-le à la mairie.';
      });
    },
    bonCommandeAbonnement() {
      const d = this.devisAbonnement();
      return this.actionAbonnement(() => boFetch('/administration/devis/' + d.id, {
        method: 'PATCH',
        body: JSON.stringify({ statut: 'accepte', bon_commande_recu_le: new Date().toISOString(), bon_commande_reference: this.abo.reference.trim() || null }),
      }));
    },
    abandonnerDevisAbonnement() {
      const d = this.devisAbonnement();
      if (!confirm(`Abandonner le devis ${d.numero} (marqué « refusé ») ?`)) return;
      return this.actionAbonnement(() => boFetch('/administration/devis/' + d.id, { method: 'PATCH', body: JSON.stringify({ statut: 'refuse' }) }));
    },
    activerAbonnement() {
      const d = this.devisAbonnement();
      const quoi = this.libelleFormule(d.formule) + (d.fondatrice ? ', commune fondatrice' : '');
      if (!confirm(`Activer l'abonnement ${quoi} et émettre la facture de ${this.euros(Number(d.montant_ttc))} ?\n\nTous les onglets s'ouvrent ; formule, prix et échéance sont enregistrés.`)) return;
      return this.actionAbonnement(async () => {
        const r = await boFetch('/administration/communes/' + this.fiche.commune.id + '/activer-abonnement', {
          method: 'POST', body: JSON.stringify({ devis_id: d.id }),
        });
        await this.rafraichirCompteursCommune();
        this.forfaitNom = this.fiche.commune.forfait || '';
        try { this.ongletsCommune = (await boFetch('/administration/communes/' + this.fiche.commune.id + '/onglets')).onglets; } catch {}
        this.abo.msg = 'Abonnement activé, facture ' + r.facture.numero + ' émise : dépose-la sur Chorus Pro.';
      });
    },
    // Chorus Pro puis payée : « payée » avance l'échéance de 12 mois côté serveur.
    marquerFactureAbonnement(statut) {
      const f = this.factureAPayer();
      return this.actionAbonnement(async () => {
        await boFetch('/administration/factures/' + f.id, { method: 'PATCH', body: JSON.stringify({ statut }) });
        if (statut === 'payee') {
          await this.rafraichirCompteursCommune();
          this.initAbonnement();
          this.abo.msg = 'Payée — prochaine échéance le ' + this.formatDate(this.fiche.commune.prochaine_echeance) + '.';
        }
      });
    },
    // Préremplit objet + montant HT à partir d'une formule (Autonomie/Accompagné/Premium) et de
    // la population de la commune — un raccourci de saisie, pas un champ mémorisé sur le devis
    // (contrairement à fiche.commune.formule) : objet/montant_ht restent modifiables ensuite comme
    // avant. taux_tva à 0 par défaut sur ce formulaire (communes) : montant_ht = montant final.
    preremplirDevis() {
      const prix = this.calculerPrixFormule(this.devisFormule, this.fiche.commune.population, this.premiumPremiereAnnee);
      if (prix === null) return;
      this.nouveauDevis.objet = 'Abonnement annuel — ' + this.libelleFormule(this.devisFormule);
      this.nouveauDevis.montant_ht = Math.round(prix);
    },
    async creerDevis() {
      this.devisEnCours = true;
      this.devisMsg = '';
      try {
        await boFetch('/administration/devis', {
          method: 'POST',
          body: JSON.stringify({ ...this.nouveauDevis, commune_id: this.fiche.commune.id, nom_destinataire: this.fiche.commune.nom }),
        });
        this.nouveauDevis = { objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: 12, validite_jours: 30 };
        await this.chargerDevisFactures(this.fiche.commune.id);
        this.devisMsg = 'Devis créé.';
      } catch (e) {
        this.devisMsg = e.message || 'Échec';
      } finally {
        this.devisEnCours = false;
      }
    },
    // Recharge depuis le serveur après le PATCH (au lieu de se fier au seul état local posé par
    // x-model) : sans ça, un échec silencieux du PATCH n'était jamais visible — le statut avait
    // l'air changé à l'écran mais ne persistait pas réellement (constaté le 2026-09-23).
    async changerStatutDevis(d) {
      try {
        await boFetch('/administration/devis/' + d.id, { method: 'PATCH', body: JSON.stringify({ statut: d.statut }) });
        await this.chargerDevisFactures(this.communeIdFacturationActuelle());
      } catch (e) { alert(e.message || 'Échec'); }
    },
    async enregistrerBonCommande(d) {
      const reference = prompt('Référence du bon de commande (optionnel) :') || null;
      try {
        await boFetch('/administration/devis/' + d.id, {
          method: 'PATCH',
          body: JSON.stringify({ bon_commande_recu_le: new Date().toISOString(), bon_commande_reference: reference }),
        });
        await this.chargerDevisFactures(this.communeIdFacturationActuelle());
      } catch (e) { alert(e.message || 'Échec'); }
    },
    async genererFacture(d) {
      if (!confirm(`Générer la facture pour le devis ${d.numero} ?`)) return;
      try {
        await boFetch('/administration/devis/' + d.id + '/facturer', { method: 'POST' });
        await this.chargerDevisFactures(this.communeIdFacturationActuelle());
        this.devisMsg = 'Facture générée.';
      } catch (e) { alert(e.message || 'Échec'); }
    },
    async changerStatutFacture(f) {
      try {
        await boFetch('/administration/factures/' + f.id, { method: 'PATCH', body: JSON.stringify({ statut: f.statut }) });
        if (this.vue === 'toutes_factures') await this.chargerToutesFactures();
        else await this.chargerDevisFactures(this.communeIdFacturationActuelle());
      } catch (e) { alert(e.message || 'Échec'); }
    },
    async rechargerFactures() {
      if (this.vue === 'toutes_factures') await this.chargerToutesFactures();
      else await this.chargerDevisFactures(this.communeIdFacturationActuelle());
    },

    // — Avoirs (2026-11-22, facturation.ts) — une seule fenêtre pour les trois listes de factures
    // et le bloc Abonnement : historique des avoirs de la facture, leur suivi, et un nouvel avoir
    // (tout ce qui reste dû, ou une partie). Un avoir ne se supprime jamais.
    libelleStatutFacture(s) {
      return { emise: 'Émise', deposee_chorus: 'Déposée Chorus Pro', payee: 'Payée', annulee: 'Annulée (avoir)' }[s] || s;
    },
    libelleStatutAvoir(s) {
      return { emis: 'Émis', depose_chorus: 'Déposé Chorus Pro', rembourse: 'Remboursé' }[s] || s;
    },
    resteFacture(f) {
      return f.reste_ttc ?? Number(f.montant_ttc);
    },
    MOTIFS_AVOIR: ['Facture émise par erreur', 'Erreur de montant', 'Geste commercial', 'Résiliation ou prestation non réalisée'],
    ouvrirAvoirs(f) {
      this.avoirFenetre = { facture: f, partiel: false, montant: '', motifChoix: '', motifLibre: '', reculer: !!f.payee_le, enCours: false, msg: '', dernier: null };
    },
    fermerAvoirs() {
      this.avoirFenetre = null;
    },
    motifAvoir() {
      const a = this.avoirFenetre;
      const libre = a.motifLibre.trim();
      return a.motifChoix && a.motifChoix !== 'autre' ? [a.motifChoix, libre].filter(Boolean).join(' — ') : libre;
    },
    // Après une action : recharge la liste affichée et remet à jour la facture de la fenêtre.
    async apresActionAvoir(f) {
      await this.rechargerFactures();
      if (this.fiche?.commune && f.commune_id === this.fiche.commune.id) {
        await this.rafraichirCompteursCommune();
        this.initAbonnement();
      }
      return [...this.facturesListe, ...this.toutesFacturesListe].find((x) => x.id === f.id) || f;
    },
    async emettreAvoir() {
      const a = this.avoirFenetre, f = a.facture;
      const motif = this.motifAvoir();
      if (motif.length < 3) { a.msg = 'Indique le motif de l\'avoir.'; return; }
      const reste = this.resteFacture(f);
      const montant = a.partiel ? Math.round(Number(String(a.montant).replace(',', '.')) * 100) / 100 : reste;
      if (!(montant > 0)) { a.msg = 'Indique le montant de l\'avoir.'; return; }
      if (montant > reste) { a.msg = 'L\'avoir ne peut pas dépasser ce qui reste de la facture : ' + this.euros(reste) + '.'; return; }
      const annule = montant === reste;
      if (!confirm(`Émettre un avoir de ${this.euros(montant)} sur la facture ${f.numero}${annule ? ' ? Elle sera annulée.' : ' ?'}\n\nMotif : ${motif}\n\nUn avoir ne se supprime pas.`)) return;
      a.enCours = true; a.msg = '';
      try {
        const r = await boFetch('/administration/factures/' + f.id + '/avoirs', {
          method: 'POST',
          body: JSON.stringify({ motif, ...(a.partiel ? { montant_ttc: montant } : {}), reculer_echeance: annule && !!f.payee_le && !!a.reculer }),
        });
        const maj = await this.apresActionAvoir(f);
        this.avoirFenetre = {
          facture: maj, partiel: false, montant: '', motifChoix: '', motifLibre: '', reculer: !!maj.payee_le, enCours: false, dernier: r.avoir,
          msg: `Avoir ${r.avoir.numero} émis${r.facture_annulee ? ', facture annulée' : ''}${r.echeance_reculee ? ', échéance de la commune reculée' : ''}. Ouvre son PDF pour l'enregistrer${f.statut === 'deposee_chorus' || f.deposee_chorus_le ? ' et le déposer sur Chorus Pro' : ''}.`,
        };
      } catch (e) {
        a.msg = e.message || 'Échec';
        a.enCours = false;
      }
    },
    async changerStatutAvoir(av, statut) {
      const a = this.avoirFenetre;
      try {
        await boFetch('/administration/avoirs/' + av.id, { method: 'PATCH', body: JSON.stringify({ statut }) });
        if (a) a.facture = await this.apresActionAvoir(a.facture);
      } catch (e) {
        if (a) a.msg = e.message || 'Échec'; else alert(e.message || 'Échec');
      }
    },

    // — Toutes les factures (vue d'ensemble communes + libres) —
    async chargerToutesFactures() {
      this.toutesFacturesListe = (await boFetch('/administration/factures')).factures;
    },
    async allerToutesFactures() {
      this.vue = 'toutes_factures';
      this.erreurChargement = '';
      try { await this.chargerToutesFactures(); } catch (e) { this.erreurChargement = e.message || 'Erreur de chargement des factures'; }
    },
    statsToutesFactures() {
      const aujourdhui = new Date().toISOString().slice(0, 10);
      const stats = { totalTtc: 0, encaisseTtc: 0, enAttenteTtc: 0, enRetardTtc: 0, enRetardNb: 0 };
      // Montants nets des avoirs : une facture annulée ne compte plus, un avoir partiel réduit
      // le facturé, l'encaissé (il est remboursé) ou ce qui reste à payer.
      for (const f of this.toutesFacturesListe) {
        if (f.statut === 'annulee') continue;
        const net = this.resteFacture(f);
        stats.totalTtc += net;
        if (f.statut === 'payee') {
          stats.encaisseTtc += net;
        } else {
          stats.enAttenteTtc += net;
          if (f.date_echeance && f.date_echeance < aujourdhui) {
            stats.enRetardTtc += net;
            stats.enRetardNb += 1;
          }
        }
      }
      for (const k of ['totalTtc', 'encaisseTtc', 'enAttenteTtc', 'enRetardTtc']) stats[k] = Math.round(stats[k] * 100) / 100;
      return stats;
    },
    // Rouge si en retard ET pas encore payée — une facture payée avec une échéance passée n'a
    // rien d'anormal (réglée après le délai, ou le jour même).
    classeEcheanceFacture(f) {
      if (['payee', 'annulee'].includes(f.statut) || !f.date_echeance) return '';
      return this.classeEcheance(f.date_echeance);
    },
    trierParFacture(cle) {
      if (this.triFactures.cle === cle) {
        this.triFactures.sens = this.triFactures.sens === 'asc' ? 'desc' : 'asc';
      } else {
        this.triFactures = { cle, sens: 'asc' };
      }
    },
    flecheTriFacture(cle) {
      if (this.triFactures.cle !== cle) return '';
      return this.triFactures.sens === 'asc' ? ' ▲' : ' ▼';
    },
    facturesFiltreesTriees() {
      const recherche = this.filtreFactureRecherche.trim().toLowerCase();
      let liste = this.toutesFacturesListe.filter((f) => {
        if (this.filtreFactureStatut && f.statut !== this.filtreFactureStatut) return false;
        if (recherche && !(f.nom_destinataire.toLowerCase().includes(recherche) || f.objet.toLowerCase().includes(recherche) || f.numero.toLowerCase().includes(recherche))) return false;
        return true;
      });
      const { cle, sens } = this.triFactures;
      if (cle) {
        liste = [...liste].sort((a, b) => {
          let va = a[cle], vb = b[cle];
          const videA = va === null || va === undefined || va === '';
          const videB = vb === null || vb === undefined || vb === '';
          if (videA && videB) return 0;
          if (videA) return 1;
          if (videB) return -1;
          if (typeof va === 'string') va = va.toLowerCase();
          if (typeof vb === 'string') vb = vb.toLowerCase();
          const cmp = va < vb ? -1 : va > vb ? 1 : 0;
          return sens === 'asc' ? cmp : -cmp;
        });
      }
      return liste;
    },
    urlExportFactures() {
      return '/api/backoffice/administration/factures-export.csv';
    },

    // — Gestion des utilisateurs d'une commune —
    libelleRole(r) {
      return { citoyen: 'Citoyen', admin: 'Admin', elu: 'Élu', maire: 'Maire', superadmin: 'Superadmin' }[r] || r;
    },

    async ouvrirUtilisateurs() {
      this.retourUtilisateur = 'commune';
      this.communeActiveId = this.fiche.commune.id;
      this.communeActiveNom = this.fiche.commune.nom;
      this.vue = 'utilisateurs';
      this.pageUtilisateurs = 1;
      this.formUtilisateurOuvert = false;
      this.msgUtilisateurs = '';
      await this.chargerUtilisateurs();
    },

    async chargerUtilisateurs() {
      this.erreurChargement = '';
      const params = new URLSearchParams();
      if (this.filtreUtilisateurRole) params.set('role', this.filtreUtilisateurRole);
      if (this.filtreUtilisateurRecherche) params.set('recherche', this.filtreUtilisateurRecherche);
      params.set('page', this.pageUtilisateurs);
      try {
        const r = await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs?' + params);
        this.utilisateurs = r.utilisateurs;
        this.totalUtilisateurs = r.total;
        this.tailleUtilisateurs = r.taille;
      } catch (e) {
        this.erreurChargement = e.message || 'Erreur de chargement des utilisateurs';
      }
    },

    appliquerFiltresUtilisateurs() {
      this.pageUtilisateurs = 1;
      this.chargerUtilisateurs();
    },
    nbPagesUtilisateurs() {
      return Math.max(1, Math.ceil(this.totalUtilisateurs / this.tailleUtilisateurs));
    },
    allerPageUtilisateurs(delta) {
      const cible = Math.min(this.nbPagesUtilisateurs(), Math.max(1, this.pageUtilisateurs + delta));
      if (cible === this.pageUtilisateurs) return;
      this.pageUtilisateurs = cible;
      this.chargerUtilisateurs();
    },

    basculerFormUtilisateur() {
      this.formUtilisateurOuvert = !this.formUtilisateurOuvert;
      this.nouvelUtilisateur = { nom: '', prenom: '', email: '', role: 'citoyen', password: '' };
      this.msgUtilisateurs = '';
    },

    async creerUtilisateur() {
      this.utilisateurEnCours = true;
      this.msgUtilisateurs = '';
      try {
        await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs', {
          method: 'POST', body: JSON.stringify(this.nouvelUtilisateur),
        });
        this.formUtilisateurOuvert = false;
        await this.chargerUtilisateurs();
        await this.rafraichirCompteursCommune();
      } catch (e) {
        this.msgUtilisateurs = e.message || 'Création impossible';
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    ouvrirUtilisateur(u) {
      this.utilisateurEdite = { ...u };
      this.resetMdpResultat = '';
      this.msgUtilisateurs = '';
      this.msgAccesUtilisateur = '';
      this.lienCommuneIds = [];
      this.lienRole = '';
      this.msgLienCompte = '';
      this.vue = 'utilisateur';
      this.chargerComptesLies();
    },

    async chargerComptesLies() {
      try {
        const r = await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id + '/lies');
        this.comptesLies = r.comptes;
      } catch { this.comptesLies = []; }
    },

    // Même email que le compte d'origine, sur chaque commune choisie — jamais redemandé.
    // Si le compte n'y existe pas encore, le serveur le crée à la volée (identité copiée, mot
    // de passe aléatoire jamais utilisé). Une commune à la fois côté serveur, mais la sélection
    // multiple ici permet d'en relier plusieurs en un seul clic.
    async lierCompte() {
      // Confirmation explicite : la sélection multiple + la création silencieuse de comptes ont
      // déjà produit 3 comptes admin pour une habitante (2026-10-12).
      if (!this.lienRole) return;
      const noms = this.lienCommuneIds.map((id) => this.communes.find((c) => c.id === id)?.nom || '?');
      const gestion = ['admin', 'elu', 'maire'].includes(this.lienRole);
      const message = 'Relier ' + this.utilisateurEdite.email + ' à ' + noms.length + ' commune(s) :\n• ' + noms.join('\n• ')
        + '\n\nSur chaque commune où cet email n\'a pas encore de compte, un compte « ' + this.libelleRole(this.lienRole).toUpperCase() + ' » sera CRÉÉ.'
        + (gestion ? '\n\n⚠ Ce rôle donne des droits de gestion (publier, modifier, supprimer du contenu).' : '')
        + '\n\nCet outil sert uniquement aux personnes qui administrent plusieurs communes (ex. secrétaire mutualisée). Confirmer ?';
      if (!confirm(message)) return;
      this.utilisateurEnCours = true;
      this.msgLienCompte = '';
      let creees = 0, liees = 0;
      const echecs = [];
      try {
        for (const communeId of this.lienCommuneIds) {
          try {
            const r = await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id + '/lier', {
              method: 'POST', body: JSON.stringify({ autre_commune_id: communeId, autre_role: this.lienRole }),
            });
            if (r.compte_cree) creees++; else liees++;
          } catch (e) {
            echecs.push(this.communes.find((c) => c.id === communeId)?.nom + ' (' + (e.message || 'échec') + ')');
          }
        }
        const parties = [];
        if (creees) parties.push(creees + ' compte(s) créé(s) et lié(s)');
        if (liees) parties.push(liees + ' compte(s) existant(s) lié(s)');
        if (echecs.length) parties.push('échec : ' + echecs.join(', '));
        this.msgLienCompte = parties.join(' — ') || 'Rien à faire.';
        this.lienCommuneIds = [];
        this.lienRole = '';
        await this.chargerComptesLies();
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    async delierCompte(cl) {
      if (!confirm('Délier ce compte ? La bascule sans mot de passe ne sera plus possible entre les deux.')) return;
      this.utilisateurEnCours = true;
      try {
        await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + cl.user_id + '/lier', { method: 'DELETE' });
        // Délier ne supprime pas le compte : il garde ses droits sur l'autre commune. On propose
        // de le supprimer dans la foulée (cas d'un compte créé par erreur).
        if (confirm('Délié. Le compte de ' + cl.commune_nom + ' (' + this.libelleRole(cl.role) + ') existe toujours et garde ses droits.\n\nLe supprimer aussi ? (anonymisation, irréversible)')) {
          await boFetch('/administration/communes/' + cl.commune_id + '/utilisateurs/' + cl.user_id, { method: 'DELETE' });
          this.msgLienCompte = 'Compte de ' + cl.commune_nom + ' délié et supprimé.';
        }
        await this.chargerComptesLies();
      } catch (e) {
        this.msgLienCompte = e.message || 'Échec';
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    async enregistrerUtilisateur() {
      this.utilisateurEnCours = true;
      this.msgUtilisateurs = '';
      try {
        await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id, {
          method: 'PATCH',
          body: JSON.stringify({
            nom: this.utilisateurEdite.nom, prenom: this.utilisateurEdite.prenom,
            email: this.utilisateurEdite.email, role: this.utilisateurEdite.role,
          }),
        });
        this.msgUtilisateurs = 'Enregistré.';
        await this.chargerUtilisateurs();
        await this.rafraichirCompteursCommune();
      } catch (e) {
        this.msgUtilisateurs = e.message || 'Échec';
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    // L'enregistrement se fait bien côté serveur, mais rien ne rafraîchissait jusqu'ici la fiche
    // ni le tableau "Communes clientes" affichés à l'écran (chargés une fois à l'ouverture) :
    // après un changement de rôle, statut, forfait ou abonnement, l'ancienne valeur restait
    // visible partout — au point de ressembler à un enregistrement qui a échoué (compteurs de
    // rôles : constaté le 2026-08-19 ; généralisé au statut/forfait/abonnement le 2026-09-23,
    // même symptôme repéré sur "Ne plus contacter" côté prospects). Recharge fiche.commune en
    // entier depuis le serveur (vérité serveur plutôt que mémoriser l'ancienne valeur pour un
    // rollback manuel) et resynchronise les mêmes champs dans la liste, sans re-fetch coûteux de
    // la liste complète des ~5000 communes.
    async rafraichirCompteursCommune() {
      try {
        this.fiche = await boFetch('/administration/communes/' + this.communeActiveId);
        // Une formule ou un forfait qui vient de changer coche/décoche des étapes de démarrage.
        boFetch('/suivi/communes/' + this.communeActiveId + '/demarrage').then((d) => { this.demarrage = d; }).catch(() => {});
        const parRole = this.fiche.citoyens.par_role || {};
        const c = this.communes.find((x) => x.id === this.communeActiveId);
        if (c) {
          c.nb_citoyens = this.fiche.citoyens.total; // citoyen + admin + elu, déjà calculé côté serveur
          c.nb_admin = parRole.admin ?? 0;
          c.nb_elu = parRole.elu ?? 0;
          c.statut_client = this.fiche.commune.statut_client;
          c.forfait = this.fiche.commune.forfait;
          c.quota_go = this.fiche.commune.quota_go;
          c.prochaine_echeance = this.fiche.commune.prochaine_echeance;
        }
      } catch { /* purement cosmétique : ne doit jamais bloquer le retour à l'utilisateur */ }
    },

    async reinitialiserMdpUtilisateur() {
      if (!confirm('Régénérer un mot de passe temporaire pour ce compte ?')) return;
      this.utilisateurEnCours = true;
      this.resetMdpResultat = '';
      try {
        const r = await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id + '/reinitialiser-mdp', { method: 'POST' });
        this.resetMdpResultat = r.email + ' : ' + r.mot_de_passe;
      } catch (e) {
        this.msgUtilisateurs = e.message || 'Échec';
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    async supprimerUtilisateur() {
      if (!confirm('Supprimer (anonymiser) ce compte ? Cette action est irréversible.')) return;
      this.utilisateurEnCours = true;
      try {
        await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id, { method: 'DELETE' });
        await this.retourListeUtilisateurs();
        await this.rafraichirCompteursCommune();
      } catch (e) {
        this.msgUtilisateurs = e.message || 'Échec';
      } finally {
        this.utilisateurEnCours = false;
      }
    },
    // Retour depuis la fiche d'un utilisateur vers la liste d'où elle a été ouverte.
    async retourListeUtilisateurs() {
      if (this.retourUtilisateur === 'global') {
        this.vue = 'utilisateurs_global';
        await this.chargerUtilisateursGlobal();
      } else {
        this.vue = 'utilisateurs';
        await this.chargerUtilisateurs();
      }
    },

    // — Configurer la commune (fiche commune) : mêmes réglages que l'onglet « Ma commune » de
    // l'application, via PATCH /administration/communes/:id/configuration et POST .../logo.
    async enregistrerConfigurationCommune() {
      const cm = this.fiche?.commune;
      if (!cm) return;
      this.configCommuneEnCours = true;
      this.configCommuneMsg = '';
      try {
        await boFetch('/administration/communes/' + cm.id + '/configuration', {
          method: 'PATCH',
          body: JSON.stringify({
            couleur_theme: cm.couleur_theme || '#2C5F6E',
            couleur_accent: cm.couleur_accent || '#E2C97E',
            horaires_ouverture: cm.horaires_ouverture ?? '',
            permanences: cm.permanences ?? '',
            telephone_mairie: cm.telephone_mairie ?? '',
            email_mairie: cm.email_mairie ?? '',
          }),
        });
        this.configCommuneMsg = 'Enregistré.';
      } catch (e) {
        this.configCommuneMsg = e.message || 'Échec';
      } finally {
        this.configCommuneEnCours = false;
      }
    },
    async envoyerLogoCommune(evenement) {
      const fichier = evenement.target.files[0];
      const cm = this.fiche?.commune;
      if (!fichier || !cm) return;
      if (fichier.size > 4 * 1024 * 1024) { this.configCommuneMsg = 'Image trop lourde (4 Mo max).'; evenement.target.value = ''; return; }
      this.configCommuneEnCours = true;
      this.configCommuneMsg = 'Envoi du logo…';
      try {
        const r = await boFetch('/administration/communes/' + cm.id + '/logo', {
          method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
        });
        cm.logo_url = r.logo_url;
        this.configCommuneMsg = 'Logo mis à jour.';
      } catch (e) {
        this.configCommuneMsg = e.message || 'Échec de l\'envoi';
      } finally {
        this.configCommuneEnCours = false;
        evenement.target.value = '';
      }
    },

    // — Onglet « Avis » : avis déposés depuis l'application, toutes communes —
    async allerAvis() {
      this.vue = 'avis';
      this.pageAvisGlobal = 1;
      await this.chargerAvis();
    },
    async chargerAvis() {
      this.erreurChargement = '';
      const f = this.filtresAvis;
      const params = new URLSearchParams({ page: this.pageAvisGlobal });
      if (f.commune_id) params.set('commune_id', f.commune_id);
      if (f.note) params.set('note', f.note);
      if (f.commentaire) params.set('commentaire', '1');
      try {
        const r = await boFetch('/administration/avis?' + params);
        this.avisGlobal = r.avis;
        this.totalAvisGlobal = r.total;
        this.statsAvis = r.stats;
      } catch (e) {
        this.erreurChargement = e.message || 'Erreur de chargement des avis';
      }
    },
    appliquerFiltresAvis() {
      this.pageAvisGlobal = 1;
      this.chargerAvis();
    },
    nbPagesAvis() {
      return Math.max(1, Math.ceil(this.totalAvisGlobal / 100));
    },
    allerPageAvis(delta) {
      const cible = Math.min(this.nbPagesAvis(), Math.max(1, this.pageAvisGlobal + delta));
      if (cible === this.pageAvisGlobal) return;
      this.pageAvisGlobal = cible;
      this.chargerAvis();
    },
    // Ouvre la fiche de l'auteur (mêmes règles que l'onglet Utilisateurs : superadmin et comptes
    // anonymisés en lecture seule, voir ouvrirUtilisateurGlobal).
    ouvrirAuteurAvis(a) {
      if (!a.auteur) return;
      this.ouvrirUtilisateurGlobal({ ...a.auteur, commune_id: a.commune_id, commune_nom: a.commune_nom });
    },
    auteurAvisCliquable(a) {
      return a.auteur && a.auteur.role !== 'superadmin' && !a.auteur.compte_supprime_le;
    },
    pctNote(n) {
      const t = this.statsAvis?.total || 0;
      return t ? Math.round(((this.statsAvis.repartition[n] || 0) / t) * 100) : 0;
    },

    // — Onglet « Utilisateurs » : tous les comptes, toutes communes confondues —
    async allerUtilisateursGlobal() {
      this.vue = 'utilisateurs_global';
      this.pageUtilisateursGlobal = 1;
      await this.chargerUtilisateursGlobal();
    },
    async chargerUtilisateursGlobal() {
      this.erreurChargement = '';
      const f = this.filtresUtilisateursGlobal;
      const params = new URLSearchParams({ statut: f.statut, tri: f.tri, sens: f.sens, page: this.pageUtilisateursGlobal });
      if (f.recherche) params.set('recherche', f.recherche);
      if (f.commune_id) params.set('commune_id', f.commune_id);
      if (f.role) params.set('role', f.role);
      if (f.techniques) params.set('techniques', '1');
      try {
        const r = await boFetch('/administration/utilisateurs?' + params);
        this.utilisateursGlobal = r.utilisateurs;
        this.totalUtilisateursGlobal = r.total;
        this.statsUtilisateurs = r.stats;
      } catch (e) {
        this.erreurChargement = e.message || 'Erreur de chargement des utilisateurs';
      }
    },
    appliquerFiltresUtilisateursGlobal() {
      this.pageUtilisateursGlobal = 1;
      this.chargerUtilisateursGlobal();
    },
    // Clic sur un en-tête : trie par cette colonne ; second clic = sens inverse. Dates : plus
    // récent d'abord au premier clic ; texte : ordre alphabétique.
    trierUtilisateursGlobal(colonne) {
      const f = this.filtresUtilisateursGlobal;
      if (f.tri === colonne) f.sens = f.sens === 'asc' ? 'desc' : 'asc';
      else { f.tri = colonne; f.sens = ['inscription', 'connexion'].includes(colonne) ? 'desc' : 'asc'; }
      this.appliquerFiltresUtilisateursGlobal();
    },
    flecheTriUtilisateurs(colonne) {
      const f = this.filtresUtilisateursGlobal;
      return f.tri === colonne ? (f.sens === 'asc' ? ' ▲' : ' ▼') : '';
    },
    nbPagesUtilisateursGlobal() {
      return Math.max(1, Math.ceil(this.totalUtilisateursGlobal / this.tailleUtilisateurs));
    },
    allerPageUtilisateursGlobal(delta) {
      const cible = Math.min(this.nbPagesUtilisateursGlobal(), Math.max(1, this.pageUtilisateursGlobal + delta));
      if (cible === this.pageUtilisateursGlobal) return;
      this.pageUtilisateursGlobal = cible;
      this.chargerUtilisateursGlobal();
    },
    // Communes proposées dans le filtre : seulement celles qui ont des inscrits (la table compte
    // des milliers de prospects).
    communesAvecInscrits() {
      return this.communes.filter((c) => c.nb_citoyens > 0).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    },
    // Ouvre la fiche existante (modifier, mot de passe, comptes liés, bloquer, anonymiser) dans
    // le contexte de la commune du compte. Superadmin et comptes anonymisés : lecture seule.
    ouvrirUtilisateurGlobal(u) {
      if (u.role === 'superadmin' || u.compte_supprime_le) return;
      this.retourUtilisateur = 'global';
      this.communeActiveId = u.commune_id;
      this.communeActiveNom = u.commune_nom;
      this.ouvrirUtilisateur(u);
    },

    async envoyerLienConnexionUtilisateur() {
      if (!confirm('Envoyer un lien de connexion (valable 24 h) à ' + this.utilisateurEdite.email + ' ?\n\nLe lien part uniquement dans sa boîte mail : tu ne le verras pas.')) return;
      this.utilisateurEnCours = true;
      this.msgUtilisateurs = '';
      try {
        const r = await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id + '/envoyer-lien-connexion', { method: 'POST' });
        this.msgAccesUtilisateur = 'Lien envoyé à ' + r.email + '.';
      } catch (e) {
        this.msgAccesUtilisateur = e.message || 'Échec de l\'envoi';
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    async bloquerUtilisateur() {
      const motif = prompt('Bloquer ' + this.utilisateurEdite.email + ' ?\n\nIl ne pourra plus se connecter et ses sessions seront coupées (sous 15 min au plus). Réversible.\n\nMotif (facultatif, visible du staff uniquement) :', '');
      if (motif === null) return;
      this.utilisateurEnCours = true;
      try {
        await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id + '/bloquer', {
          method: 'POST', body: JSON.stringify(motif.trim() ? { motif: motif.trim() } : {}),
        });
        this.utilisateurEdite.bloque_le = new Date().toISOString();
        this.utilisateurEdite.bloque_motif = motif.trim() || null;
        this.msgAccesUtilisateur = 'Compte bloqué.';
      } catch (e) {
        this.msgAccesUtilisateur = e.message || 'Échec';
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    async debloquerUtilisateur() {
      if (!confirm('Débloquer ' + this.utilisateurEdite.email + ' ? Il pourra de nouveau se connecter.')) return;
      this.utilisateurEnCours = true;
      try {
        await boFetch('/administration/communes/' + this.communeActiveId + '/utilisateurs/' + this.utilisateurEdite.id + '/debloquer', { method: 'POST' });
        this.utilisateurEdite.bloque_le = null;
        this.utilisateurEdite.bloque_motif = null;
        this.msgAccesUtilisateur = 'Compte débloqué.';
      } catch (e) {
        this.msgAccesUtilisateur = e.message || 'Échec';
      } finally {
        this.utilisateurEnCours = false;
      }
    },

    pctPop(n) {
      const p = this.frequentation && this.frequentation.population;
      return p ? ` (${Math.round((n / p) * 100)} %)` : '';
    },
    maxFreq() {
      if (!this.frequentation || !this.frequentation.serie.length) return 1;
      return Math.max(1, ...this.frequentation.serie.map((s) => s.count));
    },
    relanceEnRetard(p) {
      if (!p.prochaine_relance_le || p.statut === 'gagne' || p.statut === 'perdu' || p.statut === 'ne_plus_contacter') return false;
      return p.prochaine_relance_le <= new Date().toISOString().slice(0, 10);
    },
    perduRelanceDue(p) {
      return !!p.prochaine_relance_le && p.prochaine_relance_le <= new Date().toISOString().slice(0, 10);
    },
  };
}
