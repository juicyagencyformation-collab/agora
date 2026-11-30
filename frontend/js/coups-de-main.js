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
  const couleur = COULEURS_CATEGORIE[annonce.categorie] || COULEURS_CATEGORIE.autre;
  // Carte compacte (2026-11-30, maquette validée) : vert = offre, orange = demande ; pas de
  // description en liste (titre seul, texte complet une fois la carte dépliée).
  const estOffre = annonce.type === 'offre';
  el.classList.add(estOffre ? 'annonce-offre' : 'annonce-demande');
  const joursRestants = Math.ceil((new Date(annonce.expires_at) - Date.now()) / 86_400_000);
  const echeance = joursRestants <= 0 ? 'expire aujourd\'hui' : joursRestants === 1 ? 'encore 1 jour' : `encore ${joursRestants} jours`;
  // Sans photo : pas de vignette (les badges Offre/Demande et la bordure colorée suffisent) —
  // le texte prend toute la largeur de la carte.
  const miniature = annonce.photo_url
    ? `<img src="${annonce.photo_url}" class="miniature-liste-article" loading="lazy" alt="">`
    : '';

  el.innerHTML = `
    <button type="button" class="entete-article-compact">
      ${miniature}
      <div class="texte-entete-article">
        <div class="badges-event-compact">
          ${annonce.pourvu ? '<span class="badge-statut-alerte badge-statut-resolue">✅ Pourvu</span>' : ''}
          <span class="badge-type-annonce">${estOffre ? '🎁 Offre' : '🙋 Demande'}</span>
          ${annonce.categorie && annonce.categorie !== 'autre' ? `<span class="badge-categorie-article" style="color:${couleur};background:${couleur}1A;">${LABELS_CATEGORIE[annonce.categorie]}</span>` : ''}
        </div>
        <h3 class="titre-article-compact">${escapeAttr(annonce.titre)}</h3>
        <span class="ligne-infos">${escapeAttr(annonce.auteur_prenom)} ${escapeAttr(annonce.auteur_nom)} · ${echeance}</span>
      </div>
    </button>
    <div class="contenu-article-deplie" hidden></div>
    <div class="zone-reactions-annonce"></div>
  `;
  initReactionsAnnonce(el.querySelector('.zone-reactions-annonce'), annonce);

  // Vignette = photo en grand (lightbox), comme dans l'agenda, sans replier/déplier la carte.
  const vignette = el.querySelector('.entete-article-compact img');
  if (vignette) {
    vignette.style.cursor = 'zoom-in';
    vignette.addEventListener('click', (e) => {
      e.stopPropagation(); // ne remonte pas jusqu'au bouton d'accordéon
      ouvrirLightbox(annonce.photo_url);
    });
  }

  const zoneDepliee = el.querySelector('.contenu-article-deplie');
  let deploye = false;
  el.querySelector('.entete-article-compact').addEventListener('click', () => {
    deploye = !deploye;
    zoneDepliee.hidden = !deploye;
    // Déplié : l'extrait disparaît de l'en-tête (le texte complet est juste en dessous) ; la
    // vignette reste, comme dans l'agenda — un appui dessus ouvre la photo en grand.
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
            zoneInterets.innerHTML = `<div class="label-champ-edition">Personnes intéressées (${data.interets.length})</div>`
              + data.interets.map((i) => `
                <div class="carte-interet-coup-de-main">
                  <strong>${escapeAttr(i.prenom)} ${escapeAttr(i.nom)}</strong>
                  ${i.message ? `<p>${texteAvecLiensCliquables(i.message)}</p>` : ''}
                </div>
              `).join('');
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
          await appelApi(`/${window.COMMUNE_SLUG}/coups-de-main/${annonce.id}`, { method: 'DELETE' });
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
    `;
    zone.querySelector('[data-action="modifier"]').addEventListener('click', () => afficherFormulaire(true));
    zone.querySelector('[data-action="retirer"]').addEventListener('click', async () => {
      if (!confirm('Retirer votre intérêt ? L’auteur ne le verra plus.')) return;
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
        <textarea class="message-interet-coup-de-main" placeholder="Message pour l'auteur (optionnel) — vos coordonnées si vous voulez qu'on vous rappelle" maxlength="500"></textarea>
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
        annonce.mon_interet = { message: message || null };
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
