// frontend/backoffice/js/espaces/rituels.js — « ☀️ Rituels du jour » : question du jour et quiz, nationaux,
// gérés en base depuis le 2026-12-02 (migration 134). Serveur : worker/src/backoffice/rituels.ts.
// Le contenu d'un jour est figé au premier affichage dans l'app : ce qui est posé aujourd'hui est
// verrouillé, et une question n'est jamais supprimée (masquée), car des réponses y sont rattachées.
// backoffice() (js/app.js) fusionne cet objet dans l'état Alpine unique.
function espaceRituels() {
  return {
    // ── État ──
    rit: null,
    ritOnglet: 'questions', // 'questions' | 'quiz'
    ritRecherche: '',
    ritFiltre: 'toutes', // 'toutes' | 'actives' | 'masquees' | 'jamais'
    ritLimite: 50,
    ritForm: null, // { type, id|null, question, choix[], bonne, info, position }
    ritErreur: '',
    ritEnCours: false,

    // ── Fonctions ──
    async allerRituels() {
      this.vue = 'rituels';
      await this.chargerRituels();
    },
    async chargerRituels() {
      this.erreurChargement = '';
      try {
        this.rit = await boFetch('/rituels');
      } catch (e) {
        this.rit = null;
        this.erreurChargement = e.message || 'Chargement impossible';
      }
    },
    changerOngletRituels(onglet) {
      this.ritOnglet = onglet;
      this.ritLimite = 50;
      this.ritForm = null;
    },
    // Liste de l'onglet, filtrée (recherche sans accents, statut), dans l'ordre de passage.
    ritListe() {
      if (!this.rit) return [];
      const sansAccent = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const q = sansAccent(this.ritRecherche).trim();
      return this.rit[this.ritOnglet]
        .map((l, i) => ({ ...l, numero: i + 1 }))
        .filter((l) => this.ritFiltre === 'toutes'
          || (this.ritFiltre === 'actives' && !l.masquee)
          || (this.ritFiltre === 'masquees' && l.masquee)
          || (this.ritFiltre === 'jamais' && !l.servie_le && !l.masquee))
        .filter((l) => !q || sansAccent(l.question + ' ' + l.choix.join(' ') + ' ' + (l.info || '')).includes(q));
    },
    ritListeAffichee() {
      return this.ritListe().slice(0, this.ritLimite);
    },
    ritModifiable() {
      return this.rit?.source === 'base' && this.estAdmin();
    },
    libellePassage(l) {
      if (l.aujourdhui) return '🔒 Posée aujourd’hui';
      return l.servie_le ? 'Posée le ' + this.formatDate(l.servie_le) : 'Jamais posée';
    },
    ouvrirAjoutRituel() {
      const quiz = this.ritOnglet === 'quiz';
      this.ritErreur = '';
      this.ritForm = { type: this.ritOnglet, id: null, question: '', choix: quiz ? ['', '', ''] : ['', ''], bonne: 0, info: '', position: 'fin' };
    },
    modifierRituel(l) {
      this.ritErreur = '';
      this.ritForm = { type: this.ritOnglet, id: l.id, question: l.question, choix: [...l.choix], bonne: l.bonne ?? 0, info: l.info || '', position: 'fin', dejaPosee: l.servie_le };
      this.$nextTick(() => document.getElementById('rit-formulaire')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    },
    async enregistrerRituel() {
      const f = this.ritForm;
      if (!f) return;
      this.ritEnCours = true;
      this.ritErreur = '';
      const corps = { question: f.question, choix: f.choix.map((c) => c.trim()).filter((c, i) => f.type === 'quiz' || c || i < 2) };
      if (f.type === 'quiz') Object.assign(corps, { bonne: Number(f.bonne), info: f.info });
      if (!f.id) corps.position = f.position;
      try {
        await boFetch('/rituels/' + f.type + (f.id ? '/' + f.id : ''), { method: f.id ? 'PUT' : 'POST', body: JSON.stringify(corps) });
        this.ritForm = null;
        await this.chargerRituels();
      } catch (e) {
        this.ritErreur = e.message || 'Enregistrement impossible';
      } finally {
        this.ritEnCours = false;
      }
    },
    async actionRituel(l, action) {
      if (action === 'masquer' && !confirm('Masquer cette question ? Elle ne sera plus posée (vous pourrez la réafficher).')) return;
      try {
        await boFetch('/rituels/' + this.ritOnglet + '/' + l.id + '/' + action, { method: 'POST' });
        await this.chargerRituels();
      } catch (e) {
        alert(e.message || 'Action impossible');
      }
    },
  };
}
