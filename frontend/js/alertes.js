// frontend/js/alertes.js
let carteAlertes;
let positionSelectionneeAlerte = null;
let alertesCache = [];
let modeArchivesAlerte = false;

const LABELS_STATUT_ALERTE = { ouverte: 'Ouverte', en_cours: 'En cours', resolue: 'Résolu' };
// Avis « perdu / trouvé » (migration 128) : visibles de tous, l'auteur les clôt quand c'est réglé.
const NATURES_AVIS = {
  perdu: { badge: '🔎 Perdu', titre: 'J\'ai perdu…', placeholder: 'Ex. : Chat roux « Caramel », collier bleu', aide: 'Décrivez-le (couleur, signes distinctifs), où et quand, et comment vous joindre.' },
  trouve: { badge: '🙌 Trouvé', titre: 'J\'ai trouvé…', placeholder: 'Ex. : Trousseau de clés avec un porte-clés vélo', aide: 'Décrivez-le, où vous l\'avez trouvé et comment vous joindre (sans tout dévoiler : le propriétaire précisera).' },
};
const estAvisPerdu = (a) => a.nature === 'perdu' || a.nature === 'trouve';

function estGestionnaireAlerte() {
  return ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
}

// Charge la liste (toujours visible) et met à jour la carte SI elle est déjà ouverte —
// la carte Leaflet elle-même (et ses requêtes de tuiles IGN) n'est créée qu'au premier clic
// sur "Voir la carte" (voir initToggleCarteAlertes), pas à chaque ouverture de l'onglet.
async function chargerAlertes() {
  const url = new URL(`${window.API_BASE}/${window.COMMUNE_SLUG}/alertes`, window.location.origin);
  if (modeArchivesAlerte) url.searchParams.set('archives', 'true');
  const res = await appelApi(url);
  if (!res.ok) return;
  const { alertes } = await res.json();
  alertesCache = alertes;
  renderListeAlertes(alertes);
  afficherAlertesSurCarte(alertes);
}

function initToggleArchivesAlerte() {
  const btn = document.getElementById('btn-toggle-archives-alertes');
  if (!btn) return;
  btn.addEventListener('click', () => {
    modeArchivesAlerte = !modeArchivesAlerte;
    btn.textContent = modeArchivesAlerte ? '← Signalements actuels' : '🗄️ Archives';
    chargerAlertes();
  });
}

function afficherAlertesSurCarte(alertes) {
  if (!carteAlertes) return; // carte pas encore ouverte : rien à mettre à jour
  carteAlertes.eachLayer((couche) => {
    if (couche instanceof L.Marker || couche instanceof L.CircleMarker) carteAlertes.removeLayer(couche);
  });
  alertes.forEach(ajouterMarqueurAlerte);
}

function initToggleCarteAlertes() {
  const btn = document.getElementById('btn-toggle-carte-alertes');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const zone = document.getElementById('carte-alertes');
    const ouverte = zone.hidden;
    zone.hidden = !ouverte;
    // La liste reste affichée sous la carte : « Masquer la carte » dit vrai, et l'état ouvert/fermé
    // est lu par le lecteur d'écran (audit RGAA lot 6).
    btn.setAttribute('aria-expanded', String(ouverte));
    btn.textContent = ouverte ? '🗺️ Masquer la carte' : '🗺️ Carte';
    if (ouverte) {
      setTimeout(() => {
        if (!carteAlertes) {
          carteAlertes = L.map('carte-alertes', { maxZoom: 20 }).setView(
            [window.COMMUNE_LAT ?? 43.6047, window.COMMUNE_LNG ?? 1.4442],
            window.COMMUNE_COORDS_MANQUANTES ? 6 : 15,
          );
          L.tileLayer(
            'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
            { attribution: '© IGN-F/Geoportail', maxNativeZoom: 19, maxZoom: 20 },
          ).addTo(carteAlertes);
          afficherAlertesSurCarte(alertesCache);
        }
        carteAlertes.invalidateSize();
      }, 50);
    }
  });
}

