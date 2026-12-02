// frontend/backoffice/js/espaces/tarifs.js — Calcul des prix (formules Autonomie / Accompagné ; Premium = ancienne formule, avant le 2026-10-08, gardée pour les communes qui l'ont) partagé par la fiche, le dossier et les réglages.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceTarifs() {
  return {
    // ── État ──
    // Ne sert plus qu'à recalculer le prix d'une commune déjà engagée sur 3 ans (mois offerts) — la
    // grille par tranches et le réglage des mois offerts ont été retirés des Réglages le 2026-11-04.
    grilleTarifaire: { tranches: [], mois_offerts_3ans: 0 },
    baremeTarifaire: {
      taux_base: 0, seuil_degressif: 0, taux_degressif: 0,
      prix_plancher: 0, supplement_accompagne: 0, prix_patrimoine_premium: 0, seuil_devis: 5000, seuil_gratuite: 100,
    },

    // ── Fonctions ──
    // Calcul du barème au nombre d'habitants — reproduit la formule de tarification.ts/accueil.html
    // (voir le commentaire en tête de tarification.ts pour la liste des copies). Paramétré par
    // habitants plutôt que lié à un seul champ : réutilisé à la fois par l'aperçu live du tiroir
    // tarification (calculerXxxPreview ci-dessous) ET par la suggestion de prix sur la fiche
    // commune / le formulaire de devis (calculerPrixFormule, preremplirDevis).
    calculerPrixAutonomie(habitants) {
      const b = this.baremeTarifaire;
      const hab = Math.max(0, Math.floor(Number(habitants)) || 0);
      if (this.estGratuitAVie(hab)) return 0;
      const seuil = Number(b.seuil_degressif) || 0;
      const brut = Math.min(hab, seuil) * (Number(b.taux_base) || 0)
        + Math.max(0, hab - seuil) * (Number(b.taux_degressif) || 0);
      return Math.max(brut, Number(b.prix_plancher) || 0);
    },
    calculerPrixAccompagne(habitants) {
      return this.calculerPrixAutonomie(habitants) + (Number(this.baremeTarifaire.supplement_accompagne) || 0);
    },
    // Autonomie gratuite à vie sous le seuil des Réglages (tarification.ts, estGratuitAVie) ;
    // population inconnue (0) : jamais gratuite par défaut.
    estGratuitAVie(habitants) {
      const hab = Math.floor(Number(habitants)) || 0;
      return hab > 0 && hab < (Number(this.baremeTarifaire.seuil_gratuite) || 0);
    },
    // premiereAnnee : la chasse au trésor (prix_patrimoine_premium) n'est facturée qu'une fois,
    // à la création — un renouvellement Premium ne la doit plus (voir tarification.ts).
    calculerPrixPremium(habitants, premiereAnnee) {
      const accompagne = this.calculerPrixAccompagne(habitants);
      return premiereAnnee ? accompagne + (Number(this.baremeTarifaire.prix_patrimoine_premium) || 0) : accompagne;
    },
    // null pour 'personnalise' ou vide : aucune suggestion possible, prix 100% libre.
    calculerPrixFormule(formule, habitants, premiereAnnee) {
      if (formule === 'autonomie') return this.calculerPrixAutonomie(habitants);
      if (formule === 'accompagne') return this.calculerPrixAccompagne(habitants);
      if (formule === 'premium') return this.calculerPrixPremium(habitants, premiereAnnee);
      return null;
    },
    libelleFormule(formule) {
      return { gratuit: 'Gratuit', autonomie: 'Autonomie', accompagne: 'Accompagné', premium: 'Premium' }[formule] || 'Personnalisé';
    },
  };
}
