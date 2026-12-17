// frontend/backoffice/js/espaces/dossier.js — Onglet « Dossier » de la fiche : abonnement en 4 gestes, devis, bons de commande, factures, avoirs, conventions.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceDossier() {
  return {
    // ── État ──
    abonnementEnCours: false,
    abonnementMsg: '',
    nouveauDevis: { objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: null, validite_jours: 30 },
    // Bloc « 💶 Abonnement » (onglet Dossier) : devis → bon de commande → activer et facturer → payée.
    abo: { formule: 'autonomie', fondatrice: false, montant: '', reference: '', enCours: false, msg: '' },
    devisListe: [],
    facturesListe: [],
    devisEnCours: false,
    devisMsg: '',
    conventionOngletsGratuits: [], // palier gratuit : seuls les autres onglets peuvent être « offerts »
    miseEnServiceDebut: '',
    conventionEnCours: false,
    conventionMsg: '',
    // — Lien d'accord du maire (accord de sous-traitance RGPD sans compte) — voir demanderAccordMaire()
    accordMaireEnCours: false,
    accordMaireMsg: '',
    // Fenêtre « Avoirs » d'une facture (2026-11-22) : null = fermée.
    avoirFenetre: null,
    MOTIFS_AVOIR: ['Facture émise par erreur', 'Erreur de montant', 'Geste commercial', 'Résiliation ou prestation non réalisée'],

    // ── Fonctions ──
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
      if (communeId && this.communeActiveId !== communeId) return; // fiche quittée entre-temps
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
      // Offre jusqu'au terme du mandat (migration 141) : seulement s'il y a quelque chose d'offert.
      corps.offre_fin_mandat = !!c.offre_fin_mandat && (c.formule === 'gratuit' || corps.premiere_annee_offerte);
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
    // Durée de l'offre telle qu'enregistrée : terme du mandat (migration 141) ou 12 mois.
    dureeOffre() {
      return this.convention?.offre_fin_mandat ? 'jusqu’au terme du mandat municipal (31 mars 2032 inclus)' : 'pour 12 mois';
    },
    texteMiseEnService() {
      const c = this.convention || {};
      if (c.formule !== 'gratuit') return `Ouvre tous les onglets ${this.dureeOffre()} (offerts). Rappel dans Anomalies 30 jours avant la fin ; sans abonnement, retour au gratuit le lendemain.`;
      if (!c.onglets_offerts?.length) return 'Ouvre la version gratuite seule (aucun onglet offert coché).';
      if (c.offre_fin_mandat) return `Ouvre la version gratuite + ${this.libellesOngletsOfferts()} ${this.dureeOffre()}, sans reconduction (enregistre d'abord la convention si tu viens de changer les cases). Les autres onglets payants se ferment ; rappel dans Anomalies 30 jours avant la fin.`;
      return `Ouvre la version gratuite + ${this.libellesOngletsOfferts()} pour 12 mois, reconduits tacitement 3 fois (enregistre d'abord la convention si tu viens de changer les cases). Les autres onglets payants se ferment ; rappel dans Anomalies 90 jours avant chaque reconduction.`;
    },
    etatReconduction() {
      const c = this.convention || {};
      if (c.formule !== 'gratuit') return 'Sans abonnement, fermeture automatique le lendemain.';
      if (c.offre_fin_mandat) return '⏹ Offre jusqu’au terme du mandat : pas de reconduction, les onglets offerts se fermeront le lendemain.';
      if (c.offre_non_reconduite) return '⏹ Reconduction refusée : les onglets offerts se fermeront le lendemain.';
      if ((c.offre_reconductions || 0) >= 3) return '⏹ 4 ans atteints : les onglets offerts se fermeront le lendemain.';
      return `🔁 Reconduction tacite de 12 mois le lendemain (${(c.offre_reconductions || 0) + 1}/3). Pour l'arrêter : prévenir la mairie par mail au moins 2 mois avant, puis « Ne pas reconduire ».`;
    },
    async mettreEnServiceOffre() {
      const c = this.convention;
      const debut = this.miseEnServiceDebut || new Date().toISOString().slice(0, 10);
      const quoi = c.formule === 'gratuit'
        ? `Version gratuite + ${this.libellesOngletsOfferts()} offerts ${c.offre_fin_mandat ? this.dureeOffre() + ', sans reconduction' : '12 mois, reconduits tacitement'} (tel qu'enregistré sur la convention). Les autres onglets payants se ferment.`
        : `Tous les onglets offerts ${this.dureeOffre()}. Sans abonnement, ils se fermeront seuls le lendemain de la fin.`;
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
    // Facture d'abonnement à encaisser (durée d'engagement renseignée) : une prestation ponctuelle
    // (option patrimoine…) reste dans « Autres devis et factures » et n'avance jamais l'échéance.
    factureAPayer() {
      return this.facturesListe.find((f) => f.duree_engagement_mois && !['payee', 'annulee'].includes(f.statut)) || null;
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
    // « Autres devis et factures » : prestations PONCTUELLES (option patrimoine, accompagnement sur
    // place…), sans durée d'engagement — leur paiement ne touche pas l'échéance. L'abonnement annuel
    // passe uniquement par le bloc « 💶 Abonnement » (le préremplissage par formule d'ici, retiré le
    // 2026-12-03, créait des devis d'abonnement que ce bloc ne suivait pas).
    async creerDevis() {
      this.devisEnCours = true;
      this.devisMsg = '';
      try {
        await boFetch('/administration/devis', {
          method: 'POST',
          body: JSON.stringify({ ...this.nouveauDevis, duree_engagement_mois: null, commune_id: this.fiche.commune.id, nom_destinataire: this.fiche.commune.nom }),
        });
        this.nouveauDevis = { objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: null, validite_jours: 30 };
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
  };
}