function peutSupprimerAlerte(alerte) {
  return alerte.user_id === window.USER_ID || ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
}

async function supprimerAlerte(id) {
  if (!confirm('Supprimer définitivement ce signalement ?')) return;
  const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes/${id}`, { method: 'DELETE' });
  if (res.ok) {
    afficherToastMessage('Signalement supprimé.', 'succes');
    chargerAlertes();
  } else {
    const data = await res.json().catch(() => ({}));
    afficherToastMessage(data.erreur || 'Erreur lors de la suppression.', 'erreur');
  }
}

function ajouterMarqueurAlerte(alerte) {
  // Signalement sans localisation : pas de marqueur sur la carte (il reste dans la liste).
  if (alerte.lat == null || alerte.lng == null) return;
  const marqueur = alerte.urgent
    ? L.circleMarker([alerte.lat, alerte.lng], { radius: 10, color: '#C0392B', fillColor: '#C0392B', fillOpacity: 0.85, weight: 2 }).addTo(carteAlertes)
    : L.marker([alerte.lat, alerte.lng]).addTo(carteAlertes);

  const popup = document.createElement('div');
  popup.innerHTML = `
    ${alerte.urgent ? '<span class="badge-urgent-alerte">🚨 URGENT</span>' : ''}
    <strong>${escapeAttr(alerte.titre)}</strong>
    <p>${texteAvecLiensCliquables(alerte.description)}</p>
    <span class="badge-statut-alerte badge-statut-${alerte.statut}">${LABELS_STATUT_ALERTE[alerte.statut] ?? alerte.statut}</span>
    ${alerte.soutiens ? `<span style="font-size:11px;color:var(--roseau);margin-left:6px;">👍 ${alerte.soutiens}</span>` : ''}
    ${alerte.reponse_officielle ? '<p style="font-size:11px;color:var(--prairie);margin-top:4px;">🏛️ Réponse de la mairie disponible</p>' : ''}
    <div class="images-popup"></div>
    ${peutSupprimerAlerte(alerte) ? '<button class="btn-supprimer-alerte-popup" style="margin-top:6px;background:transparent;color:var(--rouge);border:1px solid var(--rouge);font-size:11px;padding:4px 8px;">🗑️ Supprimer</button>' : ''}
  `;
  const zoneImages = popup.querySelector('.images-popup');
  photosAlerte(alerte).forEach((photo) => {
    const img = document.createElement('img');
    img.src = photo.url;
    img.className = 'miniature-article';
    rendrePhotoAgrandissable(img, photo.url, photo.texte_alternatif, alerte.titre);
    zoneImages.appendChild(img);
  });
  popup.querySelector('.btn-supprimer-alerte-popup')?.addEventListener('click', () => supprimerAlerte(alerte.id));
  marqueur.bindPopup(popup);
}

// ── Liste des signalements sous la carte ──

function renderListeAlertes(alertes) {
  const conteneur = document.getElementById('liste-alertes');
  if (!conteneur) return;
  conteneur.innerHTML = '';
  if (!alertes.length) {
    conteneur.innerHTML = `<p class="dechets-vide">Aucune alerte pour l'instant. Un problème à signaler, un objet trouvé ? Soyez le premier du village : badge 🥇 à la clé.</p>`;
    return;
  }
  if (modeArchivesAlerte) { alertes.forEach((a) => conteneur.appendChild(renderCarteAlerteCompacte(a))); return; }
  // « En cours » d'abord (l'urgent en tête), « Résolus » repliés en bas (2026-11-30).
  const avis = alertes.filter((a) => estAvisPerdu(a) && a.statut !== 'resolue');
  if (avis.length) {
    conteneur.insertAdjacentHTML('beforeend', `<p class="titre-groupe-sondages">🔎 Perdus & trouvés <i>${avis.length}</i></p>`);
    avis.forEach((a) => conteneur.appendChild(renderCarteAlerteCompacte(a)));
  }
  const enCours = alertes.filter((a) => !estAvisPerdu(a) && a.statut !== 'resolue')
    .sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || new Date(b.created_at) - new Date(a.created_at));
  const resolus = alertes.filter((a) => a.statut === 'resolue');
  conteneur.insertAdjacentHTML('beforeend', `<p class="titre-groupe-sondages">En cours <i>${enCours.length}</i></p>`);
  if (!enCours.length) conteneur.insertAdjacentHTML('beforeend', '<p class="dechets-vide">Aucun signalement en cours 👍</p>');
  enCours.forEach((a) => conteneur.appendChild(renderCarteAlerteCompacte(a)));
  if (resolus.length) {
    const volet = document.createElement('details');
    volet.className = 'volet-resolus';
    volet.innerHTML = `<summary>✅ Résolus <i>${resolus.length}</i></summary>`;
    resolus.forEach((a) => volet.appendChild(renderCarteAlerteCompacte(a)));
    conteneur.appendChild(volet);
  }
}

