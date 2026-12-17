// frontend/js/enigmes.js
let enigmesCache = [];
let idEnigmeDetailOuverte = null;

async function chargerEnigmes() {
  // Explorateur sans village choisi : l'invitation à choisir est affichée côté parcours.
  if (window.EST_EXPLORATEUR && !villageVisite) {
    enigmesCache = [];
    idEnigmeDetailOuverte = null;
    renderListeEnigmes([]);
    return;
  }
  // En visite (villageVisite, voir chasse-tresor.js), la liste vient du même appel que les chasses.
  const res = await appelApi(villageVisite ? `/${window.COMMUNE_SLUG}/jeux-ailleurs/${villageVisite.slug}` : `/${window.COMMUNE_SLUG}/enigmes`);
  if (!res.ok) return;
  const { enigmes } = await res.json();
  enigmesCache = enigmes;

  if (idEnigmeDetailOuverte) {
    const enigme = enigmes.find((e) => e.id === idEnigmeDetailOuverte);
    if (enigme) { renderDetailEnigme(enigme); return; }
    idEnigmeDetailOuverte = null; // supprimée entre-temps
  }
  renderListeEnigmes(enigmes);
}

// ── Énigmes photo — refonte du 2026-12-07 (maquette validée par Léandre) : seules les énigmes
// À TROUVER s'affichent en grand ; celles déjà trouvées et les siennes sont rangées dans deux
// lignes repliées. La dernière case invite à proposer la sienne. ──
const ENIGMES_VISIBLES = 6;
const DUREE_NOUVEAUTE_MS = 7 * 24 * 3600 * 1000;

function renderListeEnigmes(enigmes) {
  document.getElementById('onglet-chasse-tresor').classList.remove('detail-enigme-ouvert');
  document.getElementById('vue-liste-enigmes').hidden = false;
  document.getElementById('vue-detail-enigme').hidden = true;
  const section = document.getElementById('sous-contenu-enigmes');
  const conteneur = document.getElementById('liste-enigmes');
  const autres = document.getElementById('autres-enigmes');
  const aide = document.getElementById('aide-enigmes');
  const compte = document.getElementById('compte-enigmes');
  conteneur.innerHTML = '';
  autres.innerHTML = '';
  document.querySelectorAll('.btn-plus-enigmes').forEach((b) => b.remove());

  // Explorateur sans village : rien à montrer ici, la carte « Où êtes-vous ? » suffit.
  section.hidden = !!window.EST_EXPLORATEUR && !villageVisite;
  if (section.hidden) return;

  const peutProposer = !villageVisite && !window.EST_EXPLORATEUR;
  const aTrouver = enigmes.filter((e) => !e.deja_trouve && !e.est_moi);
  const trouvees = enigmes.filter((e) => e.deja_trouve && !e.est_moi);
  const miennes = enigmes.filter((e) => e.est_moi);
  compte.textContent = aTrouver.length ? `${aTrouver.length} à trouver` : '';
  aide.hidden = !aTrouver.length;

  if (!aTrouver.length) {
    const message = !enigmes.length
      ? (villageVisite
        ? 'Aucune énigme photo dans ce village pour l’instant.'
        : 'Aucune énigme pour l’instant&nbsp;: photographiez un coin du village et lancez la première&nbsp;! Badge 🥇 Premier du village à la clé.')
      : '🎉 Vous avez trouvé toutes les énigmes du village. À vous d’en proposer une&nbsp;!';
    conteneur.insertAdjacentHTML('beforeend', `<p class="message-enigmes">${message}</p>`);
  }
  const afficher = (liste) => liste.forEach((e) => conteneur.appendChild(renderCarteEnigme(e)));
  // Case « Proposer » comprise, la grille tient sur trois rangées ; le reste se déplie.
  const limite = peutProposer ? ENIGMES_VISIBLES - 1 : ENIGMES_VISIBLES;
  afficher(aTrouver.slice(0, limite));
  if (peutProposer) {
    conteneur.insertAdjacentHTML('beforeend', `
      <button type="button" class="case-proposer-enigme btn-proposer-enigme">
        <span aria-hidden="true">📸</span><span>Proposer une énigme</span>
      </button>`);
  }
  if (aTrouver.length > limite) {
    const plus = document.createElement('button');
    plus.type = 'button';
    plus.className = 'btn-secondaire-explorer btn-plus-enigmes';
    plus.textContent = `Voir les ${aTrouver.length - limite} autres énigmes`;
    plus.addEventListener('click', () => {
      const proposer = conteneur.querySelector('.case-proposer-enigme');
      aTrouver.slice(limite).forEach((e) => conteneur.insertBefore(renderCarteEnigme(e), proposer));
      plus.remove();
    });
    conteneur.after(plus);
  }

  const ligneRepliee = (titre, liste) => {
    if (!liste.length) return null;
    const details = document.createElement('details');
    details.className = 'ligne-repliee';
    details.innerHTML = `<summary><span>${titre}</span><em>${liste.length}</em></summary><div class="contenu-replie"><div class="grille-enigmes grille-enigmes-petite"></div></div>`;
    const grille = details.querySelector('.grille-enigmes');
    liste.forEach((e) => grille.appendChild(renderCarteEnigme(e, true)));
    return details;
  };
  [ligneRepliee('✓ Déjà trouvées', trouvees), ligneRepliee('📸 Vos énigmes', miennes)]
    .filter(Boolean).forEach((d) => autres.appendChild(d));
  autres.hidden = !autres.children.length;
}

