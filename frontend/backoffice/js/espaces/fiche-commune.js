// frontend/backoffice/js/espaces/fiche-commune.js — Fiche commune (onglets Ensemble, Échanges, Configuration) : ouverture, forfait, onglets, accès, documents, logo.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceFiche() {
  return {
    // ── État ──
    fiche: null,
    frequentation: null,
    rapport: null,
    rapportDebut: '',
    rapportFin: '',
    rapportEnCours: false,
    rapportMsg: '',
    doublons: [],
    rgpd: null,
    exportDonneesEnCours: '',  // 'zip' | 'json' pendant la préparation de la restitution
    exportDonneesMsg: '',
    qrCommune: '',
    activiteCommune: [],       // flux borné à la commune ouverte, pour le tiroir de la fiche
    configCommuneEnCours: false,
    configCommuneMsg: '',
    referentEnCours: false,
    referentMsg: '',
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
    // Valeurs du forfait lues partout (CA, anomalies, santé) : même liste que FORFAITS côté Worker.
    FORFAITS: ['Gratuit', 'Version complète', 'Fondateur'],
    // Coché par défaut : une commune qui passe en Premium le fait pour la 1re fois la plupart du
    // temps (création de la chasse au trésor) — à décocher à la main pour un renouvellement.
    premiumPremiereAnnee: true,
    // — Convention « Commune fondatrice » de la fiche ouverte — voir creerConvention()
    convention: null,
    conventionNumerosPris: [],
    typesInteraction: ['note', 'appel', 'email', 'courrier', 'rdv'],
    demarrage: null, // liste de démarrage de la commune ouverte (fiche) — même source
    // Onglet de la fiche d'une commune cliente (étape 2 du remaniement) : ensemble, echanges,
    // dossier, utilisateurs, configuration. Une fiche de simple prospect n'a pas d'onglets.
    ongletFiche: 'ensemble',
    documents: [],
    typesDocuments: {},
    docForm: { type: 'convention', libelle: '', signe_le: '' },
    docEnCours: false,
    docMsg: '',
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
    prospect: null,
    fermeture: { ouvert: false, dateRetour: '', enCours: false },
    // Brouillon Outlook (.eml) — voir preparerBrouillonOutlook()
    outlook: { ouvert: false, modele: 'presentation', modeleLibre: '', objet: '', message: '', inclureCarte: true,
      docs: { mairie: true, partage: false, stickers: false }, enCours: false, msg: '' },
    // Pièces jointes du brouillon Outlook (2026-12-03, demandé par Léandre) : les deux affiches et les
    // stickers à 1 par page ; même liste que DOCUMENTS_PDF côté Worker (documents-pdf.ts).
    DOCUMENTS_OUTLOOK: [['mairie', '🪧 Affiche mairie'], ['partage', '📣 Affiche à partager'], ['stickers', '🏷 Stickers (1 par page)']],
    // Résultat d'un appel téléphonique — voir POST /prospects/:id/resultat-appel.
    appel: { resultat: '', date: '', heure: '', note: '', enCours: false, msg: '' },
    carteVisiteHtml: null,

    // ── Fonctions ──
    // Nature de la commune pour l'en-tête de fiche et la liste : espace ouvert par les habitants,
    // espace officiel encore gratuit, ou vraie cliente (forfait payant / Fondateur).
    libelleNatureCommune(commune) {
      if (!commune) return '';
      if (!commune.espace_officiel) return 'Espace citoyen';
      return commune.forfait && commune.forfait !== 'Gratuit' ? 'Commune cliente' : 'Espace officiel · gratuit';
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
          // Rien de la commune précédente ne doit rester affiché pendant le chargement de celle-ci.
          Object.assign(this, {
            demarrage: null, ongletsCommune: [], onboardingDrip: null, documents: [], devisListe: [], facturesListe: [],
            conventionNumerosPris: [], conventionOngletsGratuits: [], devisMsg: '',
            nouveauDevis: { objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: null, validite_jours: 30 },
          });
          // Fiable dès l'ouverture de la fiche : rafraichirCompteursCommune() (statut, forfait,
          // abonnement...) en dépend, et chaque réponse tardive est ignorée si on a changé de fiche.
          this.communeActiveId = communeId;
          this.fiche = await boFetch('/administration/communes/' + communeId);
          this.normaliserFicheCommune();
          this.forfaitNom = this.fiche.commune.forfait || '';
          this.forfaitQuota = this.fiche.commune.quota_go ?? '';
          this.premiumPremiereAnnee = true;
          this.initAbonnement();
          this.qrCommune = this.genererQr(location.origin + '/' + this.fiche.commune.slug + '/');
          // La fiche s'affiche tout de suite ; le reste arrive en parallèle (avant le 2026-12-03 :
          // une quinzaine de requêtes l'une après l'autre, écran vide jusqu'à la dernière).
          this.chargement = false;
          await this.chargerAnnexesFiche(communeId);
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
    // Valeurs par défaut des <select> (statut, formule) : aussi après chaque rechargement de la fiche.
    normaliserFicheCommune() {
      const c = this.fiche?.commune;
      if (!c) return;
      if (!c.statut_client) c.statut_client = 'active';
      if (!c.formule) c.formule = '';
    },
    // Tout ce qui complète la fiche, en parallèle ; une réponse qui arrive après un changement de
    // fiche est ignorée (sinon les données d'une commune pouvaient s'afficher sur une autre).
    async chargerAnnexesFiche(communeId) {
      const actuelle = () => this.communeActiveId === communeId && this.vue === 'fiche_unifiee';
      const charger = (chemin, appliquer, siEchec) => boFetch(chemin)
        .then((r) => { if (actuelle()) appliquer(r); })
        .catch(() => { if (actuelle() && siEchec) siEchec(); });
      const base = '/administration/communes/' + communeId;
      await Promise.all([
        charger('/suivi/communes/' + communeId + '/demarrage', (d) => { this.demarrage = d; }),
        this.chargerDocuments(communeId),
        charger(base + '/frequentation', (r) => { this.frequentation = r; }),
        charger(base + '/doublons', (r) => { this.doublons = r.doublons; }),
        charger('/administration/activite?commune_id=' + communeId + '&depuis=90', (r) => { this.activiteCommune = r.evenements; }),
        charger(base + '/rgpd', (r) => { this.rgpd = r; }),
        charger('/conventions/commune/' + communeId, (rc) => {
          this.convention = this.conventionPourFormulaire(rc.convention);
          this.conventionNumerosPris = rc.numeros_pris;
          this.conventionOngletsGratuits = rc.onglets_gratuits || [];
          // Le prix fondateur de la convention (ex. 188,50 €) prime sur le barème : recalcul une fois chargée.
          this.initAbonnement();
        }, () => { this.convention = null; }),
        this.chargerDevisFactures(communeId).catch(() => {}),
        charger(base + '/onglets', (r) => { this.ongletsCommune = r.onglets; }),
        charger('/administration/onboarding-drip/communes/' + communeId, (r) => { this.onboardingDrip = r; }, () => { this.onboardingDrip = null; }),
        // Entré par la commune (pas par le prospect) : retrouve le prospect lié s'il existe, pour
        // afficher aussi la section Prospection sur la même fiche.
        this.prospect ? null : boFetch(base + '/historique-prospection')
          .then((hp) => (hp.prospect ? boFetch('/prospection/prospects/' + hp.prospect.id) : null))
          .then((dp) => { if (dp && actuelle() && !this.prospect) { this.prospect = dp.prospect; this.interactions = dp.interactions; } })
          .catch(() => {}),
      ]);
      if (this.prospect && actuelle()) {
        await charger('/prospection/prospects/' + this.prospect.id + '/carte-visite', (r) => { this.carteVisiteHtml = r.html; });
      }
    },

    // Statut client : « Suspendue » ou « Résiliée » ferme l'application à TOUS les habitants
    // (middleware/tenant.ts) — jamais sur un simple clic dans la liste (2026-12-03). Le <select> n'est
    // pas lié en x-model : on n'affiche la nouvelle valeur qu'une fois confirmée et enregistrée.
    async changerStatutClient(evenement) {
      const commune = this.fiche.commune;
      const nouveau = evenement.target.value;
      const avant = commune.statut_client;
      if (nouveau === avant) return;
      const message = nouveau === 'active'
        ? `Réactiver ${commune.nom} ? L'application rouvre pour tous ses habitants.`
        : `${nouveau === 'suspendue' ? 'Suspendre' : 'Résilier'} ${commune.nom} ?\n\nL'application sera FERMÉE pour tous ses habitants (message « service suspendu »)`
          + (nouveau === 'resiliee' ? ', et la résiliation comptera dans le churn si la commune payait.' : '.');
      if (!confirm(message)) { evenement.target.value = avant; return; }
      try {
        await boFetch('/administration/communes/' + commune.id + '/statut', {
          method: 'PATCH', body: JSON.stringify({ statut_client: nouveau }),
        });
      } catch (e) {
        alert(e.message || 'Mise à jour impossible');
      } finally {
        await this.rafraichirCompteursCommune();
        evenement.target.value = this.fiche.commune.statut_client;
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

    // Liste du menu « Forfait » : les valeurs connues, plus l'ancienne valeur d'une commune qui en a une autre.
    forfaitsProposes() {
      const actuel = this.fiche?.commune?.forfait;
      return actuel && !this.FORFAITS.includes(actuel) ? [...this.FORFAITS, actuel] : this.FORFAITS;
    },
    async enregistrerForfait() {
      if (!confirm('Changer le forfait à la main, sans toucher aux modules ? Pour un vrai changement d’offre, utiliser plutôt les préréglages au-dessus (ou « 💶 Abonnement » dans le Dossier).')) return;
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
        if (r.departement) this.fiche.commune.departement = r.departement;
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
    pctRgpd(n) {
      const p = this.rgpd && this.rgpd.nb_citoyens;
      return p ? ` (${Math.round((n / p) * 100)} %)` : '';
    },
    // Restitution des données (backoffice/export-commune.ts). Par fetch et non par simple lien : la
    // session (15 min) est renouvelée si besoin, et une erreur s'affiche ici au lieu d'un
    // téléchargement « Site non disponible » muet (vécu le 2026-12-14).
    async telechargerExportCommune(format) {
      this.exportDonneesEnCours = format;
      this.exportDonneesMsg = '';
      try {
        const appel = () => fetch(BO_API + '/export-commune/' + this.fiche.commune.id + (format === 'zip' ? '?format=zip' : ''), { credentials: 'include' });
        let res = await appel();
        if (res.status === 401 && await lancerRafraichissement() === 'ok') res = await appel();
        if (!res.ok) {
          const e = await res.json().catch(() => ({}));
          throw new Error((e.erreur || 'Export impossible (erreur ' + res.status + ')') + (e.detail ? ' — ' + e.detail : ''));
        }
        const nom = ((res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] || 'donnees.' + format;
        const lien = document.createElement('a');
        lien.href = URL.createObjectURL(await res.blob());
        lien.download = nom;
        document.body.appendChild(lien); lien.click(); lien.remove();
        setTimeout(() => URL.revokeObjectURL(lien.href), 10000);
        this.exportDonneesMsg = '✅ « ' + nom + ' » téléchargé.';
      } catch (e) {
        this.exportDonneesMsg = '⚠️ ' + (e.message || 'Export impossible');
      } finally {
        this.exportDonneesEnCours = '';
      }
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
    // Référent·e de la commune (migration 142) : même route que la configuration, champs du référent
    // seulement. Backoffice seulement : jamais renvoyé par l'application.
    async enregistrerReferent() {
      const cm = this.fiche?.commune;
      if (!cm) return;
      this.referentEnCours = true;
      this.referentMsg = '';
      try {
        await boFetch('/administration/communes/' + cm.id + '/configuration', {
          method: 'PATCH',
          body: JSON.stringify({
            referent_nom: cm.referent_nom ?? '', referent_fonction: cm.referent_fonction ?? '',
            referent_email: cm.referent_email ?? '', referent_telephone: cm.referent_telephone ?? '',
          }),
        });
        this.referentMsg = 'Référent·e enregistré·e.';
      } catch (e) {
        this.referentMsg = e.message || 'Échec de l’enregistrement';
      } finally {
        this.referentEnCours = false;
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

    pctPop(n) {
      const p = this.frequentation && this.frequentation.population;
      return p ? ` (${Math.round((n / p) * 100)} %)` : '';
    },
    maxFreq() {
      if (!this.frequentation || !this.frequentation.serie.length) return 1;
      return Math.max(1, ...this.frequentation.serie.map((s) => s.count));
    },
  };
}
