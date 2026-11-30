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

  el.innerHTML = `
    <div class="entete-post">
      <strong>${escapeAttr(post.auteur_prenom)} ${escapeAttr(post.auteur_nom)}</strong>
      <span class="date-post">${dateAffichee}${texteExpiration(post.expire_le)}</span>
    </div>
    <p class="contenu-post">${texteAvecLiensCliquables(post.contenu)}</p>
    <div class="barre-reactions"></div>
    <button type="button" class="btn-toggle-commentaires">💬 ${post.commentaires.length ? `${post.commentaires.length} commentaire${post.commentaires.length > 1 ? 's' : ''}` : 'Répondre'} ▾</button>
    <div class="zone-commentaires-repliable" hidden>
      <div class="liste-commentaires"></div>
      <form class="form-commentaire"><input type="text" maxlength="500" placeholder="Commenter..."><button>Envoyer</button></form>
    </div>
    <div class="actions-admin" style="margin-top:8px;">
      ${!estMoi ? `<button class="btn-signaler-post" ${post.deja_signale ? 'disabled' : ''}>${post.deja_signale ? 'Signalé' : '🚩 Signaler'}</button>` : ''}
      ${estMoi || estGestionnairePost ? '<button class="btn-supprimer-post">Supprimer</button>' : ''}
    </div>
    ${estGestionnairePost && !estMoi ? `<div class="actions-moderation">
      <button type="button" class="lien-discret btn-retirer-post">🚫 Retirer…</button>
      <button type="button" class="lien-discret btn-suspendre-auteur">⏸️ Suspendre l'auteur…</button>
    </div>` : ''}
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
    btnCommentaires.textContent = `💬 ${post.commentaires.length ? `${post.commentaires.length} commentaire${post.commentaires.length > 1 ? 's' : ''}` : 'Répondre'} ${ouvert ? '▲' : '▾'}`;
  };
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
    await appelApi(`/${window.COMMUNE_SLUG}/mur/${post.id}`, { method: 'DELETE' });
    chargerMur();
  });

  return el;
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
  p.innerHTML = `<strong>${escapeAttr(cm.auteur_prenom)} ${escapeAttr(cm.auteur_nom)}</strong> ${texteAvecLiensCliquables(cm.contenu)}
    ${badge}
    <span class="actions-commentaire">
      ${masque && estGestionnaire ? '<button type="button" class="lien-discret" data-action="retablir">Rétablir</button>' : ''}
      ${estGestionnaire && !cm.est_moi && !cm.motif_retrait ? '<button type="button" class="lien-discret" data-action="retirer">Retirer…</button>' : ''}
      ${estGestionnaire && !cm.est_moi ? '<button type="button" class="lien-discret" data-action="suspendre">Suspendre l\'auteur…</button>' : ''}
      ${cm.est_moi || estGestionnaire ? '<button type="button" class="lien-discret" data-action="supprimer">Supprimer</button>' : ''}
      ${!cm.est_moi && !estGestionnaire && !cm.deja_signale ? '<button type="button" class="lien-discret" data-action="signaler">Signaler</button>' : ''}
    </span>`;
  const base = `/${window.COMMUNE_SLUG}/mur/${post.id}/commentaires/${cm.id}`;
  p.querySelector('[data-action="signaler"]')?.addEventListener('click', async () => {
    if (!confirm('Signaler ce commentaire comme inapproprié ? Il sera masqué en attendant la revue de la mairie.')) return;
    const res = await appelApi(`${base}/signaler`, { method: 'POST' });
    if (res.ok) afficherToastMessage('Merci, la mairie va vérifier ce commentaire.');
    chargerMur();
  });
  p.querySelector('[data-action="supprimer"]')?.addEventListener('click', async () => {
    if (!confirm('Supprimer ce commentaire ?')) return;
    await appelApi(base, { method: 'DELETE' });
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
  histo.style.margin = '0 0 10px';
  document.getElementById('liste-posts')?.before(histo);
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