// Photos d'un signalement avec leur description (accessibilité, lot 3) ; une réponse d'un Worker
// plus ancien n'a que les adresses (images), d'où le repli.
function photosAlerte(alerte) {
  return alerte.photos || (alerte.images || []).map((url) => ({ id: null, url, texte_alternatif: null }));
}

function renderCarteAlerteCompacte(alerte) {
  const el = document.createElement('article');
  // Outline colorée selon le statut : ouverte (rouge), en cours (or), résolu (vert).
  el.className = `carte-article-compacte carte-alerte-${alerte.statut}${estAvisPerdu(alerte) ? ` carte-avis-${alerte.nature}` : ''}`;
  const dateAffichee = new Date(alerte.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

  const miniature = alerte.images?.[0]
    ? `<img src="${alerte.images[0]}" class="miniature-liste-article" loading="lazy" alt="">`
    // Sans photo : pas de vignette, le texte prend toute la largeur. Un signalement urgent se repère
    // déjà par son étiquette rouge et sa place en tête de « En cours » (2026-11-30).
    : '';

  el.innerHTML = `
    <button type="button" class="entete-article-compact">
      ${miniature}
      <div class="texte-entete-article">
        <div class="badges-event-compact">
          ${alerte.urgent ? '<span class="badge-categorie-article badge-urgent-alerte" style="margin:0;">Urgent</span>' : ''}
          ${estAvisPerdu(alerte)
            ? `<span class="badge-avis-perdu badge-avis-${alerte.nature}">${alerte.statut === 'resolue' ? '✅ Réglé' : NATURES_AVIS[alerte.nature].badge}</span>`
            : `<span class="badge-statut-alerte badge-statut-${alerte.statut}">${LABELS_STATUT_ALERTE[alerte.statut] ?? alerte.statut}</span>`}
          ${alerte.soutiens ? `<span class="badge-categorie-article">👍 ${alerte.soutiens}</span>` : ''}
        </div>
        <h3 class="titre-article-compact">${escapeAttr(alerte.titre)}</h3>
        <span class="date-article-compact">${dateAffichee} · par ${escapeAttr(alerte.auteur_prenom)} ${escapeAttr(alerte.auteur_nom)}</span>
      </div>
    </button>
    <div class="contenu-article-deplie" hidden></div>
  `;

  const zoneDepliee = el.querySelector('.contenu-article-deplie');
  let deploye = false;
  // État lu par le lecteur d'écran : « réduit » / « développé » (audit RGAA lot 6, critère 7.1).
  const enteteDepliable = el.querySelector('.entete-article-compact');
  enteteDepliable.setAttribute('aria-expanded', 'false');
  enteteDepliable.addEventListener('click', () => {
    deploye = !deploye;
    enteteDepliable.setAttribute('aria-expanded', String(deploye));
    zoneDepliee.hidden = !deploye;
    if (deploye && zoneDepliee.dataset.rempli !== 'true') {
      remplirDetailAlerte(zoneDepliee, alerte);
      zoneDepliee.dataset.rempli = 'true';
    }
  });

  return el;
}

function remplirDetailAlerte(zone, alerte) {
  const estGestionnaire = estGestionnaireAlerte();
  const estAuteur = alerte.user_id === window.USER_ID;

  zone.innerHTML = `
    <p>${texteAvecLiensCliquables(alerte.description)}</p>
    <div class="images-alerte-liste"></div>

    ${alerte.reponse_officielle ? `
      <div class="reponse-mairie">
        <div class="reponse-mairie-entete">🏛️ Réponse de la mairie${alerte.reponse_par_nom ? ` · ${escapeAttr(alerte.reponse_par_nom)}` : ''}</div>
        <p>${texteAvecLiensCliquables(alerte.reponse_officielle)}</p>
      </div>` : ''}

    ${estAvisPerdu(alerte) ? (estAuteur && alerte.statut !== 'resolue'
      ? `<button type="button" class="btn-avis-regle">🎉 C'est réglé (${alerte.nature === 'perdu' ? 'retrouvé' : 'rendu à son propriétaire'})</button>` : '') : `
    <div class="ligne-soutien-alerte">
      ${estAuteur
        ? `<span class="info-soutien">👍 ${alerte.soutiens} soutien${alerte.soutiens > 1 ? 's' : ''}</span>`
        : `<button type="button" class="btn-soutenir ${alerte.je_soutiens ? 'soutenu' : ''}">👍 <span class="txt-soutien">${alerte.je_soutiens ? 'Soutenu' : 'Soutenir'}</span> · <span class="compteur-soutien">${alerte.soutiens}</span></button>`}
    </div>`}

    ${estGestionnaire ? `
      <div class="actions-gestion-alerte">
        <div class="boutons-statut-alerte">
          <button type="button" data-statut="en_cours" class="${alerte.statut === 'en_cours' ? 'actif' : ''}">🔧 En cours</button>
          <button type="button" data-statut="resolue" class="${alerte.statut === 'resolue' ? 'actif' : ''}">✅ Résolu</button>
          <button type="button" data-statut="ouverte" class="${alerte.statut === 'ouverte' ? 'actif' : ''}">↩️ Rouvrir</button>
        </div>
        <label class="label-champ-edition">Réponse officielle de la mairie</label>
        <textarea class="reponse-officielle-input" placeholder="Répondre publiquement à ce signalement (optionnel)">${escapeAttr(alerte.reponse_officielle || '')}</textarea>
        <button type="button" class="btn-enregistrer-reponse">💬 Publier la réponse</button>
        <button type="button" class="btn-archiver-alerte" style="margin-top:8px;background:transparent;color:var(--roseau);border:1.5px solid var(--eauL);">${alerte.archive ? '📤 Désarchiver' : '🗄️ Archiver'}</button>
      </div>` : ''}

    ${peutSupprimerAlerte(alerte) ? `
      <div class="actions-auteur-alerte">
        <button class="btn-modifier-alerte-liste">✏️ Modifier</button>
        <button class="btn-supprimer-alerte-liste">🗑️ Supprimer</button>
      </div>` : ''}
  `;

  zone.querySelector('.btn-avis-regle')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes/${alerte.id}/retrouve`, { method: 'PATCH' });
    if (res.ok) { afficherToastMessage('Super nouvelle ! L\'avis est clos. 🎉', 'succes'); chargerAlertes(); }
    else afficherToastMessage('Impossible de clore l\'avis, réessayez.', 'erreur');
  });

  const zoneImages = zone.querySelector('.images-alerte-liste');
  photosAlerte(alerte).forEach((photo) => {
    const img = document.createElement('img');
    img.src = photo.url;
    img.className = 'miniature-article';
    rendrePhotoAgrandissable(img, photo.url, photo.texte_alternatif, alerte.titre);
    zoneImages.appendChild(img);
  });

  // Soutenir / retirer son soutien (mise à jour en place, sans recharger toute la liste).
  zone.querySelector('.btn-soutenir')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const btn = e.currentTarget;
    btn.disabled = true;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes/${alerte.id}/soutenir`, { method: 'POST' });
    btn.disabled = false;
    if (!res.ok) return;
    const data = await res.json();
    alerte.soutiens = data.soutiens;
    alerte.je_soutiens = data.je_soutiens;
    btn.classList.toggle('soutenu', data.je_soutiens);
    btn.querySelector('.txt-soutien').textContent = data.je_soutiens ? 'Soutenu' : 'Soutenir';
    btn.querySelector('.compteur-soutien').textContent = data.soutiens;
  });

  // Changement de statut (gestionnaires) → recharge pour refléter l'outline/badge.
  zone.querySelectorAll('.boutons-statut-alerte [data-statut]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes/${alerte.id}/statut`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statut: btn.dataset.statut }),
      });
      if (res.ok) { afficherToastMessage('Statut mis à jour.', 'succes'); chargerAlertes(); }
      else afficherToastMessage('Erreur lors du changement de statut.', 'erreur');
    });
  });

  // Archiver/désarchiver (gestionnaires) — sort de/revient dans la liste principale.
  zone.querySelector('.btn-archiver-alerte')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes/${alerte.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archive: !alerte.archive }),
    });
    if (res.ok) {
      afficherToastMessage(alerte.archive ? 'Signalement restauré.' : 'Signalement archivé.', 'succes');
      chargerAlertes();
    } else {
      afficherToastMessage('Erreur lors de l\'archivage.', 'erreur');
    }
  });

  // Réponse officielle (gestionnaires).
  zone.querySelector('.btn-enregistrer-reponse')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const reponse = zone.querySelector('.reponse-officielle-input').value.trim();
    const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes/${alerte.id}/reponse`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reponse }),
    });
    if (res.ok) { afficherToastMessage('Réponse publiée.', 'succes'); chargerAlertes(); }
    else afficherToastMessage('Erreur lors de la publication.', 'erreur');
  });

  zone.querySelector('.btn-modifier-alerte-liste')?.addEventListener('click', (e) => {
    e.stopPropagation();
    ouvrirModaleEditionAlerte(alerte);
  });

  zone.querySelector('.btn-supprimer-alerte-liste')?.addEventListener('click', (e) => {
    e.stopPropagation();
    supprimerAlerte(alerte.id);
  });
}

// ── Position d'un signalement : celle du téléphone, ou un repère posé à la main sur une carte ──
// Pas besoin d'être sur place : on touche l'endroit sur la carte, puis on fait glisser le repère
// pour l'ajuster. Le choix est gardé dans positionSelectionneeAlerte (lu à l'envoi du formulaire).
function htmlChoixPositionAlerte(prefixe, texteStatut) {
  return `
    <label class="label-champ-edition">Localisation (optionnel)</label>
    <div class="boutons-position-alerte">
      <button type="button" id="btn-position-${prefixe}">📍 Utiliser ma position actuelle</button>
      <button type="button" id="btn-carte-${prefixe}" aria-expanded="false" aria-controls="mini-carte-${prefixe}">🗺️ Placer le repère sur la carte</button>
    </div>
    <div id="mini-carte-${prefixe}" class="mini-carte-position" hidden aria-label="Carte : touchez l’endroit pour y placer le repère"></div>
    <p id="position-choisie-${prefixe}" style="font-size:12px;color:var(--roseau);">${texteStatut}</p>`;
}

function initChoixPositionAlerte(corps, prefixe) {
  const boutonCarte = corps.querySelector(`#btn-carte-${prefixe}`);
  const zoneCarte = corps.querySelector(`#mini-carte-${prefixe}`);
  const statut = corps.querySelector(`#position-choisie-${prefixe}`);
  let carte = null;
  let marqueur = null;

  const afficherRepere = (lat, lng) => {
    if (!carte) return;
    if (marqueur) { marqueur.setLatLng([lat, lng]); return; }
    marqueur = L.marker([lat, lng], { draggable: true, keyboard: false }).addTo(carte);
    marqueur.on('dragend', () => {
      const { lat: la, lng: lo } = marqueur.getLatLng();
      placer(la, lo, false);
    });
  };
  const placer = (lat, lng, recentrer) => {
    positionSelectionneeAlerte = { lat, lng };
    afficherRepere(lat, lng);
    if (carte && recentrer) carte.setView([lat, lng], 17);
    statut.textContent = carte
      ? '📍 Position enregistrée. Touchez ailleurs sur la carte ou faites glisser le repère pour la corriger.'
      : '📍 Position enregistrée !';
    annoncer('Position enregistrée.');
  };

  const ouvrirCarte = () => {
    zoneCarte.hidden = false;
    boutonCarte.setAttribute('aria-expanded', 'true');
    boutonCarte.textContent = '🗺️ Masquer la carte';
    if (carte) { carte.invalidateSize(); return; }
    const p = positionSelectionneeAlerte;
    carte = L.map(zoneCarte, { maxZoom: 20 }).setView(
      p ? [p.lat, p.lng] : [window.COMMUNE_LAT ?? 46.6, window.COMMUNE_LNG ?? 2.4],
      p ? 17 : (window.COMMUNE_COORDS_MANQUANTES ? 6 : 15),
    );
    L.tileLayer(
      'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
      { attribution: '© IGN-F/Geoportail', maxNativeZoom: 19, maxZoom: 20 },
    ).addTo(carte);
    if (p) afficherRepere(p.lat, p.lng);
    else statut.textContent = 'Touchez la carte à l’endroit du problème pour y placer le repère.';
    carte.on('click', (e) => placer(e.latlng.lat, e.latlng.lng, false));
    // Carte créée dans une fenêtre qui vient de s'afficher : Leaflet doit recalculer sa taille.
    setTimeout(() => carte.invalidateSize(), 80);
  };

  boutonCarte.addEventListener('click', () => {
    if (zoneCarte.hidden) { ouvrirCarte(); return; }
    zoneCarte.hidden = true;
    boutonCarte.setAttribute('aria-expanded', 'false');
    boutonCarte.textContent = '🗺️ Placer le repère sur la carte';
  });

  corps.querySelector(`#btn-position-${prefixe}`).addEventListener('click', () => {
    if (!navigator.geolocation) { afficherToastMessage('Géolocalisation indisponible.', 'erreur'); return; }
    navigator.geolocation.getCurrentPosition(
      (position) => placer(position.coords.latitude, position.coords.longitude, true),
      () => afficherToastMessage('Impossible de récupérer la position. Placez le repère sur la carte.', 'erreur'),
    );
  });
}

