// frontend/backoffice/js/espaces/reglages.js — « ⚙️ Réglages » : onglets gratuits, barème, textes des offres, staff, entreprise, signature du Prestataire.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceReglages() {
  return {
    // ── État ──
    chiffreAffaires: null,
    modele: { objet: '', corps_html: '', preview_text: '', angle_teste: '', signature_image_url: null, logo_image_url: null },
    variantes: [],          // liste courte des variantes de l'email de présentation (A/B testing)
    vueVarianteEmail: 'edition', // 'edition' | 'comparaison' — bascule dans le tiroir Modèle d'email
    apercuInboxMode: 'mobile', // 'mobile' | 'desktop' — bascule de l'aperçu boîte de réception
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
    contenuTexte: {
      popup_verrouille_titre: '', popup_verrouille_corps: '',
      checklist_titre: '', checklist_item_profil: '', checklist_item_agenda: '', checklist_item_article: '', checklist_item_dechets: '', checklist_item_collegue: '',
    },
    testEmailDest: '',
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
    imageSignature: null, // signature manuscrite du Prestataire (data URI), voir chargerImageSignature
    signaturePrestataireMsg: '', // message de la signature manuscrite du Prestataire (distinct de signatureMsg, photo des emails)

    // — Zone de signature au doigt / stylet / souris (Pointer Events, canvas, aucune bibliothèque) —
    // Le cadre est blanc à l'écran mais l'image exportée est transparente, recadrée au plus près du
    // tracé (bornes suivies pendant le dessin) pour rester nette une fois réduite dans la convention.
    padVide: true,

    // ── Fonctions ──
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
    async chargerImageSignature() {
      try { this.imageSignature = (await boFetch('/administration/signature-prestataire')).image; } catch {}
    },
    // FormData (image) : pas boFetch, qui force un Content-Type JSON.
    async envoyerImageSignature(fichier) {
      const fd = new FormData();
      fd.set('fichier', fichier);
      this.signaturePrestataireMsg = '';
      try {
        const res = await fetch('/api/backoffice/administration/signature-prestataire', { method: 'PUT', credentials: 'include', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.erreur || 'Enregistrement impossible');
        this.signaturePrestataireMsg = 'Signature enregistrée : elle apparaîtra sur les conventions que vous signerez.';
        await this.chargerImageSignature();
        return true;
      } catch (e) { this.signaturePrestataireMsg = e.message; return false; }
    },
    async deposerImageSignature(evenement) {
      const fichier = evenement.target.querySelector('input[type=file]').files[0];
      if (fichier && await this.envoyerImageSignature(fichier)) evenement.target.reset();
    },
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
      if (image.size > 1024 * 1024) { this.signaturePrestataireMsg = 'Signature trop détaillée : effacez et recommencez plus simplement.'; return; }
      if (await this.envoyerImageSignature(new File([image], 'signature.png', { type: 'image/png' }))) this.effacerPadSignature();
    },
    async supprimerImageSignature() {
      if (!confirm('Supprimer l’image de votre signature ? Les conventions afficheront seulement la mention écrite.')) return;
      try {
        await boFetch('/administration/signature-prestataire', { method: 'DELETE' });
        this.imageSignature = null;
      } catch (e) { alert(e.message || 'Suppression impossible'); }
    },
  };
}
