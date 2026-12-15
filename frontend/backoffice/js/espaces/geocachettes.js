// frontend/backoffice/js/espaces/geocachettes.js — « 📦 Géocachettes » (lot 1, 2026-12-15).
// Dans un village sans mairie équipée (espace citoyen), c'est Plateforme-Agora qui publie ou refuse
// les cachettes des habitants, et qui revoit celles qu'un joueur a signalées « inadaptées » (choix de
// Léandre le 2026-12-15). Serveur : worker/src/backoffice/geocachettes.ts (mêmes fonctions que la
// file d'une mairie : mêmes notifications, même liste fermée de motifs). Lecture pour tout le staff,
// décision réservée au compte administrateur. backoffice() (js/app.js) fusionne cet objet dans
// l'état Alpine unique.
// Lot 4 (migration 139) : les objets voyageurs créés dans ces villages et signalés par un joueur
// (masqués tout de suite, règle 4) arrivent ici aussi : Remettre en jeu ou Archiver.
function espaceGeocachettes() {
  return {
    // ── État ──
    geoBo: [],          // file : en attente (à valider) puis masquées (signalées)
    geoBoMotifs: {},    // liste fermée des motifs de refus (MOTIFS_REFUS_GEOCACHETTE)
    geoBoCharge: false,
    geoBoMotifOuvert: null, // id de la cachette dont le choix du motif de refus est déplié
    geoBoMotifChoisi: '',
    geoBoEnCours: null,     // id de la cachette ou de l'objet en cours de décision (boutons désactivés)
    geoBoObjets: [],        // objets voyageurs signalés (masqués), avec leur commune

    // ── Fonctions ──
    async allerGeocachettes() {
      this.vue = 'geocachettes';
      await this.chargerGeocachettesBo();
    },
    // Appelée aussi par « Aujourd'hui » (chargerAujourdhui) pour le compteur : une seule lecture.
    async chargerGeocachettesBo() {
      this.erreurChargement = '';
      try {
        const r = await boFetch('/geocachettes');
        this.geoBo = r.cachettes;
        this.geoBoObjets = r.objets || [];
        this.geoBoMotifs = r.motifs;
        this.geoBoCharge = true;
      } catch (e) {
        if (this.vue === 'geocachettes') this.erreurChargement = e.message || 'Erreur de chargement des géocachettes';
      }
    },
    // Tout ce qui attend une décision : cachettes + objets (menu, « Aujourd'hui »).
    geoBoTotal() { return this.geoBo.length + this.geoBoObjets.length; },
    geoBoEnAttente() { return this.geoBo.filter((g) => g.statut === 'en_attente'); },
    geoBoSignalees() { return this.geoBo.filter((g) => g.statut === 'masquee'); },
    geoBoTaille(g) { return { micro: 'Micro (tube, aimant)', petite: 'Petite (boîte à bonbons)', moyenne: 'Moyenne (boîte repas)' }[g.taille] || g.taille; },
    geoBoDifficulte(g) { return ['', '●○○ Facile', '●●○ Moyen', '●●● Difficile'][g.difficulte] || ''; },
    geoBoPourQui(g) {
      return [g.en_famille && '👨‍👩‍👧 En famille', g.accessible && '♿ Accessible', g.courte && '⏱️ 15 min max'].filter(Boolean).join(' · ') || '—';
    },
    geoBoSignalements(g) {
      const s = g.signalements || {};
      return [s.inadaptee && `${s.inadaptee} « inadaptée »`, s.disparue && `${s.disparue} « disparue »`, s.abimee && `${s.abimee} « abîmée »`].filter(Boolean).join(', ');
    },
    // Lien Géoportail (carte IGN), comme « Y aller » dans l'application.
    geoBoLienCarte(g) {
      return `https://www.geoportail.gouv.fr/carte?c=${g.lng},${g.lat}&z=18&l0=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2::GEOPORTAIL:OGC:WMTS(1)&permalink=yes`;
    },
    // Mini-carte IGN de la cachette (Leaflet vendoré). L'objet carte reste sur l'élément, jamais
    // dans l'état Alpine (un proxy réactif casse Leaflet).
    geoBoMiniCarte(el, g) {
      if (el._carte || typeof L === 'undefined') return;
      el._carte = L.map(el, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false })
        .setView([g.lat, g.lng], 17);
      L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
        { maxNativeZoom: 19, maxZoom: 19 }).addTo(el._carte);
      const accent = getComputedStyle(el).getPropertyValue('--bo-accent').trim(); // couleur du thème clair/sombre
      L.circleMarker([g.lat, g.lng], { radius: 8, weight: 3, color: '#fff', fillColor: accent, fillOpacity: 1 }).addTo(el._carte);
      // Cercle = précision du relevé GPS annoncée par le téléphone.
      if (g.precision_metres) L.circle([g.lat, g.lng], { radius: g.precision_metres, weight: 1, color: accent, fillOpacity: .08 }).addTo(el._carte);
      setTimeout(() => el._carte.invalidateSize(), 60);
    },
    // chemin : « decision » ou « etat » d'une cachette, « objets/etat » pour un objet voyageur.
    async geoBoDecider(g, chemin, corps, confirmation) {
      if (confirmation && !confirm(confirmation)) return;
      this.geoBoEnCours = g.id;
      try {
        const url = chemin === 'objets/etat' ? `/geocachettes/objets/${g.id}/etat` : `/geocachettes/${g.id}/${chemin}`;
        await boFetch(url, { method: 'PATCH', body: JSON.stringify(corps) });
        this.geoBoMotifOuvert = null;
        this.geoBoMotifChoisi = '';
        await this.chargerGeocachettesBo();
      } catch (e) {
        alert(e.message || 'Action impossible');
      } finally {
        this.geoBoEnCours = null;
      }
    },
    geoBoPublier(g) {
      this.geoBoDecider(g, 'decision', { decision: 'publier' }, `Publier « ${g.nom} » à ${g.commune.nom} ? La personne qui l'a cachée est prévenue et pourra imprimer l'étiquette.`);
    },
    geoBoOuvrirRefus(g) {
      this.geoBoMotifOuvert = this.geoBoMotifOuvert === g.id ? null : g.id;
      this.geoBoMotifChoisi = '';
    },
    geoBoRefuser(g) {
      if (!this.geoBoMotifChoisi) { alert('Choisissez un motif : il est montré à la personne qui a caché la boîte.'); return; }
      this.geoBoDecider(g, 'decision', { decision: 'refuser', motif: this.geoBoMotifChoisi });
    },
    geoBoRemettre(g) {
      this.geoBoDecider(g, 'etat', { action: 'remettre' }, `Remettre « ${g.nom} » en ligne ? Les signalements sont effacés.`);
    },
    geoBoArchiver(g) {
      this.geoBoDecider(g, 'etat', { action: 'archiver' }, `Archiver « ${g.nom} » ? Le signalement est jugé fondé : les personnes qui l'ont signalée sont récompensées.`);
    },
    geoBoObjetRemettre(o) {
      this.geoBoDecider(o, 'objets/etat', { action: 'remettre' }, `Remettre « ${o.nom} » en jeu ? Il retrouve sa place (sa cachette ou le sac de la personne qui le portait) et les signalements sont effacés.`);
    },
    geoBoObjetArchiver(o) {
      this.geoBoDecider(o, 'objets/etat', { action: 'archiver' }, `Archiver « ${o.nom} » ? Le signalement est jugé fondé : l'objet sort du jeu et les personnes qui l'ont signalé sont récompensées.`);
    },
  };
}
