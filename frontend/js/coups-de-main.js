// frontend/js/coups-de-main.js
const LABELS_CATEGORIE = {
  bricolage: 'Bricolage', jardinage: 'Jardinage', garde_enfants: "Garde d'enfants",
  transport: 'Transport', courses: 'Courses', informatique: 'Informatique',
  cuisine: 'Cuisine', autre: 'Autre',
};

// Couleur de thème par catégorie : liseré de la carte + teinte du badge.
const COULEURS_CATEGORIE = {
  bricolage: '#E8833A', jardinage: '#4CAF50', garde_enfants: '#E86AA6',
  transport: '#3B82C4', courses: '#F0B429', informatique: '#7C5CD6',
  cuisine: '#E4572E', autre: '#8A94A6',
};

let filtreTypeActuel = null;
// Palette fixe d'emojis de réaction, fournie par le serveur (seule source de vérité, GET /).
let paletteReactions = [];

// Barre de tri Tout / Offres / Demandes (vue principale).
function initFiltresTypeAnnonces() {
  const zone = document.getElementById('filtres-type-annonces');
  if (!zone) return;
  const options = [['', 'Tout'], ['offre', 'Offres'], ['demande', 'Demandes']];
  zone.innerHTML = options.map(([val, label], i) =>
    `<button class="filtre-categorie-btn${i === 0 ? ' active' : ''}" data-type="${val}">${label}</button>`
  ).join('');
  zone.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      zone.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      filtreTypeActuel = btn.dataset.type || null;
      chargerCoupsDeMain();
    });
  });
}

// Ouvre une annonce précise (venant d'un lien de notification) : la déplie et y fait défiler.
function ouvrirAnnonceParId(id) {
  const carte = document.querySelector(`[data-annonce-id="${id}"]`);
  if (!carte) return;
  carte.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const zoneDepliee = carte.querySelector('.contenu-article-deplie');
  if (zoneDepliee?.hidden) carte.querySelector('.entete-article-compact').click();
}

async function chargerCoupsDeMain(filtreType = filtreTypeActuel, filtreCategorie = null) {
  const url = new URL(`${window.API_BASE}/${window.COMMUNE_SLUG}/coups-de-main`, window.location.origin);
  if (filtreType) url.searchParams.set('type', filtreType);
  if (filtreCategorie) url.searchParams.set('categorie', filtreCategorie);

  const res = await appelApi(url);
  if (!res.ok) return;
  const { annonces, palette_reactions } = await res.json();
  paletteReactions = palette_reactions || [];
  const conteneur = document.getElementById('liste-annonces');
  conteneur.innerHTML = '';
  if (!annonces.length) conteneur.innerHTML = `<p class="dechets-vide">Aucune annonce pour l'instant.</p>`;
  // Les annonces pourvues restent visibles (preuve que l'entraide fonctionne) mais reléguées
  // en bas de liste plutôt que de se mélanger aux annonces encore actives.
  [...annonces].sort((a, b) => (a.pourvu === b.pourvu ? 0 : a.pourvu ? 1 : -1))
    .forEach((a) => conteneur.appendChild(renderAnnonce(a)));
}

