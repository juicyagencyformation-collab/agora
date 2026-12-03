// frontend/backoffice/js/espaces/utilisateurs.js — « 👥 Utilisateurs » : comptes d’une commune, liste nationale, fiche utilisateur, comptes liés.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceUtilisateurs() {
  return {
    // ── État ──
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
    utilisateurEdite: null,
    utilisateurEnCours: false,
    msgUtilisateurs: '',
    resetMdpResultat: '',
    comptesLies: [],
    lienCommuneIds: [],
    lienRole: '', // toujours choisi explicitement, jamais de valeur par défaut (voir lierCompte)
    msgLienCompte: '',

    // ── Fonctions ──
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
        this.normaliserFicheCommune();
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
  };
}
