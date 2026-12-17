// frontend/js/mur.js
const EMOJIS_REACTION = { jaime: '👍', jadore: '❤️', utile: '💡' };
let intervalPollingMur;

async function initMur() {
  await chargerMur();
  if (!intervalPollingMur) intervalPollingMur = setInterval(() => chargerMur({ auto: true }), 30_000);
}

// Rechargement automatique (toutes les 30 s) : jamais pendant qu'un habitant écrit un commentaire
// (vécu le 2026-11-27 : la liste redessinée refermait la réponse en cours et effaçait le texte),
// ni quand l'appli est en arrière-plan.
function commentaireEnCours(conteneur) {
  return [...conteneur.querySelectorAll('.form-commentaire input')]
    .some((input) => input === document.activeElement || input.value.trim());
}

// Ce que l'habitant a sous les yeux, à remettre après avoir redessiné la liste : discussions
// ouvertes, brouillons de commentaire, champ où il écrit (et position du curseur).
function lireEtatMur(conteneur) {
  const etat = { ouverts: new Set(), brouillons: {}, focus: null };
  conteneur.querySelectorAll('.carte-post').forEach((carte) => {
    const id = carte.dataset.postId;
    if (!carte.querySelector('.zone-commentaires-repliable').hidden) etat.ouverts.add(id);
    const input = carte.querySelector('.form-commentaire input');
    if (input.value) etat.brouillons[id] = input.value;
    if (input === document.activeElement) etat.focus = { id, debut: input.selectionStart, fin: input.selectionEnd };
  });
  return etat;
}

function restaurerEtatMur(conteneur, etat) {
  conteneur.querySelectorAll('.carte-post').forEach((carte) => {
    const id = carte.dataset.postId;
    if (etat.ouverts.has(id)) carte.ouvrirCommentaires();
    const input = carte.querySelector('.form-commentaire input');
    if (etat.brouillons[id]) input.value = etat.brouillons[id];
    if (etat.focus?.id === id) {
      input.focus({ preventScroll: true });
      try { input.setSelectionRange(etat.focus.debut, etat.focus.fin); } catch { /* champ sans sélection */ }
    }
  });
}

async function chargerMur(options = {}) {
  const conteneur = document.getElementById('liste-posts');
  if (options.auto && (document.hidden || commentaireEnCours(conteneur))) return;
  ajouterHistoriqueModerationMur();
  const res = await appelApi(`/${window.COMMUNE_SLUG}/mur`);
  if (!res.ok) return;
  const { posts } = await res.json();
  // L'habitant a pu commencer à écrire pendant la requête : on ne redessine pas sous ses doigts.
  if (options.auto && commentaireEnCours(conteneur)) return;
  const etat = lireEtatMur(conteneur);
  conteneur.innerHTML = '';
  if (!posts.length) {
    conteneur.innerHTML = `<p class="dechets-vide">Aucun message pour l'instant — soyez le premier à écrire !</p>`;
  }
  posts.forEach((p) => conteneur.appendChild(renderPost(p)));
  restaurerEtatMur(conteneur, etat);
}