function renderAnnonce(annonce) {
  const el = document.createElement('article');
  el.className = 'carte-article-compacte carte-annonce-coloree';
  if (annonce.pourvu) el.classList.add('annonce-pourvue');
  el.dataset.annonceId = annonce.id;
  // Liseré et fond du badge dans la couleur de la catégorie ; son TEXTE, assombri jusqu'à 5,2:1 sur
  // blanc (≥ 4,5:1 sur la teinte du badge, RGAA 3.2, 2026-12-16 : #F0B429 était à 1,8:1).
  const couleur = COULEURS_CATEGORIE[annonce.categorie] || COULEURS_CATEGORIE.autre;
  // Carte compacte (2026-11-30, maquette validée) : vert = offre, orange = demande ; pas de
  // description en liste (titre seul, texte complet une fois la carte dépliée).
  const estOffre = annonce.type === 'offre';
  el.classList.add(estOffre ? 'annonce-offre' : 'annonce-demande');
  const joursRestants = Math.ceil((new Date(annonce.expires_at) - Date.now()) / 86_400_000);
  const echeance = joursRestants <= 0 ? 'expire aujourd\'hui' : joursRestants === 1 ? 'encore 1 jour' : `encore ${joursRestants} jours`;
  // Avec photo : bandeau pleine largeur en haut de la carte, comme les actualités (2026-12-16, choix
  // de Léandre) ; un appui l'ouvre en grand. Vrai bouton : utilisable aussi au clavier, nommé avec la
  // description de l'auteur s'il en a écrit une. Sans photo : le texte prend toute la largeur.
  const description = annonce.photo_texte_alternatif || '';
  const bandeau = annonce.photo_url
    ? `<button type="button" class="bandeau-annonce" aria-label="${escapeAttr(`Agrandir la photo${description ? ` : ${description}` : ''}`)}">
        <img src="${escapeAttr(annonce.photo_url)}" loading="lazy" alt=""></button>`
    : '';
  if (bandeau) el.classList.add('avec-bandeau');

  el.innerHTML = `
    ${bandeau}
    <button type="button" class="entete-article-compact">
      <div class="texte-entete-article">
        <div class="badges-event-compact">
          ${annonce.pourvu ? '<span class="badge-statut-alerte badge-statut-resolue">✅ Pourvu</span>' : ''}
          ${annonce.messages_non_lus ? `<span class="badge-messages-non-lus" title="Messages non lus">💬 ${annonce.messages_non_lus}</span>` : ''}
          <span class="badge-type-annonce">${estOffre ? '🎁 Offre' : '🙋 Demande'}</span>
          ${annonce.categorie && annonce.categorie !== 'autre' ? `<span class="badge-categorie-article" style="color:${couleurLisible(couleur, '#FFFFFF', 5.2)};background:${couleur}1A;">${LABELS_CATEGORIE[annonce.categorie]}</span>` : ''}
        </div>
        <h3 class="titre-article-compact">${escapeAttr(annonce.titre)}</h3>
        <span class="ligne-infos">${escapeAttr(annonce.auteur_prenom)} ${escapeAttr(annonce.auteur_nom)} · ${echeance}</span>
      </div>
    </button>
    <div class="contenu-article-deplie" hidden></div>
    <div class="zone-reactions-annonce"></div>
  `;
  initReactionsAnnonce(el.querySelector('.zone-reactions-annonce'), annonce);

  // Bandeau = photo en grand (lightbox), sans replier/déplier la carte.
  el.querySelector('.bandeau-annonce')?.addEventListener('click', () => {
    ouvrirLightbox(annonce.photo_url, '', description, textePhoto(annonce.photo_texte_alternatif, annonce.titre));
  });

  const zoneDepliee = el.querySelector('.contenu-article-deplie');
  let deploye = false;
  // État lu par le lecteur d'écran : « réduit » / « développé » (audit RGAA lot 6, critère 7.1).
  const enteteDepliable = el.querySelector('.entete-article-compact');
  enteteDepliable.setAttribute('aria-expanded', 'false');
  enteteDepliable.addEventListener('click', () => {
    deploye = !deploye;
    enteteDepliable.setAttribute('aria-expanded', String(deploye));
    zoneDepliee.hidden = !deploye;
    // Déplié : l'extrait disparaît de l'en-tête (le texte complet est juste en dessous) ; le
    // bandeau photo reste — un appui dessus ouvre la photo en grand.
    el.classList.toggle('annonce-depliee', deploye);
    if (deploye && zoneDepliee.dataset.rempli !== 'true') {
      const estAuteurOuGestionnaire = annonce.user_id === window.USER_ID || ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);

      zoneDepliee.innerHTML = `<p>${texteAvecLiensCliquables(annonce.description)}</p>`
        + (annonce.prix ? `<p class="detail-annonce">💶 ${escapeAttr(annonce.prix)}</p>` : '')
        + (annonce.disponibilites ? `<p class="detail-annonce">🗓️ ${escapeAttr(annonce.disponibilites)}</p>` : '')
        + (annonce.contact ? `<p class="detail-annonce">📞 ${texteAvecLiensCliquables(annonce.contact)}</p>` : '')
        + (annonce.user_id === window.USER_ID ? '' : '<div class="zone-interet-coup-de-main"></div>')
        + (estAuteurOuGestionnaire ? '<div class="zone-interets-recus"></div>' : '');

      // Exprimer un intérêt : jamais pour sa propre annonce (déjà exclu ci-dessus côté HTML).
      const zoneInteret = zoneDepliee.querySelector('.zone-interet-coup-de-main');
      if (zoneInteret) dessinerInteret(zoneInteret, annonce);

      // Auteur (ou gestionnaire) : liste privée des personnes intéressées, jamais visible par
      // les autres citoyens (voir GET /:id/interets, réservé côté serveur).
      const zoneInterets = zoneDepliee.querySelector('.zone-interets-recus');
      if (zoneInterets) {
        appelApi(`/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}/interets`)
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (!data) return;
            if (!data.interets.length) {
              zoneInterets.innerHTML = '<p class="detail-annonce" style="opacity:.7;">Personne n\'a encore exprimé d\'intérêt.</p>';
              return;
            }
            const estAuteur = annonce.user_id === window.USER_ID;
            zoneInterets.innerHTML = `<div class="label-champ-edition">Personnes intéressées (${data.interets.length})</div>`
              + data.interets.map((i) => `
                <div class="carte-interet-coup-de-main" data-interet-id="${escapeAttr(i.id)}">
                  <strong>${escapeAttr(i.prenom)} ${escapeAttr(i.nom)}</strong>
                  ${i.message ? `<p>${texteAvecLiensCliquables(i.message)}</p>` : ''}
                  ${estAuteur ? '<div class="zone-conversation"></div>' : ''}
                  ${(i.messages_signales || []).map((m) => `
                    <div class="message-signale-revue" data-message-id="${escapeAttr(m.id)}">
                      <div class="label-champ-edition">⚠️ Message signalé (${m.de_l_auteur ? 'écrit par l’auteur de l’annonce' : `écrit par ${escapeAttr(i.prenom)}`})</div>
                      <p>${escapeAttr(m.texte)}</p>
                      <div class="actions-interet-coup-de-main">
                        <button type="button" data-action="retablir">Rétablir</button>
                        <button type="button" data-action="supprimer">Supprimer</button>
                      </div>
                    </div>`).join('')}
                </div>
              `).join('');
            // Conversation privée avec chaque personne intéressée (auteur seulement) : ouverte
            // d'office s'il y a des messages non lus.
            if (estAuteur) {
              data.interets.forEach((i) => {
                const zoneConv = zoneInterets.querySelector(`[data-interet-id="${CSS.escape(i.id)}"] .zone-conversation`);
                dessinerConversation(zoneConv, annonce, i.id, {
                  nomAutre: i.prenom, nbMessages: i.nb_messages || 0, nonLus: i.non_lus || 0, fermee: i.conversation_fermee,
                });
              });
            }
            // Revue mairie d'un message signalé (règle 4) : rétablir ou supprimer.
            zoneInterets.querySelectorAll('.message-signale-revue').forEach((bloc) => {
              const url = `/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}/messages/${bloc.dataset.messageId}`;
              bloc.querySelector('[data-action="retablir"]').addEventListener('click', async () => {
                const res = await appelApi(`${url}/retablir`, { method: 'POST' });
                if (!res.ok) { afficherToastMessage('Échec du rétablissement.', 'erreur'); return; }
                afficherToastMessage('Message rétabli, conversation rouverte.', 'succes');
                bloc.remove();
              });
              bloc.querySelector('[data-action="supprimer"]').addEventListener('click', async () => {
                if (!confirm('Supprimer ce message ? La conversation restera fermée.')) return;
                const res = await appelApi(url, { method: 'DELETE' });
                if (!res.ok) { afficherToastMessage('Échec de la suppression.', 'erreur'); return; }
                afficherToastMessage('Message supprimé.', 'succes');
                bloc.remove();
              });
            });
          });
      }

      if (estAuteurOuGestionnaire) {
        const bar = document.createElement('div');
        bar.className = 'actions-admin';
        const libellePourvu = annonce.pourvu ? '↩️ Remettre active' : '✅ Marquer comme pourvu';
        bar.innerHTML = `<button data-action="pourvu">${libellePourvu}</button><button data-action="modifier">Modifier</button><button data-action="supprimer">Supprimer</button>`;
        bar.querySelector('[data-action="pourvu"]').addEventListener('click', async () => {
          await appelApi(`/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pourvu: !annonce.pourvu }),
          });
          chargerCoupsDeMain();
        });
        bar.querySelector('[data-action="modifier"]').addEventListener('click', () => ouvrirModaleCreationCoupDeMain(annonce));
        bar.querySelector('[data-action="supprimer"]').addEventListener('click', async () => {
          if (!confirm('Supprimer cette annonce ?')) return;
          if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}`, 'Annonce supprimée.')) return;
          chargerCoupsDeMain();
        });
        zoneDepliee.appendChild(bar);
      }
      zoneDepliee.dataset.rempli = 'true';
    }
  });

  return el;
}