// Case d'une énigme : la photo en grand, et une seule information (nouvelle, déjà trouvée, ou par
// combien de joueurs). petite = dans une ligne repliée (trouvées, les vôtres).
function renderCarteEnigme(enigme, petite = false) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `carte-enigme-vignette${petite ? ' petite' : ''}`;
  el.setAttribute('aria-label', enigme.est_moi ? 'Votre énigme' : enigme.deja_trouve ? 'Énigme trouvée' : 'Énigme à trouver');
  const nouvelle = !enigme.est_moi && !enigme.deja_trouve && enigme.created_at && Date.now() - new Date(enigme.created_at).getTime() < DUREE_NOUVEAUTE_MS;
  const n = enigme.total_trouveurs || 0;
  const etiquette = enigme.est_moi
    ? (n ? `Trouvée par ${n}` : 'Pas encore trouvée')
    : enigme.deja_trouve ? '' : (n ? `Trouvée par ${n}` : 'Personne ne l’a trouvée');
  el.innerHTML = `
    <img src="${escapeAttr(enigme.url)}" loading="lazy" decoding="async" alt="">
    ${nouvelle ? '<span class="puce-nouvelle-enigme">Nouveau</span>' : ''}
    ${enigme.deja_trouve ? '<span class="coche-vignette" aria-hidden="true">✓</span>' : ''}
    ${etiquette ? `<span class="etiquette-vignette">${etiquette}</span>` : ''}
  `;
  el.addEventListener('click', () => ouvrirDetailEnigme(enigme.id));
  return el;
}

// ── Écran de détail dédié — reste stable pendant tout le flux GPS/validation. ──

function ouvrirDetailEnigme(id) {
  idEnigmeDetailOuverte = id;
  const enigme = enigmesCache.find((e) => e.id === id);
  if (enigme) { renderDetailEnigme(enigme); remonterEnHautExplorer(); }
}

function fermerDetailEnigme() {
  idEnigmeDetailOuverte = null;
  renderListeEnigmes(enigmesCache);
  document.getElementById('section-trouve-la-photo')?.scrollIntoView({ block: 'start' });
}

