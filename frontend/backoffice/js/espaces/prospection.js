// frontend/backoffice/js/espaces/prospection.js — « 📞 Prospection » : liste, carte, réponses reçues, envois, fiche prospect, appels, brouillon Outlook.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceProspection() {
  return {
    // ── État ──
    correctionEnCours: false,
    correctionMsg: '',

    // — Prospection —
    statuts: ['a_contacter', 'contacte', 'relance', 'rdv', 'gagne', 'perdu', 'ne_plus_contacter'],
    prospects: [],
    apProsp: {},
    prospectsPerdus: [], // pipeline de relance des refus — voir GET /prospects-perdus
    selectionProspects: {}, // id -> true
    pageProspects: 1,
    totalProspects: 0,
    tailleProspects: 100,
    lotMsg: '',
    statutLotChoisi: '',
    statutLotEnCours: false,
    filtreStatut: '',
    filtreDep: '',
    filtreRecherche: '',
    filtreTri: 'nom',
    filtreInscrits: false, // "🔥 s'est inscrit" — voir declencherBienvenuePremiereInscription côté serveur
    totalInscrits: 0,
    filtreMaireConnecte: false, // "🔑 le maire s'est connecté" — signal le plus fiable, voir /stats-variantes
    totalMairesConnectes: 0,
    sousVueProspection: 'liste', // 'liste' | 'carte' | 'recues'
    // Outil ouvert sous les chiffres (menu « ··· Outils », refonte lot 3) : '' | 'import' | 'maires' | 'refus' | 'entonnoir' | 'rattrapage'.
    outilProspection: '',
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
    interactions: [],
    enrichEnCours: false,
    prospEnCours: false,
    prospMsg: '',
    nouvInteraction: { type: 'note', contenu: '' },
    emailLibre: { ouvert: false, objet: '', message: '', inclureFiche: true, enCours: false, msg: '' },
    carteVisiteMsg: '',
    conversion: { ouvert: false, enCours: false, succes: false, erreur: '', nom: '', slug: '', maireEmail: '', mairePrenom: '', maireNom: '', mairePassword: '', url: '' },

    // ── Fonctions ──
    // — Prospection —
    async allerProspection() {
      this.vue = 'prospection';
      this.prospect = null;
      this.sousVueProspection = 'liste';
      this.outilProspection = '';
      this.pageProspects = 1;
      await this.chargerProspects();
    },

    // Filtres (statut/dept/recherche/tri) → on repart page 1.
    appliquerFiltres() {
      this.pageProspects = 1;
      this.chargerProspects();
      if (this.sousVueProspection === 'carte') this.chargerMarqueurs(); // le département filtre aussi la carte
    },
    // Tuiles cliquables en tête de la Prospection : filtre la liste sur un statut ('' = tous).
    filtrerProspectsParStatut(statut) {
      this.filtreStatut = statut;
      this.sousVueProspection = 'liste';
      this.appliquerFiltres();
    },
    // Un seul outil ouvert à la fois ; re-cliquer le même le referme. Défile jusqu'à lui.
    ouvrirOutilProspection(cle) {
      this.outilProspection = this.outilProspection === cle ? '' : cle;
      if (this.outilProspection) this.$nextTick(() => document.querySelector('.bo-outil:not([style*="display: none"])')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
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
      return cle === 'mairie' || !!this.prospect?.commune_slug;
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
      // « Suite à l'appel » réécrit par Léandre le 2026-12-03 : les affiches jointes invitent chacun à
      // rejoindre sa commune ; elles sont cochées d'office dans le brouillon Outlook (docs).
      return {
        objet: 'Suite à notre appel — Plateforme-Agora',
        message: `Bonjour Madame,\n\nMerci pour votre accueil au téléphone. Comme convenu, voici de quoi découvrir Plateforme-Agora :\n\n${liens}\n\nEn pièce jointe, les affiches pour partager autour de vous : tout le monde peut rejoindre sa commune, c'est gratuit et ouvert à tous !\n\nBelle journée,\nLéandre Sallé\nCréé avec amour, pour faire vivre les communes.\nConseiller municipal à Eaucourt-sur-Somme`,
        docs: { mairie: true, partage: !!p.commune_slug, stickers: false },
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
    relanceEnRetard(p) {
      if (!p.prochaine_relance_le || p.statut === 'gagne' || p.statut === 'perdu' || p.statut === 'ne_plus_contacter') return false;
      return p.prochaine_relance_le <= new Date().toISOString().slice(0, 10);
    },
    perduRelanceDue(p) {
      return !!p.prochaine_relance_le && p.prochaine_relance_le <= new Date().toISOString().slice(0, 10);
    },
  };
}