// Réactions « façon Discord » : pastilles emoji + total, un appui ajoute/retire la sienne ;
// « 😊+ » déplie la palette fixe. Hors du bouton d'en-tête (pas de bouton dans un bouton),
// donc visibles et utilisables même annonce repliée.
function initReactionsAnnonce(zone, annonce) {
  let reactions = annonce.reactions || [];

  async function basculer(emoji) {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}/reactions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emoji }),
    });
    if (!res.ok) { afficherToastMessage('Réaction non enregistrée.', 'erreur'); return; }
    reactions = (await res.json()).reactions;
    dessiner();
  }

  function dessiner() {
    zone.innerHTML = `
      <div class="barre-reactions-annonce">
        ${reactions.map((r) => `<button type="button" class="btn-reaction${r.moi ? ' active' : ''}" data-emoji="${r.emoji}">${r.emoji} ${r.total}</button>`).join('')}
        <button type="button" class="btn-reaction btn-ajout-reaction" aria-label="Ajouter une réaction" aria-expanded="false">😊+</button>
      </div>
      <div class="palette-reactions" hidden>
        ${paletteReactions.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join('')}
      </div>
    `;
    const palette = zone.querySelector('.palette-reactions');
    const btnAjout = zone.querySelector('.btn-ajout-reaction');
    btnAjout.addEventListener('click', () => {
      palette.hidden = !palette.hidden;
      btnAjout.setAttribute('aria-expanded', String(!palette.hidden));
    });
    zone.querySelectorAll('[data-emoji]').forEach((btn) => {
      btn.addEventListener('click', () => basculer(btn.dataset.emoji));
    });
  }

  dessiner();
}