// ── Écran d'une énigme (refonte 2026-12-07) : la photo en grand, l'indice, le geste « Je suis
// ici ». Reste stable pendant tout le flux GPS/validation. ──
function renderDetailEnigme(enigme) {
  // Un seul écran de détail à la fois dans l'onglet.
  if (idChasseDetailOuverte) { arreterSuiviBalade(); idChasseDetailOuverte = null; renderListeChasses(chassesCache); }
  document.getElementById('onglet-chasse-tresor').classList.add('detail-enigme-ouvert');
  document.getElementById('vue-liste-enigmes').hidden = true;
  const zone = document.getElementById('vue-detail-enigme');
  zone.hidden = false;
  const n = enigme.total_trouveurs || 0;
  const peutSupprimer = !villageVisite && (enigme.est_moi || ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE));

  zone.innerHTML = `
    <div class="hero-enigme">
      <img src="${escapeAttr(enigme.url)}" class="image-detail-enigme" alt="Énigme photo : un détail du village à retrouver sur place.">
      <button type="button" class="btn-retour-hero" aria-label="Retour aux énigmes" title="Retour aux énigmes">←</button>
      <span class="puce-parcours puce-hero-enigme">${enigme.est_moi ? '📸 Votre énigme' : enigme.deja_trouve ? '✓ Trouvée' : '📸 Énigme photo'}</span>
      <span class="loupe-enigme" aria-hidden="true">⤢</span>
    </div>
    <div class="carte-etape-en-cours carte-enigme-detail">
      <strong class="question-enigme">${enigme.est_moi ? 'Votre photo attend ses détectives.' : enigme.deja_trouve ? 'Bien joué, vous l’avez trouvée&nbsp;!' : 'Où a été prise cette photo&nbsp;?'}</strong>
      ${enigme.indice ? `<p class="indice-enigme">💡 ${escapeAttr(enigme.indice)}</p>` : ''}
      <p class="meta-enigme">${n ? `Trouvée par ${n} personne${n > 1 ? 's' : ''}` : (enigme.est_moi ? 'Personne ne l’a encore trouvée.' : 'Personne ne l’a encore trouvée&nbsp;: soyez le premier&nbsp;!')}</p>
      ${enigme.deja_trouve && enigme.distance_metres != null ? `<p class="trouve-enigme">🎉 Trouvée à ${enigme.distance_metres} m près</p>` : ''}
      <p class="thermo-enigme" id="thermo-enigme" hidden></p>
      ${!enigme.est_moi && !enigme.deja_trouve ? '<button type="button" class="btn-principal-explorer btn-je-suis-ici">📍 Je suis ici&nbsp;!</button><p class="aide-repliee">Rendez-vous à l’endroit de la photo, puis appuyez&nbsp;: votre position est vérifiée, jamais enregistrée.</p>' : ''}
    </div>
    ${enigme.lat != null ? '<div id="carte-enigme-trouvee" class="mini-carte-position carte-enigme-trouvee"></div>' : ''}
    <div class="actions-discretes-explorer">
      ${!enigme.est_moi ? `<button type="button" class="lien-discret-explorer btn-signaler-enigme" ${enigme.deja_signale ? 'disabled' : ''}>${enigme.deja_signale ? 'Signalée' : '🚩 Signaler'}</button>` : ''}
      ${peutSupprimer ? '<button type="button" class="lien-danger-explorer btn-supprimer-enigme">Supprimer</button>' : ''}
    </div>
  `;

  zone.querySelector('.btn-retour-hero').addEventListener('click', () => fermerDetailEnigme());
  // Énigme photo : dérogation déclarée (accessibilite.html) — décrire la photo donnerait la réponse.
  rendrePhotoAgrandissable(zone.querySelector('.image-detail-enigme'), enigme.url, 'Énigme photo : un détail du village à retrouver sur place.', '');

  zone.querySelector('.btn-je-suis-ici')?.addEventListener('click', (e) => tenterEnigme(enigme.id, e.currentTarget));
  // Lieu révélé (énigme trouvée ou sa propre énigme) : petite carte. Les coordonnées ne sont
  // envoyées par le serveur que dans ces deux cas (voir listerEnigmesJouables).
  if (enigme.lat != null) {
    const carte = L.map('carte-enigme-trouvee', { zoomControl: false, attributionControl: false }).setView([enigme.lat, enigme.lng], 17);
    L.tileLayer(
      'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
      { maxNativeZoom: 19, maxZoom: 19 },
    ).addTo(carte);
    L.marker([enigme.lat, enigme.lng], { icon: L.divIcon({ className: '', html: '<span class="pastille-balade etat-validee">📸</span>', iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(carte);
    setTimeout(() => carte.invalidateSize(), 120);
  }
  zone.querySelector('.btn-signaler-enigme')?.addEventListener('click', async () => {
    if (!confirm('Signaler cette énigme comme inappropriée ? Elle sera masquée en attente de revue par la mairie.')) return;
    await appelApi(urlJeux('enigmes', `/${enigme.id}/signaler`), { method: 'POST' });
    idEnigmeDetailOuverte = null;
    chargerEnigmes();
  });
  zone.querySelector('.btn-supprimer-enigme')?.addEventListener('click', async () => {
    if (!confirm('Supprimer cette énigme ?')) return;
    if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/enigmes/${enigme.id}`, 'Énigme supprimée.')) return;
    idEnigmeDetailOuverte = null;
    chargerEnigmes();
  });
}

function tenterEnigme(enigmeId, bouton) {
  if (!navigator.geolocation) {
    afficherToastMessage('La géolocalisation n\'est pas disponible sur cet appareil.', 'erreur');
    return;
  }
  bouton.disabled = true;
  bouton.textContent = 'Localisation en cours…';

  obtenirPositionPrecise((precision) => {
    bouton.textContent = `Précision : ±${Math.round(precision)} m…`;
  }).then(async (position) => {
    const res = await appelApi(urlJeux('enigmes', `/${enigmeId}/valider`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lat: position.coords.latitude, lng: position.coords.longitude }),
    });
    const data = await res.json();
    if (!res.ok) {
      afficherToastMessage(data.erreur || 'Erreur', 'erreur');
      bouton.disabled = false;
      bouton.textContent = '📍 Je suis ici !';
      return;
    }

    if (data.reussi) {
      traiterRecompense(data);
      afficherToastMessage(`Bravo, trouvé ! Vous étiez à ${data.distance_metres} m du bon endroit.`, 'succes');
      chargerEnigmes(); // l'écran de détail reste ouvert, juste rafraîchi avec le nouvel état
    } else {
      // Thermomètre ludique plutôt qu'un simple message d'erreur (rayon par défaut : 40 m).
      const thermo = document.getElementById('thermo-enigme');
      const temp = temperatureDistance(data.distance_metres, 40);
      if (thermo) {
        thermo.hidden = false;
        thermo.dataset.etat = temp.cle;
        thermo.innerHTML = `<strong>${temp.texte}</strong> · environ ${formaterDistance(data.distance_metres)} du lieu de la photo. Déplacez-vous et réessayez !`;
      }
      afficherToastMessage(`Pas encore : ${temp.texte.toLowerCase()}, environ ${formaterDistance(data.distance_metres)}.`, 'erreur');
      bouton.disabled = false;
      bouton.textContent = '📍 Je suis ici !';
    }
  }).catch(() => {
    afficherToastMessage('Impossible de récupérer votre position. Vérifiez que la géolocalisation est autorisée.', 'erreur');
    bouton.disabled = false;
    bouton.textContent = '📍 Je suis ici !';
  });
}

// La case « Proposer une énigme » est redessinée à chaque rendu de la liste : un seul écouteur,
// posé sur la section, sert toutes ses versions.
function initFormulaireEnigme() {
  document.getElementById('sous-contenu-enigmes')?.addEventListener('click', (e) => {
    if (e.target.closest('.btn-proposer-enigme')) ouvrirModaleCreationEnigme();
  });
}

function ouvrirModaleCreationEnigme() {
  const html = `
    <form id="form-modale-enigme">
      <p class="aide-couverture" style="margin-top:0;">Sur place, photographiez un détail précis du village (une gargouille, une plaque, un vieux portail…)&nbsp;: les autres habitants devront s’y rendre pour la trouver. L’endroit reste secret jusqu’à ce qu’ils le trouvent.</p>
      <input type="file" id="fichier-enigme-modale" aria-label="Photo du détail à trouver" title="Photo du détail à trouver" accept="image/*" capture="environment" required>
      <input type="text" id="indice-enigme-modale" placeholder="Indice (facultatif) : « Levez les yeux près de l’école »" maxlength="200">
      <button type="submit">Publier mon énigme</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('📸 Proposer une énigme photo', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  corps.querySelector('#form-modale-enigme').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fichier = corps.querySelector('#fichier-enigme-modale').files[0];
    if (!fichier) return;
    if (!navigator.geolocation) {
      afficherToastMessage('La géolocalisation n\'est pas disponible sur cet appareil.', 'erreur');
      return;
    }
    const indice = corps.querySelector('#indice-enigme-modale').value.trim();
    const boutonSubmit = corps.querySelector('button[type="submit"]');
    boutonSubmit.disabled = true;
    boutonSubmit.textContent = 'Localisation en cours…';

    obtenirPositionPrecise((precision) => {
      boutonSubmit.textContent = `Précision : ±${Math.round(precision)} m…`;
    }).then(async (position) => {
      try {
        const compresse = await compresserImage(fichier, 1400, 0.8);
        const resUpload = await appelApi(`/${window.COMMUNE_SLUG}/enigmes/upload`, {
          method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse,
        });
        if (!resUpload.ok) {
          const data = await resUpload.json().catch(() => ({}));
          afficherToastMessage(data.erreur || 'Upload refusé par le serveur.', 'erreur');
          return;
        }
        const { key } = await resUpload.json();

        const res = await appelApi(`/${window.COMMUNE_SLUG}/enigmes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ r2_key: key, indice, lat: position.coords.latitude, lng: position.coords.longitude }),
        });
        if (res.ok) {
          traiterRecompense(await res.clone().json());
          fermerModaleFormulaire(overlay);
          chargerEnigmes();
        } else {
          const data = await res.json();
          afficherToastMessage(data.erreur || 'Erreur de publication', 'erreur');
        }
      } catch {
        afficherToastMessage('Échec de la publication.', 'erreur');
      } finally {
        boutonSubmit.disabled = false;
        boutonSubmit.textContent = 'Publier mon énigme';
      }
    }).catch(() => {
      afficherToastMessage('Impossible de récupérer votre position. Vérifiez que la géolocalisation est autorisée.', 'erreur');
      boutonSubmit.disabled = false;
      boutonSubmit.textContent = 'Publier mon énigme';
    });
  });
}
