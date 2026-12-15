// frontend/backoffice/js/app.js — cœur de la logique Alpine du backoffice.
//
// Depuis le 2026-12-02, le backoffice est découpé par espace : chaque fichier de js/espaces/
// (aujourdhui, communes, fiche-commune, dossier, prospection, utilisateurs, activite, avis, geocachettes, argent,
// annonces, tarifs, modeles-email, reglages) renvoie son état et ses fonctions ; backoffice(), en
// bas de ce fichier, les fusionne avec le cœur (état partagé, init, navigation, recherche ⌘K,
// favoris, petites aides de mise en forme) en UN SEUL composant Alpine. Pour retrouver une
// fonction : `grep -n "nomDeLaFonction(" frontend/backoffice/js -r`.
// Avant toute retouche : `node outils/verifier-backoffice/verifier.cjs` (21 écrans, API simulée).
// Une nouvelle propriété ne doit exister que dans UN fichier (sinon la dernière fusionnée gagne).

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

// Assemblage (2026-12-02) : le cœur ci-dessous + un objet par espace (js/espaces/*.js). Aucune
// propriété n’est définie deux fois (vérifié au découpage) : l’ordre de fusion est sans effet.
function backoffice() {
  return {
    // ── État partagé ──
    // Vue de départ : « Aujourd'hui », l'écran par lequel commencer la journée (appels du jour en
    // tête) — depuis le 2026-11-19, au lieu de « Communes clientes ». Ses données (et celles des
    // communes) sont chargées par init() de toute façon.
    vue: 'aujourdhui',
    chargement: true,
    staff: { nom: '' },
    // Tiroirs repliables (Communes clientes + Réglages) : état mémorisé pour garder
    // l'agencement préféré d'une visite à l'autre.
    tiroirsOuverts: (() => { try { return JSON.parse(localStorage.getItem('bo_tiroirs') || '{}'); } catch { return {}; } })(),
    communes: [],
    paletteOuverte: false,
    paletteRecherche: '',
    paletteResultats: [],
    erreurChargement: '',
    favoris: [], // prospects et communes étoilés, panneau de gauche — voir GET /prospection/favoris
    menuMobile: false, // menu de navigation replié sur téléphone
    // Thème (2026-12-02) : 'auto' suit l'appareil, 'light' / 'dark' imposés — mémorisé dans
    // localStorage (bo_theme) et appliqué avant l'affichage par le script en tête de index.html.
    theme: (() => { try { const t = localStorage.getItem('bo_theme'); return t === 'light' || t === 'dark' ? t : 'auto'; } catch { return 'auto'; } })(),

    // ── Fonctions communes ──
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

    allerCommunes() {
      this.vue = 'communes';
      this.fiche = null;
    },
    async allerAujourdhui() {
      this.vue = 'aujourdhui';
      await this.chargerAujourdhui();
    },

    allerReglages() {
      this.vue = 'reglages';
    },

    slugify(s) {
      return (s || '').normalize('NFD').replace(/\p{Diacritic}/gu, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    },

    lienFiche(slug, nom) {
      return '/backoffice/fiche?slug=' + encodeURIComponent(slug) + '&nom=' + encodeURIComponent(nom);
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

    // Troncature réaliste de l'aperçu boîte de réception (n caractères selon mobile/desktop).
    tronquer(txt, n) {
      const t = txt || '';
      return t.length > n ? t.slice(0, n) + '…' : t;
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

    // — Libellés et tailles utilisés par plusieurs espaces —
    libelleOnglet(cle) {
      return LABELS_ONGLET[cle] || cle;
    },
    tailleLisible(octets) {
      return octets >= 1048576 ? (octets / 1048576).toFixed(1).replace('.', ',') + ' Mo' : Math.max(1, Math.round(octets / 1024)) + ' Ko';
    },

    // Rôle staff (migration 094) : un assistant ne voit pas les réglages qu'il ne peut de toute façon
    // pas modifier (le serveur les refuse aussi, voir exigerAdmin). Sans rôle connu : admin.
    estAdmin() {
      return this.staff?.role !== 'assistant';
    },
    // — Échéances (suivi des renouvellements, pas un système de paiement en ligne) —
    joursAvantEcheance(dateStr) {
      if (!dateStr) return null;
      return Math.ceil((new Date(dateStr) - new Date(new Date().toISOString().slice(0, 10))) / 86400000);
    },
    classeEcheance(dateStr) {
      const j = this.joursAvantEcheance(dateStr);
      if (j === null) return '';
      return j <= 0 ? 'bo-note--basse' : j <= 60 ? 'bo-note--moyenne' : '';
    },

    // Automatique → clair → sombre → automatique…
    basculerTheme() {
      this.theme = { auto: 'light', light: 'dark', dark: 'auto' }[this.theme] || 'auto';
      if (this.theme === 'auto') delete document.documentElement.dataset.theme;
      else document.documentElement.dataset.theme = this.theme;
      try {
        if (this.theme === 'auto') localStorage.removeItem('bo_theme');
        else localStorage.setItem('bo_theme', this.theme);
      } catch { /* navigation privée : le choix vaut pour cette visite */ }
    },
    libelleTheme() {
      return { auto: '🖥️ Thème : automatique', light: '☀️ Thème : clair', dark: '🌙 Thème : sombre' }[this.theme];
    },
    // Initiales d'un nom (avatars des listes et fiches, refonte lot 7) : « Saint-Valery » → « SV ».
    initiales(texte) {
      return String(texte || '?').split(/[\s'’-]+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase() || '?';
    },
    // Note sur 5 en étoiles pleines / vides (avis).
    etoiles(note) {
      const n = Math.max(0, Math.min(5, Math.round(Number(note) || 0)));
      return '★'.repeat(n) + '☆'.repeat(5 - n);
    },
    libelleRole(r) {
      return { citoyen: 'Citoyen', admin: 'Admin', elu: 'Élu', maire: 'Maire', superadmin: 'Superadmin' }[r] || r;
    },

    // ── Espaces (js/espaces/*.js, chargés avant ce fichier par index.html) ──
    ...espaceAujourdhui(),
    ...espaceCommunes(),
    ...espaceFiche(),
    ...espaceDossier(),
    ...espaceProspection(),
    ...espaceUtilisateurs(),
    ...espaceActivite(),
    ...espaceAvis(),
    ...espaceGeocachettes(),
    ...espaceViePlateforme(),
    ...espaceRituels(),
    ...espaceArgent(),
    ...espaceAnnonces(),
    ...espaceTarifs(),
    ...espaceModelesEmail(),
    ...espaceReglages(),
  };
}
