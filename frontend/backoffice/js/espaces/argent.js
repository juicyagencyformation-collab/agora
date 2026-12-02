// frontend/backoffice/js/espaces/argent.js — Espace « Argent » : chiffre d’affaires, toutes les factures, facturation libre.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceArgent() {
  return {
    // ── État ──
    chiffreAffaires: null,
    nouveauDevisLibre: { nom_destinataire: '', adresse_destinataire: '', objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: null, validite_jours: 30 },
    // — Toutes les factures (vue d'ensemble, communes + libres) — voir allerToutesFactures()
    toutesFacturesListe: [],
    filtreFactureStatut: '',
    filtreFactureRecherche: '',
    triFactures: { cle: null, sens: 'desc' },

    // ── Fonctions ──
    // — Chiffre d'affaires : réel (factures encaissées) vs projection (abonnements actifs),
    //   jamais mélangés dans un même total (voir GET /administration/chiffre-affaires). —
    async allerChiffreAffaires() {
      this.vue = 'chiffre_affaires';
      this.erreurChargement = '';
      try {
        this.chiffreAffaires = await boFetch('/administration/chiffre-affaires');
      } catch (e) {
        this.erreurChargement = e.message || "Erreur de chargement du chiffre d'affaires";
      }
    },
    maxCaMois() {
      if (!this.chiffreAffaires) return 0;
      return Math.max(1, ...this.chiffreAffaires.ca_reel.par_mois.map((m) => m.montant));
    },
    libelleMois(cle) {
      const [annee, mois] = cle.split('-').map(Number);
      return new Date(annee, mois - 1, 1).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
    },
    // — Refonte lot 6 (2026-12-02) —
    moisCourt(cle) {
      const [annee, mois] = cle.split('-').map(Number);
      return new Date(annee, mois - 1, 1).toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '');
    },
    libelleStatutDevis(s) {
      return { envoye: 'Envoyé', accepte: 'Accepté', refuse: 'Refusé', expire: 'Expiré' }[s] || s;
    },
    nbFacturesStatut(statut) {
      return this.toutesFacturesListe.filter((f) => !statut || f.statut === statut).length;
    },
    factureEnRetard(f) {
      return !['payee', 'annulee'].includes(f.statut) && !!f.date_echeance && f.date_echeance < new Date().toISOString().slice(0, 10);
    },
    // Aperçu TTC du devis libre en cours de saisie (même arrondi au centime que le serveur).
    apercuTtcDevisLibre() {
      const ht = Number(this.nouveauDevisLibre.montant_ht) || 0;
      const tva = Number(this.nouveauDevisLibre.taux_tva) || 0;
      return Math.round(ht * (1 + tva / 100) * 100) / 100;
    },
    libelleChurnType(t) {
      return t === 'passage_gratuit' ? 'Repassée en gratuit' : t === 'resiliation' ? 'Résiliée' : t;
    },
    async allerFacturationLibre() {
      this.vue = 'facturation_libre';
      this.devisMsg = '';
      try { await this.chargerDevisFactures(null); } catch {}
    },
    async creerDevisLibre() {
      this.devisEnCours = true;
      this.devisMsg = '';
      try {
        await boFetch('/administration/devis', { method: 'POST', body: JSON.stringify(this.nouveauDevisLibre) });
        this.nouveauDevisLibre = { nom_destinataire: '', adresse_destinataire: '', objet: '', montant_ht: '', taux_tva: 0, duree_engagement_mois: null, validite_jours: 30 };
        await this.chargerDevisFactures(null);
        this.devisMsg = 'Devis créé.';
      } catch (e) {
        this.devisMsg = e.message || 'Échec';
      } finally {
        this.devisEnCours = false;
      }
    },

    // — Toutes les factures (vue d'ensemble communes + libres) —
    async chargerToutesFactures() {
      this.toutesFacturesListe = (await boFetch('/administration/factures')).factures;
    },
    async allerToutesFactures() {
      this.vue = 'toutes_factures';
      this.erreurChargement = '';
      try { await this.chargerToutesFactures(); } catch (e) { this.erreurChargement = e.message || 'Erreur de chargement des factures'; }
    },
    statsToutesFactures() {
      const aujourdhui = new Date().toISOString().slice(0, 10);
      const stats = { totalTtc: 0, encaisseTtc: 0, enAttenteTtc: 0, enRetardTtc: 0, enRetardNb: 0 };
      // Montants nets des avoirs : une facture annulée ne compte plus, un avoir partiel réduit
      // le facturé, l'encaissé (il est remboursé) ou ce qui reste à payer.
      for (const f of this.toutesFacturesListe) {
        if (f.statut === 'annulee') continue;
        const net = this.resteFacture(f);
        stats.totalTtc += net;
        if (f.statut === 'payee') {
          stats.encaisseTtc += net;
        } else {
          stats.enAttenteTtc += net;
          if (f.date_echeance && f.date_echeance < aujourdhui) {
            stats.enRetardTtc += net;
            stats.enRetardNb += 1;
          }
        }
      }
      for (const k of ['totalTtc', 'encaisseTtc', 'enAttenteTtc', 'enRetardTtc']) stats[k] = Math.round(stats[k] * 100) / 100;
      return stats;
    },
    // Rouge si en retard ET pas encore payée — une facture payée avec une échéance passée n'a
    // rien d'anormal (réglée après le délai, ou le jour même).
    classeEcheanceFacture(f) {
      if (['payee', 'annulee'].includes(f.statut) || !f.date_echeance) return '';
      return this.classeEcheance(f.date_echeance);
    },
    trierParFacture(cle) {
      if (this.triFactures.cle === cle) {
        this.triFactures.sens = this.triFactures.sens === 'asc' ? 'desc' : 'asc';
      } else {
        this.triFactures = { cle, sens: 'asc' };
      }
    },
    flecheTriFacture(cle) {
      if (this.triFactures.cle !== cle) return '';
      return this.triFactures.sens === 'asc' ? ' ▲' : ' ▼';
    },
    facturesFiltreesTriees() {
      const recherche = this.filtreFactureRecherche.trim().toLowerCase();
      let liste = this.toutesFacturesListe.filter((f) => {
        if (this.filtreFactureStatut && f.statut !== this.filtreFactureStatut) return false;
        if (recherche && !(f.nom_destinataire.toLowerCase().includes(recherche) || f.objet.toLowerCase().includes(recherche) || f.numero.toLowerCase().includes(recherche))) return false;
        return true;
      });
      const { cle, sens } = this.triFactures;
      if (cle) {
        liste = [...liste].sort((a, b) => {
          let va = a[cle], vb = b[cle];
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
      }
      return liste;
    },
    urlExportFactures() {
      return '/api/backoffice/administration/factures-export.csv';
    },
  };
}
