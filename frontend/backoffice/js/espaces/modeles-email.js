// frontend/backoffice/js/espaces/modeles-email.js — Modèles d’email (Réglages) : éditeur visuel, variantes A/B, modèles génériques, envois de test.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceModelesEmail() {
  return {
    // ── État ──
    modeEditeurEmail: 'visuel', // 'visuel' | 'code'
    modeleEnCours: false,
    modeleMsg: '',
    varianteEditeeId: null, // id de la variante actuellement chargée dans l'éditeur
    varianteEnCours: false,
    varianteMsg: '',
    testVarianteEnCours: false,
    testVarianteMsg: '',
    signatureEnCours: false,
    signatureMsg: '',
    logoEnCours: false,
    logoMsg: '',
    modeleFiche: { contenu_html: '' },
    modeEditeurFiche: 'visuel', // 'visuel' | 'code'
    modeleFicheEnCours: false,
    modeleFicheMsg: '',
    contenuTexteEnCours: false,
    contenuTexteMsg: '',
    testEmailEnCours: false,
    testEmailMsg: '',
    testEmailOk: false,
    testPresentationEnCours: false,
    testPresentationMsg: '',
    statsVariantes: [],

    // ── Fonctions ──
    async uploaderSignature(e) {
      const fichier = e.target.files && e.target.files[0];
      if (!fichier) return;
      this.signatureEnCours = true;
      this.signatureMsg = '';
      try {
        const r = await boFetch('/administration/signature', {
          method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
        });
        this.modele.signature_image_url = r.url;
        this.signatureMsg = 'Photo enregistrée.';
      } catch (err) {
        this.signatureMsg = err.message || 'Échec de l\'envoi';
      } finally {
        this.signatureEnCours = false;
        e.target.value = '';
      }
    },

    initEditeurFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (ed) ed.innerHTML = this.modeleFiche.contenu_html || '';
    },
    basculerModeFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (this.modeEditeurFiche === 'visuel') {
        if (ed) this.modeleFiche.contenu_html = ed.innerHTML;
        this.modeEditeurFiche = 'code';
      } else {
        this.modeEditeurFiche = 'visuel';
        if (ed) ed.innerHTML = this.modeleFiche.contenu_html || '';
      }
      this.synchroniserApercuFiche();
    },
    // Pousse le brouillon en cours (pas encore enregistré) dans l'iframe d'aperçu, par
    // postMessage — voir frontend/backoffice/js/fiche.js. Permet de voir le vrai rendu A4 sans
    // avoir à enregistrer à chaque essai.
    synchroniserApercuFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (this.modeEditeurFiche === 'visuel' && ed) this.modeleFiche.contenu_html = ed.innerHTML;
      const iframe = document.getElementById('apercu-fiche-iframe');
      if (!iframe || !iframe.contentWindow) return;
      iframe.contentWindow.postMessage({
        type: 'apercu-fiche',
        contenu_html: this.modeleFiche.contenu_html,
        logo_url: this.modele.logo_image_url || null,
      }, window.location.origin);
    },

    async enregistrerModeleFiche() {
      const ed = document.getElementById('editeur-fiche');
      if (this.modeEditeurFiche === 'visuel' && ed) this.modeleFiche.contenu_html = ed.innerHTML;
      this.modeleFicheEnCours = true;
      this.modeleFicheMsg = '';
      try {
        await boFetch('/administration/modele-fiche', {
          method: 'PUT', body: JSON.stringify({ contenu_html: this.modeleFiche.contenu_html }),
        });
        this.modeleFicheMsg = 'Fiche enregistrée.';
      } catch (e) {
        this.modeleFicheMsg = e.message || 'Échec';
      } finally {
        this.modeleFicheEnCours = false;
      }
    },

    // Popup « module verrouillé » + checklist de démarrage (voir contenu-texte.ts) — un seul
    // bouton enregistre les deux, même endroit d'édition que les autres modèles.
    async enregistrerContenuTexte() {
      this.contenuTexteEnCours = true;
      this.contenuTexteMsg = '';
      try {
        await boFetch('/administration/contenu-texte', { method: 'PUT', body: JSON.stringify(this.contenuTexte) });
        this.contenuTexteMsg = 'Textes enregistrés.';
      } catch (e) {
        this.contenuTexteMsg = e.message || 'Échec';
      } finally {
        this.contenuTexteEnCours = false;
      }
    },

    async uploaderLogo(e) {
      const fichier = e.target.files && e.target.files[0];
      if (!fichier) return;
      this.logoEnCours = true;
      this.logoMsg = '';
      try {
        const r = await boFetch('/administration/logo-email', {
          method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
        });
        this.modele.logo_image_url = r.url;
        this.logoMsg = 'Logo enregistré.';
      } catch (err) {
        this.logoMsg = err.message || 'Échec de l\'envoi';
      } finally {
        this.logoEnCours = false;
        e.target.value = '';
      }
    },

    // — Éditeurs visuels (WYSIWYG). Les commandes agissent sur l'éditeur qui a le focus
    //   (grâce à @mousedown.prevent sur les boutons), donc valables pour l'email ET la fiche. —
    initEditeurEmail() {
      const ed = document.getElementById('editeur-email');
      if (ed) ed.innerHTML = this.modele.corps_html || '';
    },

    // — Variantes de l'email de présentation (A/B testing) —
    async rafraichirListeVariantes() {
      const r = await boFetch('/administration/modeles-presentation');
      this.variantes = r.variantes;
    },
    async chargerVariantes() {
      await this.rafraichirListeVariantes();
      const active = this.variantes.find((v) => v.actif) || this.variantes[0];
      if (active) await this.chargerVariante(active.id);
    },
    async chargerVariante(id) {
      const r = await boFetch('/administration/modeles-presentation/' + id);
      this.varianteEditeeId = id;
      this.modele = r.variante;
      this.varianteMsg = '';
      const ed = document.getElementById('editeur-email');
      if (ed && this.modeEditeurEmail === 'visuel') ed.innerHTML = this.modele.corps_html || '';
    },
    async nouvelleVariante() {
      const nom = prompt('Nom de la nouvelle variante (ex. « B - accroche courte ») :');
      if (!nom) return;
      // Reprend le contenu actuellement affiché comme point de départ (mode visuel : on le
      // récupère depuis l'éditeur avant de dupliquer).
      const ed = document.getElementById('editeur-email');
      if (this.modeEditeurEmail === 'visuel' && ed) this.modele.corps_html = ed.innerHTML;
      this.varianteEnCours = true;
      this.varianteMsg = '';
      try {
        const r = await boFetch('/administration/modeles-presentation', {
          method: 'POST',
          body: JSON.stringify({
            nom, objet: this.modele.objet, corps_html: this.modele.corps_html,
            preview_text: this.modele.preview_text || null, angle_teste: this.modele.angle_teste || null,
          }),
        });
        await this.chargerVariantes();
        await this.chargerVariante(r.variante.id);
        this.varianteMsg = 'Variante créée à partir du contenu actuel.';
      } catch (e) {
        this.varianteMsg = e.message || 'Échec';
      } finally {
        this.varianteEnCours = false;
      }
    },
    async activerVariante() {
      this.varianteEnCours = true;
      this.varianteMsg = '';
      try {
        const r = await boFetch('/administration/modeles-presentation/' + this.varianteEditeeId + '/activer', { method: 'POST' });
        await this.chargerVariantes();
        this.varianteMsg = `« ${r.nom} » est maintenant active — c'est elle qui part dans les envois.`;
      } catch (e) {
        this.varianteMsg = e.message || 'Échec';
      } finally {
        this.varianteEnCours = false;
      }
    },
    async supprimerVariante() {
      if (!confirm('Supprimer cette variante ? Cette action est définitive.')) return;
      this.varianteEnCours = true;
      this.varianteMsg = '';
      try {
        await boFetch('/administration/modeles-presentation/' + this.varianteEditeeId, { method: 'DELETE' });
        await this.chargerVariantes();
        this.varianteMsg = 'Variante supprimée.';
      } catch (e) {
        this.varianteMsg = e.message || 'Échec';
      } finally {
        this.varianteEnCours = false;
      }
    },

    // — Modèles génériques (bienvenue inscription, relance inactivité) : mêmes actions que
    //   ci-dessus pour l'email de présentation, mais paramétrées par `cle` et partagées entre
    //   les deux types plutôt que dupliquées. —
    async rafraichirListeVarianteGenerique(cle) {
      const r = await boFetch('/administration/modeles-email/' + cle);
      this.modelesGeneriques[cle].variantes = r.variantes;
    },
    async chargerModelesGeneriques(cle) {
      await this.rafraichirListeVarianteGenerique(cle);
      const etat = this.modelesGeneriques[cle];
      const active = etat.variantes.find((v) => v.actif) || etat.variantes[0];
      if (active) await this.chargerVarianteGenerique(cle, active.id);
    },
    async chargerVarianteGenerique(cle, id) {
      if (!id) return;
      const etat = this.modelesGeneriques[cle];
      const r = await boFetch('/administration/modeles-email/' + cle + '/' + id);
      etat.editeeId = id;
      etat.modele = r.variante;
      etat.msg = '';
      const ed = document.getElementById('editeur-email-' + cle);
      if (ed && etat.modeEditeur === 'visuel') ed.innerHTML = etat.modele.corps_html || '';
    },
    // Éditeur visuel (WYSIWYG) des modèles génériques — mêmes commandes que exec()/couleurTexte()
    // etc. ci-dessous (déjà cle-agnostiques, elles agissent sur l'élément focus du navigateur),
    // seuls le ciblage par id et la synchro avec le bon `modele` sont spécifiques à ce cle.
    initEditeurEmailGenerique(cle) {
      const ed = document.getElementById('editeur-email-' + cle);
      if (ed) ed.innerHTML = this.modelesGeneriques[cle].modele.corps_html || '';
    },
    basculerModeEditeurGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      const ed = document.getElementById('editeur-email-' + cle);
      if (etat.modeEditeur === 'visuel') {
        if (ed) etat.modele.corps_html = ed.innerHTML;
        etat.modeEditeur = 'code';
      } else {
        etat.modeEditeur = 'visuel';
        if (ed) ed.innerHTML = etat.modele.corps_html || '';
      }
    },
    async nouvelleVarianteGenerique(cle) {
      const nom = prompt('Nom de la nouvelle variante (ex. « B - ton plus direct ») :');
      if (!nom) return;
      const etat = this.modelesGeneriques[cle];
      // Reprend le contenu actuellement affiché comme point de départ (mode visuel : on le
      // récupère depuis l'éditeur avant de dupliquer).
      const ed = document.getElementById('editeur-email-' + cle);
      if (etat.modeEditeur === 'visuel' && ed) etat.modele.corps_html = ed.innerHTML;
      etat.enCours = true;
      etat.msg = '';
      try {
        const r = await boFetch('/administration/modeles-email/' + cle, {
          method: 'POST',
          body: JSON.stringify({
            nom, objet: etat.modele.objet, corps_html: etat.modele.corps_html,
            preview_text: etat.modele.preview_text || null, angle_teste: etat.modele.angle_teste || null,
          }),
        });
        await this.rafraichirListeVarianteGenerique(cle);
        await this.chargerVarianteGenerique(cle, r.variante.id);
        etat.msg = 'Variante créée à partir du contenu actuel.';
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },
    async activerVarianteGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      etat.enCours = true;
      etat.msg = '';
      try {
        const r = await boFetch('/administration/modeles-email/' + cle + '/' + etat.editeeId + '/activer', { method: 'POST' });
        await this.rafraichirListeVarianteGenerique(cle);
        etat.msg = `« ${r.nom} » est maintenant active — c'est elle qui part dans les envois.`;
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },
    async supprimerVarianteGenerique(cle) {
      if (!confirm('Supprimer cette variante ? Cette action est définitive.')) return;
      const etat = this.modelesGeneriques[cle];
      etat.enCours = true;
      etat.msg = '';
      try {
        await boFetch('/administration/modeles-email/' + cle + '/' + etat.editeeId, { method: 'DELETE' });
        await this.chargerModelesGeneriques(cle);
        etat.msg = 'Variante supprimée.';
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },
    async enregistrerVarianteGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      // En mode visuel, on récupère le HTML produit par l'éditeur avant d'enregistrer.
      const ed = document.getElementById('editeur-email-' + cle);
      if (etat.modeEditeur === 'visuel' && ed) etat.modele.corps_html = ed.innerHTML;
      etat.enCours = true;
      etat.msg = '';
      try {
        await boFetch('/administration/modeles-email/' + cle + '/' + etat.editeeId, {
          method: 'PUT',
          body: JSON.stringify({
            nom: etat.modele.nom, objet: etat.modele.objet, corps_html: etat.modele.corps_html,
            preview_text: etat.modele.preview_text || null, angle_teste: etat.modele.angle_teste || null,
          }),
        });
        await this.rafraichirListeVarianteGenerique(cle);
        etat.msg = 'Modèle enregistré.';
      } catch (e) {
        etat.msg = e.message || 'Échec';
      } finally {
        etat.enCours = false;
      }
    },

    ouvrirEditionVarianteGenerique(cle, id) {
      this.modelesGeneriques[cle].vue = 'edition';
      this.chargerVarianteGenerique(cle, id);
    },

    // Envoie un test de la variante ouverte dans l'éditeur (pas forcément l'active) — même
    // logique que envoyerTestVariante, mais pour les modèles génériques (pas de suivi
    // ouverture/clic sur ceux-ci, voir commentaire de la route côté Worker).
    async envoyerTestGenerique(cle) {
      const etat = this.modelesGeneriques[cle];
      if (!etat.editeeId) return;
      etat.testEnCours = true;
      etat.testMsg = '';
      try {
        const r = await boFetch('/administration/email-test-generique/' + cle, {
          method: 'POST',
          body: JSON.stringify({ destinataire: this.testEmailDest, variante_id: etat.editeeId }),
        });
        etat.testMsg = `Envoyé à ${r.destinataire} (variante « ${r.variante || '—'} »).`;
      } catch (e) {
        etat.testMsg = e.message || 'Échec de l\'envoi';
      } finally {
        etat.testEnCours = false;
      }
    },

    // Aperçu rendu du corps pour les modèles génériques (bienvenue, relance inactivité,
    // séquence onboarding/upsell) : mêmes variables que rendrePresentation() côté serveur.
    // {{logo}}/{{signature_photo}} n'ont pas de champ d'upload dédié sur ces modèles (contrairement
    // à l'email de présentation) : ils retombent toujours sur le même repli générique, quelle que
    // soit la commune — l'aperçu doit montrer EXACTEMENT ce repli, pas les faire disparaître.
    // {{nom_maire}}/{{civilite_maire}}/{{salutation_maire}} : voir prospection.ts et
    // synchroniserMairesProspection() — non disponibles pour les modèles génériques (uniquement
    // pour la prospection), affichés ici avec un exemple pour que l'aperçu reste lisible.
    rendreApercuGenerique(corpsHtml) {
      return (corpsHtml || '')
        .replace(/\{\{commune\}\}/g, 'Commune Test')
        .replace(/\{\{url\}\}/g, 'https://plateforme-agora.fr/commune-test/')
        .replace(/\{\{lien_fiche\}\}/g, 'https://plateforme-agora.fr/backoffice/fiche?slug=commune-test&nom=Commune+Test')
        .replace(/\{\{logo\}\}/g, '<div style="font-weight:800;color:#2c5f2d;font-size:22px">Plateforme-Agora</div>')
        .replace(/\{\{signature_photo\}\}/g, '')
        .replace(/\{\{nom_maire\}\}/g, 'Line Evalet Taponat')
        .replace(/\{\{civilite_maire\}\}/g, 'Madame')
        .replace(/\{\{salutation_maire\}\}/g, 'Madame Line Evalet Taponat');
    },

    exec(commande, valeur = null) {
      document.execCommand(commande, false, valeur);
    },
    couleurTexte(couleur) {
      document.execCommand('styleWithCSS', false, true);
      document.execCommand('foreColor', false, couleur);
    },
    surligner(couleur) {
      document.execCommand('styleWithCSS', false, true);
      document.execCommand('hiliteColor', false, couleur);
    },
    // Sélecteur de couleur natif : on mémorise la sélection avant l'ouverture du sélecteur…
    sauvegarderSelection() {
      const sel = window.getSelection();
      selectionSauvegardee = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    },
    // …puis on la restaure avant d'appliquer la couleur choisie.
    restaurerSelection() {
      if (!selectionSauvegardee) return;
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(selectionSauvegardee);
    },
    couleurTexteLibre(couleur) {
      this.restaurerSelection();
      this.couleurTexte(couleur);
    },
    surlignerLibre(couleur) {
      this.restaurerSelection();
      this.surligner(couleur);
    },
    insererVariable(texte) {
      document.execCommand('insertText', false, texte);
    },
    insererLien() {
      // Le prompt fait perdre la sélection dans l'éditeur : on la sauvegarde puis on la restaure.
      const sel = window.getSelection();
      const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
      const url = prompt('Adresse du lien (https://… ou une variable comme {{url}}) :');
      if (!url) return;
      if (range) { sel.removeAllRanges(); sel.addRange(range); }
      // PAS execCommand('createLink', ...) : le navigateur fait passer la valeur par son propre
      // parseur d'URL avant de l'enregistrer. Une variable comme {{url}} y est alors résolue
      // comme un chemin relatif à LA PAGE DU BACKOFFICE elle-même et les accolades sont
      // pourcent-encodées — bug vécu le 2026-08-27 : {{url}} tapé ici a été sauvegardé comme
      // "https://plateforme-agora.fr/backoffice/%7B%7Burl%7D%7D" dans un email déjà envoyé,
      // jamais substitué puisque la sous-chaîne "{{url}}" n'existait plus telle quelle.
      // insertHTML insère la chaîne telle quelle, sans passer par ce parseur.
      const echapper = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const texteSelectionne = range ? range.toString() : '';
      const lien = `<a href="${echapper(url)}">${echapper(texteSelectionne || url)}</a>`;
      document.execCommand('insertHTML', false, lien);
    },
    insererBoutonCta() {
      const bouton = '<a href="{{url}}" style="background:#2c5f2d;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:600;display:inline-block">Découvrir l\'application</a>&nbsp;';
      this.exec('insertHTML', bouton);
    },
    basculerModeEditeur() {
      const ed = document.getElementById('editeur-email');
      if (this.modeEditeurEmail === 'visuel') {
        if (ed) this.modele.corps_html = ed.innerHTML; // récupère le HTML avant de montrer le code
        this.modeEditeurEmail = 'code';
      } else {
        this.modeEditeurEmail = 'visuel';
        if (ed) ed.innerHTML = this.modele.corps_html || ''; // réinjecte dans l'éditeur
      }
    },

    async enregistrerModele() {
      // En mode visuel, on récupère le HTML produit par l'éditeur avant d'enregistrer.
      const ed = document.getElementById('editeur-email');
      if (this.modeEditeurEmail === 'visuel' && ed) this.modele.corps_html = ed.innerHTML;
      this.modeleEnCours = true;
      this.modeleMsg = '';
      try {
        await boFetch('/administration/modeles-presentation/' + this.varianteEditeeId, {
          method: 'PUT',
          body: JSON.stringify({
            nom: this.modele.nom, objet: this.modele.objet, corps_html: this.modele.corps_html,
            preview_text: this.modele.preview_text || null, angle_teste: this.modele.angle_teste || null,
          }),
        });
        await this.rafraichirListeVariantes();
        this.modeleMsg = 'Modèle enregistré.';
      } catch (e) {
        this.modeleMsg = e.message || 'Échec';
      } finally {
        this.modeleEnCours = false;
      }
    },

    async envoyerTestPresentation() {
      this.testPresentationEnCours = true;
      this.testPresentationMsg = '';
      try {
        const r = await boFetch('/administration/email-test-presentation', {
          method: 'POST', body: JSON.stringify({ destinataire: this.testEmailDest }),
        });
        this.testPresentationMsg = `Envoyé à ${r.destinataire} (variante « ${r.variante || '—'} »). Ouvre-le et clique le bouton pour tester le suivi.`;
      } catch (e) {
        this.testPresentationMsg = e.message || 'Échec de l\'envoi';
      } finally {
        this.testPresentationEnCours = false;
      }
    },

    // Envoie la variante actuellement OUVERTE DANS L'ÉDITEUR (pas forcément l'active) — pour
    // relire un test avant d'activer une variante en cours de rédaction.
    async envoyerTestVariante() {
      if (!this.varianteEditeeId) return;
      this.testVarianteEnCours = true;
      this.testVarianteMsg = '';
      try {
        const r = await boFetch('/administration/email-test-presentation', {
          method: 'POST',
          body: JSON.stringify({ destinataire: this.testEmailDest, variante_id: this.varianteEditeeId }),
        });
        this.testVarianteMsg = `Envoyé à ${r.destinataire} (variante « ${r.variante || '—'} »).`;
      } catch (e) {
        this.testVarianteMsg = e.message || 'Échec de l\'envoi';
      } finally {
        this.testVarianteEnCours = false;
      }
    },

    // Vue comparaison (colonnes) : stats déjà chargées à l'init (this.statsVariantes),
    // rapprochées par nom de variante — pas de requête supplémentaire.
    statsPourVariante(nom) {
      return this.statsVariantes.find((v) => v.nom === nom) || null;
    },
    ouvrirEditionVariante(id) {
      this.vueVarianteEmail = 'edition';
      this.chargerVariante(id);
    },

    // Aperçu rendu du corps HTML avec des valeurs d'exemple à la place des variables — même
    // substitution que côté serveur (rendrePresentation dans email-commune.ts), simplifiée
    // puisque c'est un aperçu, pas un envoi réel.
    rendreApercuEmail(corpsHtml) {
      const logo = this.modele.logo_image_url
        ? `<img src="${this.modele.logo_image_url}" style="max-height:56px;max-width:160px;object-fit:contain" alt="" />`
        : '<div style="font-weight:800;color:#2c5f2d;font-size:22px">Plateforme-Agora</div>';
      const signature = this.modele.signature_image_url
        ? `<img src="${this.modele.signature_image_url}" style="width:48px;height:48px;border-radius:50%;object-fit:cover" alt="" />`
        : '';
      return (corpsHtml || '')
        .replace(/\{\{commune\}\}/g, 'Commune Test')
        .replace(/\{\{url\}\}/g, 'https://plateforme-agora.fr/commune-test/')
        .replace(/\{\{lien_fiche\}\}/g, 'https://plateforme-agora.fr/backoffice/fiche?slug=commune-test&nom=Commune+Test')
        .replace(/\{\{logo\}\}/g, logo)
        .replace(/\{\{signature_photo\}\}/g, signature);
    },

    async envoyerEmailTest() {
      this.testEmailEnCours = true;
      this.testEmailMsg = '';
      this.testEmailOk = false;
      try {
        const r = await boFetch('/administration/email-test', {
          method: 'POST', body: JSON.stringify({ destinataire: this.testEmailDest }),
        });
        this.testEmailOk = true;
        this.testEmailMsg = `Email envoyé à ${r.destinataire} (depuis ${r.from}). Vérifie ta boîte de réception et les logs Resend.`;
      } catch (e) {
        this.testEmailMsg = e.message || 'Échec de l\'envoi';
      } finally {
        this.testEmailEnCours = false;
      }
    },
    periodeEnvoi(v) {
      if (!v.premier_envoi_le) return '—';
      const debut = this.formatDate(v.premier_envoi_le);
      const fin = this.formatDate(v.dernier_envoi_le);
      return debut === fin ? debut : debut + ' → ' + fin;
    },
  };
}
