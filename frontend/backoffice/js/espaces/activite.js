// frontend/backoffice/js/espaces/activite.js — « 📈 Activité » : journal des publications et inscriptions.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceActivite() {
  return {
    // ── État ──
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
    journalActivite: [],

    // ── Fonctions ──
    // Journal d'activité groupé par jour (refonte lot 7) : « Aujourd'hui », « Hier », puis la date.
    activiteParJour() {
      const jourDe = (iso) => new Date(iso).toLocaleDateString('fr-CA'); // AAAA-MM-JJ, heure locale
      const aujourdhui = jourDe(Date.now());
      const hier = jourDe(Date.now() - 86400000);
      const groupes = [];
      for (const e of this.activite) {
        const jour = jourDe(e.created_at);
        let g = groupes[groupes.length - 1];
        if (!g || g.jour !== jour) {
          const libelle = jour === aujourdhui ? 'Aujourd’hui' : jour === hier ? 'Hier'
            : new Date(e.created_at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
          g = { jour, libelle: libelle.charAt(0).toUpperCase() + libelle.slice(1), evenements: [] };
          groupes.push(g);
        }
        g.evenements.push(e);
      }
      return groupes;
    },
    heureCourte(iso) {
      return new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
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
        compte: 'Nouveau compte', article: 'Actu publiée', alerte: 'Signalement/alerte', perdu: 'Perdu / trouvé',
        mur: 'Post mur des voisins', agenda: 'Événement agenda', entraide: 'Coup de main',
        memoire: 'Mémoire du village', photo: 'Photo du jour', sondage: 'Sondage',
        enigme: 'Énigme photo', chasse: 'Chasse au trésor', annuaire: 'Fiche d’annuaire',
        parrainage: 'Parrainage', rituel: 'Rituels du jour',
      };
      return labels[type] || type;
    },
    iconeTypeActivite(type) {
      const icones = {
        compte: '🆕', article: '📰', alerte: '🚨', perdu: '🔎', mur: '💬', agenda: '📅',
        entraide: '🤝', memoire: '📖', photo: '📷', sondage: '📊',
        enigme: '🧩', chasse: '🗺', annuaire: '📇', parrainage: '💌', rituel: '☀️',
      };
      return icones[type] || '•';
    },
    // Filtre des types, rangé dans un menu déroulant par familles (15 types : trop pour des pastilles
    // à plat). Complété le 2026-12-02 (état des lieux, point 4c) — même liste que TYPES_ACTIVITE côté Worker.
    GROUPES_TYPES_ACTIVITE: [
      ['Publications', ['article', 'alerte', 'perdu', 'mur', 'agenda', 'entraide', 'sondage', 'memoire', 'photo']],
      ['Jeux et rituels', ['enigme', 'chasse', 'rituel']],
      ['Communauté', ['compte', 'annuaire', 'parrainage']],
    ],
    libelleFiltreTypesActivite() {
      const n = this.filtreActiviteTypes.length;
      if (!n) return 'Tous les types';
      return n === 1 ? this.libelleTypeActivite(this.filtreActiviteTypes[0]) : n + ' types';
    },
    toutesLesActivites() {
      this.filtreActiviteTypes = [];
      this.appliquerFiltresActivite();
    },

    async chargerJournal() {
      if (this.journalActivite.length) return;
      try {
        this.journalActivite = (await boFetch('/administration/journal-activite')).entrees;
      } catch {}
    },
  };
}
