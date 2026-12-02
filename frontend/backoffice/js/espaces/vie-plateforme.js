// frontend/backoffice/js/espaces/vie-plateforme.js — « 🌱 Vie de la plateforme » : ce qui se passe entre les
// communes (parrainages, modération motivée, associations et commerces, notifications, Explorateurs).
// Ajouté le 2026-12-02 (état des lieux, point 4 « angles morts »). Lecture seule : GET /vie-plateforme
// (worker/src/backoffice/vie-plateforme.ts), qui ne renvoie que des agrégats et des noms de fiches.
// backoffice() (js/app.js) fusionne cet objet dans l’état Alpine unique.
function espaceViePlateforme() {
  return {
    // ── État ──
    vie: null,
    vieDecisionsToutes: false,
    vieNotificationsToutes: false,

    // ── Fonctions ──
    async allerViePlateforme() {
      this.vue = 'vie_plateforme';
      this.erreurChargement = '';
      try {
        this.vie = await boFetch('/vie-plateforme');
      } catch (e) {
        this.vie = null;
        this.erreurChargement = e.message || 'Chargement impossible';
      }
    },
    libelleDecision(type) {
      return {
        retrait: '🗑 Retrait', restauration: '↩ Remise en ligne', suspension: '⏸ Suspension',
        fin_suspension: '▶ Fin de suspension', masquage_partage: '🙈 Partage masqué', fin_masquage_partage: '👁 Partage rétabli',
      }[type] || type;
    },
    // Couleur de sens d'une décision : rouge = retrait/suspension, vert = retour en ligne, jaune = partage masqué.
    tonDecision(type) {
      if (type === 'retrait' || type === 'suspension') return 'perdu';
      if (type === 'masquage_partage') return 'relance';
      return 'gagne';
    },
    libelleCategorieFiche(c) {
      return { association: 'Associations', commerce: 'Commerces', artisan: 'Artisans' }[c] || c;
    },
    joursDepuis(iso) {
      return iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : null;
    },
    // Une commune ouvrable depuis cette page : pas l'espace Explorateurs ni la commune nationale.
    communeOuvrable(l) {
      return l.commune_slug && !['explorateurs', 'plateforme-agora'].includes(l.commune_slug);
    },
    decisionsAffichees() {
      const d = this.vie?.moderation.recentes || [];
      return this.vieDecisionsToutes ? d : d.slice(0, 8);
    },
    notificationsAffichees() {
      const n = this.vie?.notifications.par_commune || [];
      return this.vieNotificationsToutes ? n : n.slice(0, 10);
    },
    totalDecisions30j() {
      return Object.values(this.vie?.moderation.par_type_30j || {}).reduce((s, n) => s + n, 0);
    },
  };
}
