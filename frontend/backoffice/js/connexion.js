// frontend/backoffice/js/connexion.js — logique Alpine de la page de connexion staff.
// Double authentification « une fois par jour » (worker/src/backoffice/auth.ts) : le mot de passe
// donne un jeton de connexion en attente, le code reçu par email ouvre la session jusqu'au
// lendemain 5 h. À l'ouverture (2026-12-18), la page vérifie d'abord la session : déjà connecté →
// backoffice directement (raccourci qui pointe sur cette page : ni code, ni email) ; session valide
// mais code du jour expiré → code envoyé tout de suite, sans redemander le mot de passe ; sinon,
// email et mot de passe.
function connexionBackoffice() {
  return {
    etape: 'verification',
    email: '',
    password: '',
    code: '',
    jeton: null,
    emailMasque: '',
    chargement: false,
    erreur: '',
    async init() {
      try {
        const etat = await etatSession();
        if (etat === 'ok') { location.replace('/backoffice/'); return; }
        if (etat === 'code') { this.passerAuCode(await boFetch('/auth/demander-code', { method: 'POST' })); return; }
      } catch (e) {
        // Session réellement expirée (ou plus de cookie) : connexion complète.
        this.erreur = e.status === 401 ? '' : (e.message || '');
      }
      this.etape = 'identifiants';
    },
    passerAuCode(reponse) {
      // Code du jour encore valable (le serveur n'a rien envoyé) : directement au backoffice.
      if (reponse.session_valide) { location.replace('/backoffice/'); return; }
      this.jeton = reponse.jeton;
      this.emailMasque = reponse.email_masque;
      this.etape = 'code';
      this.$nextTick(() => this.$refs.code?.focus());
    },
    async connecter() {
      this.erreur = '';
      this.chargement = true;
      try {
        const reponse = await boFetch('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: this.email, password: this.password }),
        });
        if (reponse.double_authentification) this.passerAuCode(reponse);
        else location.href = '/backoffice/';
      } catch (e) {
        this.erreur = e.message || 'Connexion impossible';
      } finally {
        this.chargement = false;
      }
    },
    async validerCode() {
      this.erreur = '';
      this.chargement = true;
      try {
        await boFetch('/auth/login/code', { method: 'POST', body: JSON.stringify({ jeton: this.jeton, code: this.code.replace(/\s/g, '') }) });
        location.href = '/backoffice/';
      } catch (e) {
        this.erreur = e.message || 'Code refusé';
      } finally {
        this.chargement = false;
      }
    },
    async renvoyer() {
      this.erreur = '';
      try {
        await boFetch('/auth/login/renvoyer-code', { method: 'POST', body: JSON.stringify({ jeton: this.jeton }) });
        this.erreur = 'Nouveau code envoyé.';
      } catch (e) {
        this.erreur = e.message || 'Envoi impossible';
      }
    },
  };
}