// Intérêt privé pour une annonce, trois états : bouton « Je suis intéressé(e) » → formulaire
// (Envoyer / Annuler) → intérêt envoyé (message rappelé + Modifier / Retirer). Un seul intérêt
// par personne (contrainte serveur) ; modifier ne renotifie pas l'auteur.
function dessinerInteret(zone, annonce) {
  const url = `/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}/interet`;
  const envoye = annonce.mon_interet;

  if (envoye) {
    zone.innerHTML = `
      <p class="detail-annonce">✓ Votre intérêt a été envoyé à l'auteur.</p>
      ${envoye.message ? `<p class="detail-annonce message-interet-envoye">« ${escapeAttr(envoye.message)} »</p>` : ''}
      <div class="actions-interet-coup-de-main">
        <button type="button" data-action="modifier">✏️ Modifier</button>
        <button type="button" data-action="retirer">Retirer</button>
      </div>
      ${envoye.id ? '<div class="zone-conversation"></div>' : ''}
    `;
    // Conversation privée avec l'auteur (2026-12-03) : ouverte d'office s'il a répondu.
    if (envoye.id) {
      dessinerConversation(zone.querySelector('.zone-conversation'), annonce, envoye.id, {
        nomAutre: annonce.auteur_prenom, nonLus: annonce.messages_non_lus || 0,
      });
    }
    zone.querySelector('[data-action="modifier"]').addEventListener('click', () => afficherFormulaire(true));
    zone.querySelector('[data-action="retirer"]').addEventListener('click', async () => {
      if (!confirm('Retirer votre intérêt ? L’auteur ne le verra plus et votre conversation sera effacée.')) return;
      const res = await appelApi(url, { method: 'DELETE' });
      if (!res.ok) { afficherToastMessage('Échec du retrait.', 'erreur'); return; }
      annonce.mon_interet = null;
      afficherToastMessage('Intérêt retiré.', 'succes');
      dessinerInteret(zone, annonce);
    });
    return;
  }

  zone.innerHTML = '<button type="button" class="btn-interet-coup-de-main">🙋 Je suis intéressé(e)</button>';
  zone.querySelector('.btn-interet-coup-de-main').addEventListener('click', () => afficherFormulaire(false));

  function afficherFormulaire(modification) {
    zone.innerHTML = `
      <div class="formulaire-interet-coup-de-main">
        <textarea class="message-interet-coup-de-main" placeholder="Message pour l'auteur (optionnel) — il pourra vous répondre ici, dans l'appli" maxlength="500"></textarea>
        <div class="actions-interet-coup-de-main">
          <button type="button" class="btn-envoyer-interet-coup-de-main">${modification ? 'Enregistrer' : 'Envoyer'}</button>
          <button type="button" data-action="annuler">Annuler</button>
        </div>
      </div>
    `;
    const champ = zone.querySelector('textarea');
    champ.value = modification ? (annonce.mon_interet?.message || '') : '';
    champ.focus();
    zone.querySelector('[data-action="annuler"]').addEventListener('click', () => dessinerInteret(zone, annonce));
    zone.querySelector('.btn-envoyer-interet-coup-de-main').addEventListener('click', async (e) => {
      const bouton = e.currentTarget;
      bouton.disabled = true;
      const message = champ.value.trim();
      const res = await appelApi(url, {
        method: modification ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: message || undefined }),
      });
      if (res.ok) {
        const retour = await res.json().catch(() => ({}));
        annonce.mon_interet = { id: modification ? annonce.mon_interet?.id : retour.id, message: message || null };
        afficherToastMessage(modification ? 'Message modifié.' : 'Intérêt envoyé !', 'succes');
        dessinerInteret(zone, annonce);
      } else {
        const d = await res.json().catch(() => ({}));
        afficherToastMessage(typeof d.erreur === 'string' ? d.erreur : 'Échec de l’envoi.', 'erreur');
        bouton.disabled = false;
      }
    });
  }
}