function renderPost(post) {
  const el = document.createElement('article');
  el.className = 'carte-post';
  el.dataset.postId = post.id;
  const estMoi = post.user_id === window.USER_ID;
  const estGestionnairePost = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  const dateAffichee = new Date(post.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  // Toutes les actions dans le menu « ··· » (panneau du bas, voir photo-du-jour.js) — 2026-11-30.
  const actions = [
    !estMoi ? `<button type="button" class="btn-signaler-post" ${post.deja_signale ? 'disabled' : ''}>${post.deja_signale ? '🚩 Déjà signalé' : '🚩 Signaler ce message'}</button>` : '',
    estGestionnairePost && !estMoi ? '<button type="button" class="btn-retirer-post">🚫 Retirer (avec motif)…</button>' : '',
    estGestionnairePost && !estMoi ? '<button type="button" class="btn-suspendre-auteur">⏸️ Suspendre l\'auteur…</button>' : '',
    estMoi || estGestionnairePost ? '<button type="button" class="btn-supprimer-post">🗑️ Supprimer</button>' : '',
  ].join('');

  el.innerHTML = `
    <div class="entete-post">
      ${avatarAuteurMur(post.auteur_prenom, post.auteur_nom)}
      <div class="auteur-post">
        <strong>${escapeAttr(post.auteur_prenom)} ${escapeAttr(post.auteur_nom)}</strong>
        <span class="date-post">${dateAffichee}${texteExpiration(post.expire_le)}</span>
      </div>
      ${actions ? `<details class="menu-photo-jour"><summary aria-label="Plus d'actions">···</summary><div class="liste-menu-photo">${actions}</div></details>` : ''}
    </div>
    <p class="contenu-post">${texteAvecLiensCliquables(post.contenu)}</p>
    <div class="pied-post">
      <div class="barre-reactions"></div>
      <button type="button" class="btn-toggle-commentaires"></button>
    </div>
    <div class="zone-commentaires-repliable" hidden>
      <div class="liste-commentaires"></div>
      <form class="form-commentaire"><input type="text" maxlength="500" placeholder="Écrire un commentaire…" aria-label="Écrire un commentaire"><button aria-label="Envoyer">➤</button></form>
    </div>
  `;

  const zoneReactions = el.querySelector('.barre-reactions');
  post.reactions.forEach(({ type, total }) => {
    const btn = document.createElement('button');
    btn.className = `btn-reaction ${post.ma_reaction === type ? 'active' : ''}`;
    btn.textContent = `${EMOJIS_REACTION[type]} ${total}`;
    btn.addEventListener('click', async () => {
      await appelApi(`/${window.COMMUNE_SLUG}/mur/${post.id}/reactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type }),
      });
      chargerMur();
    });
    zoneReactions.appendChild(btn);
  });

  const zoneCommentaires = el.querySelector('.liste-commentaires');
  post.commentaires.forEach((cm) => zoneCommentaires.appendChild(renderCommentaire(post, cm, estGestionnairePost)));

  const zoneRepliable = el.querySelector('.zone-commentaires-repliable');
  const btnCommentaires = el.querySelector('.btn-toggle-commentaires');
  const afficherCommentaires = (ouvert) => {
    zoneRepliable.hidden = !ouvert;
    btnCommentaires.setAttribute('aria-expanded', String(ouvert));
    btnCommentaires.textContent = `💬 ${post.commentaires.length ? `${post.commentaires.length} commentaire${post.commentaires.length > 1 ? 's' : ''}` : 'Répondre'} ${ouvert ? '▴' : '▾'}`;
  };
  afficherCommentaires(false);
  btnCommentaires.addEventListener('click', () => afficherCommentaires(zoneRepliable.hidden));
  // Utilisé par restaurerEtatMur : la discussion reste ouverte après un rechargement.
  el.ouvrirCommentaires = () => afficherCommentaires(true);

  el.querySelector('.form-commentaire').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    if (!input.value.trim()) return;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/mur/${post.id}/commentaires`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contenu: input.value.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { afficherToastMessage(typeof data.erreur === 'string' ? data.erreur : 'Commentaire non envoyé.', 'erreur'); return; }
    if (data.masque) afficherToastMessage(data.message, 'info');
    input.value = '';
    chargerMur();
  });

  el.querySelector('.btn-signaler-post')?.addEventListener('click', async () => {
    if (!confirm('Signaler ce message comme inapproprié ? Il sera masqué en attente de revue par la mairie.')) return;
    await appelApi(`/${window.COMMUNE_SLUG}/mur/${post.id}/signaler`, { method: 'POST' });
    chargerMur();
  });

  // Retrait MOTIVÉ (DSA art. 17) et suspension de l'auteur (migration 125) : motif envoyé par email.
  const extrait = String(post.contenu).slice(0, 60);
  el.querySelector('.btn-retirer-post')?.addEventListener('click', () => ouvrirModaleRetrait('mur', { id: post.id, titre: extrait }, chargerMur));
  el.querySelector('.btn-suspendre-auteur')?.addEventListener('click', () => ouvrirModaleSuspensionHabitant(
    { id: post.user_id, nom: `${post.auteur_prenom} ${post.auteur_nom}`.trim() }, chargerMur));

  el.querySelector('.btn-supprimer-post')?.addEventListener('click', async () => {
    if (!confirm('Supprimer ce message ?')) return;
    if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/mur/${post.id}`, 'Message supprimé.')) return;
    chargerMur();
  });

  return el;
}

// Initiales dans un rond de couleur stable par personne (comme le trombinoscope du conseil).
function avatarAuteurMur(prenom, nom, classe = 'avatar-post-mur') {
  const texte = `${prenom || ''} ${nom || ''}`;
  let h = 0;
  for (const c of texte) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  // Initiale en blanc : chaque teinte tient au moins 4,5:1 (audit RGAA lot 6). Même nombre de
  // couleurs qu'avant, pour qu'un habitant garde sa teinte habituelle.
  const couleurs = ['#2C5F6E', '#5C7A4E', '#A0561A', '#6B35A0', '#C0392B', '#3A7482', '#7A6448', '#277A4C', '#9A5E10'];
  const ini = `${(prenom || '').charAt(0)}${(nom || '').charAt(0)}`.toUpperCase();
  return `<span class="${classe}" style="background:${couleurs[h % couleurs.length]}" aria-hidden="true">${escapeAttr(ini)}</span>`;
}

// « · disparaît dans 18 h » (le mur est éphémère : 24 ou 48 h selon la commune ; rien pour la démo,
// expire_le absent). Arrondi à l'heure supérieure, la purge passant toutes les heures.
function texteExpiration(expireLe) {
  if (!expireLe) return '';
  const heures = Math.ceil((new Date(expireLe).getTime() - Date.now()) / 3600000);
  if (heures <= 1) return ' · disparaît dans moins d\'une heure';
  return ` · disparaît dans ${heures} h`;
}

// Un commentaire et ses actions (migration 124, règle n°4) : son auteur et la mairie le suppriment,
// les autres habitants le signalent (masqué aussitôt) ; la mairie voit les masqués et tranche.
function renderCommentaire(post, cm, estGestionnaire) {
  const p = document.createElement('div');
  p.className = 'commentaire';
  const masque = cm.statut === 'masquee';
  const badge = !masque ? ''
    : cm.motif_retrait ? `<span class="badge-categorie-article badge-retire">🚫 Retiré : ${escapeAttr(cm.motif_retrait)}</span>`
      : cm.masque_auto ? '<span class="badge-categorie-article badge-masque">🤖 Masqué par le filtre automatique</span>'
        : '<span class="badge-categorie-article badge-masque">⚠️ Masqué (signalé)</span>';
  const actions = [
    masque && estGestionnaire ? '<button type="button" data-action="retablir">↩️ Rétablir le commentaire</button>' : '',
    !cm.est_moi && !estGestionnaire && !cm.deja_signale ? '<button type="button" data-action="signaler">🚩 Signaler ce commentaire</button>' : '',
    estGestionnaire && !cm.est_moi && !cm.motif_retrait ? '<button type="button" data-action="retirer">🚫 Retirer (avec motif)…</button>' : '',
    estGestionnaire && !cm.est_moi ? '<button type="button" data-action="suspendre">⏸️ Suspendre l\'auteur…</button>' : '',
    cm.est_moi || estGestionnaire ? '<button type="button" data-action="supprimer">🗑️ Supprimer</button>' : '',
  ].join('');
  // Bulle façon messagerie : avatar, nom en gras, texte ; actions dans un petit « ··· » (2026-11-30).
  p.innerHTML = `${avatarAuteurMur(cm.auteur_prenom, cm.auteur_nom, 'avatar-commentaire-mur')}
    <div class="bulle-commentaire"><strong>${escapeAttr(cm.auteur_prenom)} ${escapeAttr(cm.auteur_nom)}</strong> ${texteAvecLiensCliquables(cm.contenu)}${badge}</div>
    ${actions ? `<details class="menu-photo-jour menu-commentaire"><summary aria-label="Actions sur ce commentaire">···</summary><div class="liste-menu-photo">${actions}</div></details>` : ''}`;
  const base = `/${window.COMMUNE_SLUG}/mur/${post.id}/commentaires/${cm.id}`;
  p.querySelector('[data-action="signaler"]')?.addEventListener('click', async () => {
    if (!confirm('Signaler ce commentaire comme inapproprié ? Il sera masqué en attendant la revue de la mairie.')) return;
    const res = await appelApi(`${base}/signaler`, { method: 'POST' });
    if (res.ok) afficherToastMessage('Merci, la mairie va vérifier ce commentaire.');
    chargerMur();
  });
  p.querySelector('[data-action="supprimer"]')?.addEventListener('click', async () => {
    if (!confirm('Supprimer ce commentaire ?')) return;
    if (!await supprimerAvecMessage(base, 'Commentaire supprimé.')) return;
    chargerMur();
  });
  p.querySelector('[data-action="retirer"]')?.addEventListener('click', () =>
    ouvrirModaleRetrait('mur', { id: `${post.id}/commentaires/${cm.id}`, titre: String(cm.contenu).slice(0, 60) }, chargerMur));
  p.querySelector('[data-action="suspendre"]')?.addEventListener('click', () =>
    ouvrirModaleSuspensionHabitant({ id: cm.user_id, nom: `${cm.auteur_prenom} ${cm.auteur_nom}`.trim() }, chargerMur));
  p.querySelector('[data-action="retablir"]')?.addEventListener('click', async () => {
    await appelApi(`${base}/restaurer`, { method: 'PATCH' });
    chargerMur();
  });
  return p;
}

// Fait défiler jusqu'à un message précis (venant d'un lien de notification).
function ouvrirPostParId(id) {
  const carte = document.querySelector(`[data-post-id="${id}"]`);
  if (!carte) return;
  carte.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function initFormulaireMur() {
  const btn = document.getElementById('btn-ouvrir-creation-mur');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleCreationMur());
}

// « 🛡️ Décisions de modération » (retraits, suspensions du mur…), pour la mairie seulement : posé au
// premier affichage du mur (le rôle est alors connu), une seule fois.
function ajouterHistoriqueModerationMur() {
  if (typeof estGestionnaireModeration !== 'function' || !estGestionnaireModeration() || document.getElementById('btn-historique-moderation-mur')) return;
  const histo = boutonHistoriqueModeration();
  histo.id = 'btn-historique-moderation-mur';
  histo.className = 'filtre-categorie-btn pastille-outil';
  histo.textContent = '🛡️ Modération';
  const ligne = document.createElement('div');
  ligne.className = 'pastilles-exploration outils-mur';
  ligne.appendChild(histo);
  document.getElementById('liste-posts')?.before(ligne);
}

function ouvrirModaleCreationMur() {
  const html = `
    <form id="form-modale-mur">
      <textarea id="contenu-post-mur-modale" placeholder="Quoi de neuf dans le village ?" maxlength="2000" required></textarea>
      <button type="submit">Publier</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('Écrire sur le mur', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  corps.querySelector('#form-modale-mur').addEventListener('submit', async (e) => {
    e.preventDefault();
    const contenu = corps.querySelector('#contenu-post-mur-modale').value.trim();
    if (!contenu) return;

    const res = await publierPost(contenu);
    if (res.ok) {
      const donnees = await res.clone().json();
      if (donnees.masque) afficherToastMessage(donnees.message, 'info');
      else traiterRecompense(donnees);
      fermerModaleFormulaire(overlay);
    } else {
      const data = await res.json().catch(() => ({}));
      // Message du serveur en clair (ex. « Limite atteinte : 5 messages par jour… »).
      alert(typeof data.erreur === 'string' ? data.erreur : 'Erreur de publication');
    }
  });
}

async function publierPost(contenu) {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/mur`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contenu }),
  });
  if (res.ok) chargerMur();
  return res;
}
