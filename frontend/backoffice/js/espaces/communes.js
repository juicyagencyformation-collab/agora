// frontend/backoffice/js/espaces/communes.js — « 🏛 Communes clientes » : liste, tri, pagination, colonnes par étape, santé et échéances.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceCommunes() {
  return {
    // ── État ──
    apercu: {},
    triCommunes: { cle: null, sens: 'asc' },
    pageCommunes: 1,
    emailsRejetes: [],
    echeances: [],
    facturesEnAttente: [],
    onboardingSansContact: [],
    // Étape 3 : communes « en mouvement » avec leur parcours et leur tâche (GET /suivi/communes-suivies),
    // partagé par les tâches de « Aujourd'hui » et la vue en colonnes de « Communes clientes ».
    suivi: null,
    vueCommunes: 'liste',
    // Recherche par nom ou adresse (/slug) dans « Communes clientes », sans tenir compte des accents
    // ni des majuscules (refonte lot 4, 2026-12-02).
    rechercheCommunes: '',
    COLONNES_PARCOURS: [
      ['espace_ouvert', 'Espace ouvert'], ['prise_en_main', 'Prise en main'], ['active', 'Active'],
      ['abonnee', 'Fondatrice / Payante'], ['a_renouveler', 'À renouveler'], ['suspendue', 'Suspendue'],
    ],

    // ── Fonctions ──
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
    communesDeColonne(etape) {
      return (this.suivi?.communes || []).filter((c) => c.parcours.etape === etape);
    },
    async basculerVueCommunes(v) {
      this.vueCommunes = v;
      if (v === 'colonnes') await this.chargerSuivi();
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
    communesFiltrees() {
      const sansAccent = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      const q = sansAccent(this.rechercheCommunes).trim();
      const base = this.communesAvecUtilisateurs();
      return q ? base.filter((c) => sansAccent(c.nom).includes(q) || sansAccent(c.slug).includes(q)) : base;
    },
    communesTriees() {
      const { cle, sens } = this.triCommunes;
      if (!cle) return this.communesFiltrees();
      const valeur = (c) => {
        if (cle === 'sante') return this.rangSante(c);
        if (cle === 'statut_client') return this.libelleStatutClient(c.statut_client);
        return c[cle];
      };
      const copie = this.communesFiltrees();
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
  };
}
