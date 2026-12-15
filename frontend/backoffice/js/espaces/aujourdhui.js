// frontend/backoffice/js/espaces/aujourdhui.js — « 🎯 Aujourd’hui » : appels du jour, mairies à présenter, anomalies, tâches, quota Resend.
// Découpé de js/app.js le 2026-12-02 (code déplacé tel quel, comportement inchangé). backoffice()
// (js/app.js) fusionne cet objet dans l’état Alpine unique : `this` y désigne TOUT l’état, donc
// une fonction d’ici peut lire l’état ou appeler une fonction d’un autre espace.
function espaceAujourdhui() {
  return {
    // ── État ──
    // Quota Resend (GET /quota-resend, migration 113) : relu toutes les 2 min tant que la page
    // « Aujourd'hui » est affichée et l'onglet visible — voir chargerQuotaResend().
    quotaResend: null,
    minuteurQuotaResend: null,
    // Tableau de bord "Aujourd'hui" — n'a besoin que de ces deux-là en propre : échéances et
    // emails rejetés réutilisent tels quels echeances/facturesEnAttente/
    // emailsRejetes, déjà chargés à chaque boot par chargerCommunes()
    // (dernier appel de init()) — pas la peine de les refetcher en double pour cette vue.
    ajProspectsRelance: [],
    // File d'appels (GET /prospection/appels-du-jour) : communes proches d'Eaucourt, 15 affichées
    // par défaut. Le rayon choisi est mémorisé sur cet appareil (simple confort).
    ajAppels: [],
    ajAppelsRayon: (() => { try { return Number(localStorage.getItem('bo_rayon_appels')) || 30; } catch { return 30; } })(),
    ajAppelsTous: false,
    ajAppelsErreur: '',
    ajVillagesEveilles: [], // « 🌅 Mairie à présenter » — GET /prospection/villages-eveilles (migration 130)
    ajProspectsPerdusRelance: [], // refus dus aujourd'hui — voir GET /prospects-perdus-a-relancer
    ajDateAujourdhui: '',
    ajEmailsRecus: [],
    ajAnomalies: [], // incohérences forfait/formule/convention/DPA — voir backoffice/suivi-communes.ts

    // ── Fonctions ──
    // — Tableau de bord "Aujourd'hui" — regroupe prospects à relancer + réponses reçues (propres
    // à cette vue) avec échéances/onboarding bloqué/emails rejetés (déjà chargés par
    // chargerCommunes(), voir le commentaire sur ajProspectsRelance). Rappelée aussi bien depuis
    // init() (pour que le badge du menu soit à jour partout, pas seulement une fois la vue
    // visitée) que depuis allerAujourdhui() (pour un état frais à chaque visite). —
    // Suivi du quota Resend en tête d'« Aujourd'hui ». Une lecture = 1 lecture en base
    // (backoffice/quota-resend.ts) ; relu toutes les 2 min seulement si la page est visible.
    async chargerQuotaResend() {
      try { this.quotaResend = await boFetch('/quota-resend'); } catch { this.quotaResend = null; }
      this.minuteurQuotaResend ??= setInterval(() => {
        if (this.vue === 'aujourdhui' && !document.hidden) this.chargerQuotaResend();
      }, 2 * 60 * 1000);
    },
    // Carte complète du quota en haut d'« Aujourd'hui » seulement si un compteur passe à l'orange
    // ou au rouge, ou si Resend a refusé un envoi ; sinon une ligne discrète en bas de page.
    quotaEnAlerte() {
      const q = this.quotaResend;
      if (!q) return false;
      if (q.refus) return true;
      return [['jour', 'limite_jour'], ['mois', 'limite_mois']]
        .some(([v, l]) => q[v] !== null && q[v] !== undefined && q[l] && this.niveauQuota(q[v], q[l]) !== 'vert');
    },
    // Rubriques d'« Aujourd'hui » sans rien à traiter : résumées en une ligne « ✓ À jour ».
    rubriquesAJour() {
      return [
        [this.echeances.length + this.facturesEnAttente.length, 'facturation'],
        [this.ajEmailsRecus.length, 'réponses reçues'],
        [this.ajProspectsPerdusRelance.length, 'refus à relancer'],
        [this.ajAnomalies.length, 'anomalies'],
        [this.tachesVisibles().length, 'tâches'],
        [this.geoBoTotal(), 'géocachettes'],
      ].filter(([n]) => n === 0).map(([, lib]) => lib);
    },
    // — Bannière d'« Aujourd'hui » (refonte lot 1, 2026-12-02) —
    salutation() {
      const prenom = String(this.staff?.nom || '').trim().split(/\s+/)[0];
      const heure = new Date().getHours();
      return (heure >= 18 || heure < 5 ? 'Bonsoir' : 'Bonjour') + (prenom ? ' ' + prenom : '');
    },
    dateDuJour() {
      const d = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return d.charAt(0).toUpperCase() + d.slice(1);
    },
    // Un raccourci par rubrique non vide, dans l'ordre de la page ; `ton` = couleur de la pastille,
    // `tiroir` = clé du tiroir à rouvrir s'il a été replié (anomalies, tâches).
    resumeAujourdhui() {
      const n = (x) => x.length;
      return [
        { cible: 'aj-eveil', icone: '🌅', libelle: 'mairie(s) à présenter', n: n(this.ajVillagesEveilles), ton: 'orange' },
        { cible: 'aj-appels', icone: '📞', libelle: 'appel(s)', n: Math.min(n(this.ajAppels), 15), ton: 'vert' },
        { cible: 'aj-anomalies', icone: '⚠', libelle: 'anomalie(s)', n: n(this.anomaliesParCommune()), ton: 'rouge', tiroir: 'aj_anomalies_ferme' },
        { cible: 'aj-taches', icone: '✅', libelle: 'tâche(s)', n: n(this.tachesVisibles()), ton: 'bleu', tiroir: 'aj_taches_ferme' },
        { cible: 'aj-facturation', icone: '💰', libelle: 'facturation', n: n(this.echeances) + n(this.facturesEnAttente), ton: 'orange' },
        { cible: 'aj-reponses', icone: '📥', libelle: 'réponse(s)', n: n(this.ajEmailsRecus), ton: 'bleu' },
        { cible: 'aj-refus', icone: '🕓', libelle: 'refus à relancer', n: n(this.ajProspectsPerdusRelance), ton: 'violet' },
        { cible: 'aj-geocachettes', icone: '📦', libelle: 'géocachette(s) / objet(s)', n: this.geoBoTotal(), ton: 'vert' },
      ].filter((r) => r.n > 0);
    },
    allerABloc(r) {
      if (r.tiroir && this.tiroirsOuverts[r.tiroir]) this.toggleTiroir(r.tiroir); // rouvre un tiroir replié
      this.$nextTick(() => document.getElementById(r.cible)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    },
    // Objectif « village éveillé » renvoyé par le serveur (seuilsEveil, worker/src/lib/eveil-village.ts).
    objectifEveil(v) {
      return Math.max(1, v.objectif || v.habitants || 1);
    },
    niveauQuota(utilise, limite) {
      const part = (utilise ?? 0) / limite;
      return part >= 0.9 ? 'rouge' : part >= 0.7 ? 'orange' : 'vert';
    },
    async chargerAujourdhui() {
      this.chargerQuotaResend(); // pas de await : indépendant du reste du tableau de bord
      this.chargerGeocachettesBo(); // idem : file des géocachettes à valider (js/espaces/geocachettes.js)
      try {
        const [relance, perdus, recus] = await Promise.all([
          boFetch('/prospection/prospects-a-relancer'),
          boFetch('/prospection/prospects-perdus-a-relancer'),
          boFetch('/prospection/emails-recus?traite=0'),
        ]);
        this.ajProspectsRelance = relance.prospects;
        this.ajProspectsPerdusRelance = perdus.prospects;
        this.ajDateAujourdhui = relance.aujourdhui;
        this.ajEmailsRecus = recus.emails;
      } catch {}
      await this.chargerAppelsDuJour();
      // À part : une anomalie qui échoue à se calculer ne doit pas vider le reste de la page.
      try { this.ajAnomalies = (await boFetch('/suivi/anomalies')).anomalies; } catch {}
      await this.chargerSuivi();
    },
    async chargerSuivi() {
      try { this.suivi = await boFetch('/suivi/communes-suivies'); } catch {}
    },
    dateDans(jours) {
      return new Date(Date.now() + jours * 86400000).toISOString().slice(0, 10);
    },
    // Tâches à afficher : une par commune (sa prochaine action), sauf celles masquées (« Fait » ou
    // reportées) jusqu'à une date pas encore atteinte. L'administratif des abonnées passe en premier.
    tachesVisibles() {
      if (!this.suivi) return [];
      const aujourdhui = this.dateDans(0);
      const priorite = { a_renouveler: 0, abonnee: 1, prise_en_main: 2, espace_ouvert: 3, active: 4 };
      return this.suivi.communes
        .filter((c) => c.tache && !(c.tache.masquee_jusqu_au && c.tache.masquee_jusqu_au > aujourdhui))
        .sort((a, b) => (priorite[a.parcours.etape] ?? 9) - (priorite[b.parcours.etape] ?? 9) || a.nom.localeCompare(b.nom));
    },
    async agirTache(c, action, extra = {}) {
      try {
        await boFetch('/suivi/taches', { method: 'PUT', body: JSON.stringify({ cle: c.tache.cle, action, ...extra }) });
        await this.chargerSuivi();
      } catch (e) {
        alert(e.message || 'Action impossible');
      }
    },
    async ouvrirTache(c) {
      await this.ouvrirFiche(c.id);
      if (c.parcours.onglet) this.ongletFiche = c.parcours.onglet;
    },
    // Une ligne par commune (les anomalies arrivent une par problème, déjà triées par gravité) :
    // gravité affichée = la plus haute de la commune.
    anomaliesParCommune() {
      const groupes = new Map();
      for (const a of this.ajAnomalies) {
        const cle = a.commune_id || 'global';
        if (!groupes.has(cle)) groupes.set(cle, { cle, commune_id: a.commune_id, nom: a.commune_nom || 'Toutes les communes', slug: a.commune_slug, gravite: a.gravite, messages: [] });
        groupes.get(cle).messages.push(a.message);
      }
      return [...groupes.values()];
    },
    // À part : une file d'appels indisponible ne doit pas vider le reste du tableau de bord.
    async chargerAppelsDuJour() {
      try {
        const [r, v] = await Promise.all([
          boFetch('/prospection/appels-du-jour?rayon_km=' + this.ajAppelsRayon),
          boFetch('/prospection/villages-eveilles').catch(() => ({ villages: [] })),
        ]);
        this.ajAppels = r.appels;
        this.ajVillagesEveilles = v.villages || [];
        this.ajAppelsErreur = '';
      } catch (e) {
        this.ajAppelsErreur = e.message || 'File d\'appels indisponible';
      }
    },
    changerRayonAppels() {
      try { localStorage.setItem('bo_rayon_appels', String(this.ajAppelsRayon)); } catch {}
      this.ajAppelsTous = false;
      this.chargerAppelsDuJour();
    },
    appelsAffiches() {
      return this.ajAppelsTous ? this.ajAppels : this.ajAppels.slice(0, 15);
    },
    // Le badge compte ce qui est réellement à faire aujourd'hui : les 15 appels du jour, pas
    // l'arriéré de relances par email (jusqu'à 200 lignes, laissé par les envois d'août), ni les
    // emails rejetés (bounces des mêmes envois, ~200) — prospection par téléphone depuis le
    // 2026-11-19 ; les deux blocs restent affichés dans « Aujourd'hui », juste hors du compteur.
    totalAujourdhui() {
      return Math.min(this.ajAppels.length, 15) + this.ajVillagesEveilles.length + this.ajProspectsPerdusRelance.length + this.ajEmailsRecus.length + this.echeances.length
        + this.facturesEnAttente.length + this.ajAnomalies.length
        + this.tachesVisibles().length + this.geoBoTotal();
    },
  };
}