// Conversation privée entre l'auteur d'une annonce et UNE personne intéressée (2026-12-03,
// migration 135) : visible de ces deux personnes seulement, chaque message notifie l'autre.
// Repliée derrière un bouton (sobriété), ouverte d'office s'il y a des messages non lus.
// Le destinataire peut signaler un message (règle 4) : masqué tout de suite, conversation fermée,
// la mairie tranche. Pas de temps réel (règle 10) : le fil se recharge à chaque ouverture.
function dessinerConversation(zone, annonce, interetId, { nomAutre = '', nbMessages = 0, nonLus = 0, fermee = false } = {}) {
  if (!zone) return;
  const base = `/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}`;
  const prenom = escapeAttr(nomAutre || 'cette personne');
  let ouvert = false;

  function libelleBouton() {
    if (nonLus) return `💬 ${nonLus} nouveau${nonLus > 1 ? 'x' : ''} message${nonLus > 1 ? 's' : ''}`;
    return nbMessages ? `💬 Conversation (${nbMessages})` : `💬 Écrire à ${prenom}`;
  }

  zone.innerHTML = `
    <button type="button" class="btn-ouvrir-conversation${nonLus ? ' non-lu' : ''}" aria-expanded="false">${libelleBouton()}</button>
    <div class="fil-conversation" hidden></div>
  `;
  const bouton = zone.querySelector('.btn-ouvrir-conversation');
  const fil = zone.querySelector('.fil-conversation');
  bouton.addEventListener('click', () => basculer());
  if (nonLus) basculer();

  function basculer() {
    ouvert = !ouvert;
    fil.hidden = !ouvert;
    bouton.setAttribute('aria-expanded', String(ouvert));
    if (ouvert) charger();
  }

  // Après lecture : la pastille « 💬 n » de la carte perd les messages de ce fil.
  function marquerLus() {
    if (!nonLus) return;
    const carte = zone.closest('[data-annonce-id]');
    const badge = carte?.querySelector('.badge-messages-non-lus');
    annonce.messages_non_lus = Math.max(0, (annonce.messages_non_lus || 0) - nonLus);
    if (badge) {
      if (annonce.messages_non_lus) badge.textContent = `💬 ${annonce.messages_non_lus}`;
      else badge.remove();
    }
    nonLus = 0;
    bouton.classList.remove('non-lu');
    bouton.innerHTML = libelleBouton();
  }

  async function charger() {
    fil.innerHTML = '<p class="detail-annonce" style="opacity:.7;">Chargement…</p>';
    const res = await appelApi(`${base}/interets/${interetId}/messages`);
    if (!res.ok) { fil.innerHTML = '<p class="detail-annonce">Conversation indisponible pour le moment.</p>'; return; }
    const data = await res.json();
    nbMessages = data.messages.filter((m) => !m.masque).length;
    marquerLus();
    dessiner(data.messages, data.fermee);
  }

  function bulle(m) {
    if (m.masque) return '<div class="bulle-message masquee">Message masqué après un signalement.</div>';
    const heure = new Date(m.created_at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `
      <div class="bulle-message${m.moi ? ' moi' : ''}" data-message-id="${escapeAttr(m.id || '')}">
        <p>${texteAvecLiensCliquables(m.texte)}</p>
        <span class="meta-bulle">${heure}${m.moi ? '' : ' · <button type="button" class="lien-signaler-message">Signaler</button>'}</span>
      </div>`;
  }

  function dessiner(messages, estFermee) {
    fil.innerHTML = `
      <div class="liste-bulles">
        ${messages.length ? messages.map(bulle).join('') : `<p class="detail-annonce aide-conversation">Seuls vous et ${prenom} voyez cette conversation. Donnez par exemple un numéro ou un moment pour vous retrouver.</p>`}
      </div>
      ${estFermee
        ? '<p class="detail-annonce aide-conversation">Conversation fermée après un signalement : la mairie l’examine.</p>'
        : `<div class="formulaire-conversation">
            <textarea maxlength="1000" placeholder="Votre message pour ${prenom}…"></textarea>
            <div class="actions-interet-coup-de-main"><button type="button" class="btn-envoyer-interet-coup-de-main">Envoyer</button></div>
          </div>`}
    `;
    fil.querySelectorAll('.lien-signaler-message').forEach((lien) => {
      lien.addEventListener('click', async () => {
        if (!confirm('Signaler ce message à la mairie ? Il sera masqué tout de suite et la conversation fermée.')) return;
        const id = lien.closest('.bulle-message').dataset.messageId;
        const res = await appelApi(`${base}/messages/${id}/signaler`, { method: 'POST' });
        if (!res.ok) { afficherToastMessage('Échec du signalement.', 'erreur'); return; }
        afficherToastMessage('Message signalé à la mairie.', 'succes');
        charger();
      });
    });
    const champ = fil.querySelector('textarea');
    const envoyer = fil.querySelector('.btn-envoyer-interet-coup-de-main');
    if (!champ || !envoyer) return;
    envoyer.addEventListener('click', async () => {
      const texte = champ.value.trim();
      if (!texte) { champ.focus(); return; }
      envoyer.disabled = true;
      const res = await appelApi(`${base}/interets/${interetId}/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texte }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        afficherToastMessage(typeof d.erreur === 'string' ? d.erreur : 'Message non envoyé.', 'erreur');
        envoyer.disabled = false;
        return;
      }
      const { message } = await res.json();
      messages = messages.concat(message);
      nbMessages += 1;
      bouton.innerHTML = libelleBouton();
      dessiner(messages, false);
      afficherToastMessage(`Message envoyé à ${nomAutre || 'cette personne'}.`, 'succes');
    });
  }
}