// ── Édition d'un signalement (par son auteur ou un gestionnaire) ──
function ouvrirModaleEditionAlerte(alerte) {
  positionSelectionneeAlerte = (alerte.lat != null && alerte.lng != null)
    ? { lat: alerte.lat, lng: alerte.lng } : null;

  const html = `
    <form id="form-edition-alerte">
      <input type="text" id="titre-edition-alerte" maxlength="150" required aria-label="Titre du signalement" title="Titre du signalement" value="${escapeAttr(alerte.titre)}">
      <textarea id="description-edition-alerte" required aria-label="Description du problème" title="Description du problème">${escapeAttr(alerte.description)}</textarea>

      ${htmlChoixPositionAlerte('edition-alerte', positionSelectionneeAlerte ? '📍 Position enregistrée.' : 'Aucune position.')}

      <label style="display:flex;align-items:center;gap:8px;margin:10px 0;font-size:13.5px;">
        <input type="checkbox" id="urgent-edition-alerte" style="width:auto;margin:0;" ${alerte.urgent ? 'checked' : ''}>
        🚨 Signalement urgent (danger immédiat)
      </label>
      ${photosAlerte(alerte).some((p) => p.id) ? `
        <label class="label-champ-edition">Photos</label>
        <div class="apercu-images-modale apercu-photos-decrites" id="photos-edition-alerte">
          <p class="aide-description-photo">${AIDE_DESCRIPTION_PHOTO}</p>
          ${photosAlerte(alerte).filter((p) => p.id).map((p) => `
            <div class="photo-decrite">
              <img src="${escapeAttr(p.url)}" class="apercu-image-modale" alt="${escapeAttr(textePhoto(p.texte_alternatif, alerte.titre))}">
              ${htmlChampDescriptionPhoto(p.texte_alternatif || '', `data-id="${escapeAttr(p.id)}"`)}
            </div>`).join('')}
        </div>` : ''}

      <button type="submit" style="margin-top:12px;">Enregistrer</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('Modifier le signalement', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  initChoixPositionAlerte(corps, 'edition-alerte');

  corps.querySelector('#form-edition-alerte').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titre = corps.querySelector('#titre-edition-alerte').value.trim();
    const description = corps.querySelector('#description-edition-alerte').value.trim();
    const urgent = corps.querySelector('#urgent-edition-alerte').checked;
    if (!titre || !description) return;
    // Descriptions de photos changées seulement.
    const descriptions_photos = [...corps.querySelectorAll('#photos-edition-alerte .saisie-description-photo')]
      .map((champ) => ({ id: champ.dataset.id, texte_alternatif: champ.value.replace(/\s+/g, ' ').trim() || null }))
      .filter((d) => d.texte_alternatif !== (photosAlerte(alerte).find((p) => p.id === d.id)?.texte_alternatif || null));

    const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes/${alerte.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titre, description, urgent,
        ...(positionSelectionneeAlerte ? { lat: positionSelectionneeAlerte.lat, lng: positionSelectionneeAlerte.lng } : {}),
        ...(descriptions_photos.length ? { descriptions_photos } : {}),
      }),
    });
    if (res.ok) { fermerModaleFormulaire(overlay); afficherToastMessage('Signalement modifié.', 'succes'); chargerAlertes(); }
    else { const data = await res.json(); afficherToastMessage(texteErreur(data), 'erreur'); }
  });
}

// ── Formulaire de création (bouton "🚨 Signaler un problème") ──

function initFormulaireAlerte() {
  document.getElementById('btn-perdu-trouve-alerte')?.addEventListener('click', () => ouvrirModaleCreationAlerte('perdu'));
  const btn = document.getElementById('btn-ouvrir-creation-alerte');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleCreationAlerte());
}

function ouvrirModaleCreationAlerte(natureInitiale = 'signalement') {
  positionSelectionneeAlerte = null;
  const html = `
    <form id="form-modale-alerte">
      <!-- Migration 128 : un problème pour la mairie, ou un avis « perdu / trouvé » pour tout le village. -->
      <div class="choix-nature-alerte" role="radiogroup" aria-label="Type d'alerte">
        <button type="button" data-nature="signalement">🚨 Un problème</button>
        <button type="button" data-nature="perdu">🔎 J'ai perdu</button>
        <button type="button" data-nature="trouve">🙌 J'ai trouvé</button>
      </div>
      <p class="aide-nature-alerte" id="aide-nature-alerte"></p>
      <input type="text" id="titre-alerte-modale" placeholder="Titre du signalement" maxlength="150" required>
      <textarea id="description-alerte-modale" placeholder="Décrivez le problème" required></textarea>

      ${htmlChoixPositionAlerte('alerte', 'Sans position, le signalement reste dans la liste mais n’apparaît pas sur la carte.')}

      <label class="option-signalement-seul" style="display:flex;align-items:center;gap:8px;margin:10px 0;font-size:13.5px;">
        <input type="checkbox" id="urgent-alerte-modale" style="width:auto;margin:0;">
        🚨 Signalement urgent (danger immédiat)
      </label>
      ${['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE) ? `
      <label class="option-signalement-seul" style="display:flex;align-items:center;gap:8px;margin:10px 0;font-size:13.5px;">
        <input type="checkbox" id="notifier-habitants-alerte-modale" style="width:auto;margin:0;">
        📢 Prévenir tous les habitants par notification (coupure d'eau, route fermée…)
      </label>` : ''}

      <label class="label-champ-edition">Photo (optionnel)</label>
      <input type="file" id="image-alerte-modale" accept="image/jpeg,image/png,image/webp">
      <div id="apercu-image-alerte-modale" class="apercu-images-modale"></div>

      <button type="submit" id="btn-envoyer-alerte" style="margin-top:12px;">Signaler</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire(natureInitiale === 'signalement' ? 'Signaler un problème' : 'Perdu ou trouvé', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  let nature = natureInitiale;
  const appliquerNature = () => {
    corps.querySelectorAll('[data-nature]').forEach((b) => b.classList.toggle('actif', b.dataset.nature === nature));
    const avis = NATURES_AVIS[nature];
    corps.querySelector('#titre-alerte-modale').placeholder = avis ? avis.placeholder : 'Titre du signalement';
    corps.querySelector('#description-alerte-modale').placeholder = avis ? 'Description, lieu, date, comment vous joindre…' : 'Décrivez le problème';
    corps.querySelector('#aide-nature-alerte').textContent = avis ? `${avis.aide} Les habitants qui le souhaitent sont prévenus.` : 'La mairie est prévenue et suit le traitement.';
    corps.querySelectorAll('.option-signalement-seul').forEach((o) => { o.hidden = Boolean(avis); });
    corps.querySelector('#btn-envoyer-alerte').textContent = avis ? 'Publier l\'avis' : 'Signaler';
  };
  corps.querySelectorAll('[data-nature]').forEach((b) => b.addEventListener('click', () => { nature = b.dataset.nature; appliquerNature(); }));
  appliquerNature();

  // La photo choisie avec son champ « Que montre la photo ? » (accessibilité, lot 3).
  const inputImage = corps.querySelector('#image-alerte-modale');
  const apercuImage = corps.querySelector('#apercu-image-alerte-modale');
  inputImage.addEventListener('change', () => afficherApercuPhotosDecrites(apercuImage, inputImage.files, 1));

  initChoixPositionAlerte(corps, 'alerte');

  corps.querySelector('#form-modale-alerte').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titre = corps.querySelector('#titre-alerte-modale').value.trim();
    const description = corps.querySelector('#description-alerte-modale').value.trim();
    const urgent = corps.querySelector('#urgent-alerte-modale').checked;
    const notifier_habitants = !!corps.querySelector('#notifier-habitants-alerte-modale')?.checked;
    if (!titre || !description) return;

    let image_r2_keys;
    let images_textes_alternatifs;
    const fichier = corps.querySelector('#image-alerte-modale').files[0];
    if (fichier) {
      try {
        const compresse = await compresserImage(fichier);
        const resUpload = await appelApi(`/${window.COMMUNE_SLUG}/alertes/upload`, {
          method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse,
        });
        if (!resUpload.ok) {
          const data = await resUpload.json().catch(() => ({}));
          alert(texteErreur(data, 'Échec de l\'envoi de la photo.'));
          return;
        }
        const { key } = await resUpload.json();
        image_r2_keys = [key];
        images_textes_alternatifs = lireDescriptionsPhotos(apercuImage).slice(0, 1);
      } catch { alert('Échec de l\'envoi de la photo.'); return; }
    }

    const res = await appelApi(`/${window.COMMUNE_SLUG}/alertes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titre, description, nature, urgent: nature === 'signalement' && urgent, notifier_habitants: nature === 'signalement' && notifier_habitants,
        ...(positionSelectionneeAlerte ? { lat: positionSelectionneeAlerte.lat, lng: positionSelectionneeAlerte.lng } : {}),
        image_r2_keys, images_textes_alternatifs,
      }),
    });

    if (res.ok) {
      const data = await res.json();
      fermerModaleFormulaire(overlay);
      traiterRecompense?.(data);
      chargerAlertes();
    } else {
      const data = await res.json();
      afficherToastMessage(texteErreur(data, 'Erreur lors du signalement'), 'erreur');
    }
  });
}
