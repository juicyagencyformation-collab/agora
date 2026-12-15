// frontend/js/geocachettes.js
// Géocachettes (lot 1, 2026-12-15, maquette validée par Léandre) : des boîtes cachées par les
// habitants. Section de l'onglet Explorer : carte, filtres, « Autour de vous » (avec les villages
// voisins), trouver (QR ou code + position), fiche et registre, cacher une boîte, étiquette à
// imprimer, signaler ; et la file de la mairie dans Modération.
// Serveur : worker/src/routes/geocachettes.ts (chez soi), worker/src/routes/jeux_ailleurs.ts
// (autres villages, Explorateurs). Le code de l'étiquette n'arrive jamais ici, sauf pour imprimer
// l'étiquette (auteur ou mairie). Objets voyageurs (lot 4) : geocachettes-objets.js, chargé après.

const TUILES_IGN_GEO = 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
const RAYON_VOISINS_GEO_KM = 15;
const NB_GEO_VISIBLES = 6;

// Dessins proposés pour le badge (liste non exhaustive, validée le 2026-12-15). Les drapeaux
// s'affichent en lettres sur Chrome/Edge sous Windows : c'est le système, pas l'appli.
const THEMES_BADGES_GEO = [
  ['Patrimoine', '⛪ 🏰 🏛️ ⛲ 🗿 🕰️ 🔔 🏠 🏡 🏚️ 🧱 🌉 🗼 🏭 🚂 ⚓ 🎠 🪦 🛖 🏟️'],
  ['Nature', '🌳 🌲 🌿 🍀 🌾 🌻 🌷 🌸 🍄 🍁 🍂 🌰 🪵 🪨 ⛰️ 🌄 🌈 ☀️ 🌙 ⭐'],
  ['Eau', '🫧 💧 🌊 🏞️ 🛶 ⛵ 🎣 🐟 🐠 🦆 🦢 🐸 🪷 🐚 🦀 ⛱️'],
  ['Animaux', '🐄 🐑 🐐 🐖 🐓 🐴 🐇 🦔 🦊 🦌 🐿️ 🦉 🐝 🦋 🐞 🐌 🐈 🐕 🦇 🐦 🐺 🦡'],
  ['Village', '🚲 🚜 🧺 🍞 🥖 🧀 🍎 🍐 🍇 🥕 🍷 🍺 ☕ 🎪 🎨 🎭 🎵 ⚽ 🏉 📚 ✉️ 🛒'],
  ['Trésor', '🗝️ 🔑 💎 🪙 🧭 🗺️ 📦 🎁 🏆 🎯 🔍 🧩 👑 🪄 🕯️ 🔮'],
  ['Drapeaux', '🇫🇷 🇪🇺 🏳️ 🏴 🚩 🏁 🏳️‍🌈 🎌 🇧🇪 🇨🇭 🇱🇺 🇲🇨 🇬🇧 🇮🇪 🇩🇪 🇮🇹 🇪🇸 🇵🇹 🇳🇱 🇵🇱 🇺🇦 🇨🇦 🇺🇸 🇧🇷'],
];
const TAILLES_GEO = { micro: ['Micro', 'tube, aimant'], petite: ['Petite', 'boîte à bonbons'], moyenne: ['Moyenne', 'boîte repas'] };
const DIFFICULTES_GEO = { 1: '●○○ Facile', 2: '●●○ Moyen', 3: '●●● Difficile' };
const FILTRES_GEO = [['en_famille', '👨‍👩‍👧 En famille'], ['accessible', '♿ Accessible'], ['courte', '⏱️ 15 min max']];
const STATUTS_GEO = {
  en_attente: ['⏳ En attente', 'attente'], active: ['✓ Publiée', 'publiee'], refusee: ['Refusée', 'refusee'],
  masquee: ['Masquée (signalée)', 'refusee'], pause: ['⏸️ En pause', 'attente'], brouillon: ['📝 Brouillon', 'brouillon'],
};

let geoEtat = { cachettes: [], mesCachettes: [], collection: [], sac: [], mesObjets: [], aTraiter: 0, rayon: 40, position: null, filtres: new Set(), tout: false };
let carteGeo = null;
let coucheGeo = null;
let chargementGeo = 0;

const estChezMoiGeo = () => !villageVisite && !window.EST_EXPLORATEUR;
const urlGeoAilleurs = (chemin = '') => `/${window.COMMUNE_SLUG}/jeux-ailleurs/geocachettes${chemin}`;
const urlGeoChezMoi = (chemin = '') => `/${window.COMMUNE_SLUG}/geocachettes${chemin}`;
const dateCourteGeo = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const dateLongueGeo = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
// (pluriel existe déjà dans dashboard.js : nom propre ici, et chaque mot s'accorde : « 3 géocachettes trouvées »)
const plurielGeo = (n, mots) => `${n} ${n > 1 ? mots.split(' ').map((m) => m + 's').join(' ') : mots}`;

// ── Statistiques (lot 3) : des nombres, jamais un nom ──

const moisGeo = (m, format) => new Date(`${m}-15T12:00:00`).toLocaleDateString('fr-FR', { month: format });

// Une barre par mois (une seule série : pas de légende). Valeur écrite sur le mois le plus fort et sur
// le mois en cours ; chaque mois est lu en entier par les lecteurs d'écran.
function barresMoisGeo(parMois) {
  const max = Math.max(...parMois.map((m) => m.nb));
  if (!max) return '<p class="aide-repliee">Aucune trouvaille ces 6 derniers mois.</p>';
  const iMax = parMois.findIndex((m) => m.nb === max);
  return `<ul class="barres-geo" aria-label="Trouvailles par mois, sur les 6 derniers mois">${parMois.map((m, i) => {
    const ecrite = m.nb && (i === iMax || i === parMois.length - 1);
    return `<li title="${moisGeo(m.mois, 'long')} : ${plurielGeo(m.nb, 'trouvaille')}">
      <span class="colonne-barre-geo" aria-hidden="true">${ecrite ? `<span class="valeur-barre-geo">${m.nb}</span>` : ''}<span class="barre-geo${m.nb ? '' : ' vide'}" style="height:${Math.round((m.nb / max) * 100)}%"></span></span>
      <span class="mois-barre-geo" aria-hidden="true">${moisGeo(m.mois, 'short').replace('.', '')}</span>
      <span class="visuellement-cache">${moisGeo(m.mois, 'long')} : ${plurielGeo(m.nb, 'trouvaille')}</span>
    </li>`;
  }).join('')}</ul>`;
}

function chiffresGeo(chiffres) {
  return `<dl class="chiffres-geo">${chiffres.map(([n, libelle, note]) => `<div><dt>${libelle}</dt><dd class="nombre-chiffre-geo">${n}</dd>${note ? `<dd class="note-chiffre-geo">${note}</dd>` : ''}</div>`).join('')}</dl>`;
}

// D'où viennent les joueurs : habitants, autres villages, gens de passage (Explorateurs).
function originesGeo(o, suffixe = '') {
  const parts = [
    o.habitants && `🏠 ${plurielGeo(o.habitants, 'habitant')}${suffixe}`,
    o.visiteurs && `🚲 ${o.visiteurs} d’autres villages`,
    o.explorateurs && `🧭 ${o.explorateurs} de passage`,
  ].filter(Boolean);
  return parts.length ? `<p class="origines-geo">${parts.map((p) => `<span>${p}</span>`).join('')}</p>` : '';
}

// Dans la fiche de sa cachette (et pour la mairie).
function statsFicheGeo(c) {
  const s = c.stats;
  const ailleurs = s.origines.visiteurs + s.origines.explorateurs;
  return `
    <details class="stats-geo"${c.est_moi ? ' open' : ''}>
      <summary>📊 ${c.est_moi ? 'Vos statistiques' : 'En chiffres'}</summary>
      ${chiffresGeo([[s.total, s.total > 1 ? 'trouvailles en tout' : 'trouvaille en tout'], [s.trente_jours, 'ces 30 derniers jours'], [ailleurs, 'venus d’ailleurs']])}
      ${barresMoisGeo(s.par_mois)}
      ${originesGeo(s.origines)}
      <p class="aide-repliee">${s.derniere ? `Dernière trouvaille le ${dateLongueGeo(s.derniere)}.` : 'Personne ne l’a encore trouvée.'}</p>
    </details>`;
}

// ── Chargement ──

async function chargerGeocachettes() {
  const section = document.getElementById('sous-contenu-geocachettes');
  if (!section) return;
  const jeton = ++chargementGeo;
  let cachettes = [];
  let mesCachettes = [];
  let collection = [];
  let sac = [];
  let mesObjets = [];
  let aTraiter = 0;
  try {
    if (estChezMoiGeo()) {
      const res = await appelApi(urlGeoChezMoi());
      if (!res.ok) { section.hidden = true; return; }
      const data = await res.json();
      ({ cachettes, collection } = data);
      mesCachettes = data.mes_cachettes;
      sac = data.sac || [];
      mesObjets = data.mes_objets || [];
      aTraiter = data.a_traiter;
      geoEtat.rayon = data.rayon_metres || 40;
    } else if (villageVisite) {
      const [res, resCol, resSac] = await Promise.all([
        appelApi(`/${window.COMMUNE_SLUG}/jeux-ailleurs/${encodeURIComponent(villageVisite.slug)}`),
        appelApi(urlGeoAilleurs('/ma-collection')),
        appelApi(urlGeoAilleurs('/objets')),
      ]);
      if (res.ok) cachettes = (await res.json()).geocachettes || [];
      if (resCol.ok) collection = (await resCol.json()).collection;
      if (resSac.ok) sac = (await resSac.json()).sac || [];
    } else {
      const [resCol, resSac] = await Promise.all([appelApi(urlGeoAilleurs('/ma-collection')), appelApi(urlGeoAilleurs('/objets'))]);
      if (resCol.ok) collection = (await resCol.json()).collection;
      if (resSac.ok) sac = (await resSac.json()).sac || [];
    }
  } catch { /* réseau : on garde la section vide */ }
  if (jeton !== chargementGeo) return;
  geoEtat = { ...geoEtat, cachettes, mesCachettes, collection, sac, mesObjets, aTraiter };
  renderGeocachettes();

  // Position (ou centre du village) : distances, et cachettes des villages voisins. Un Explorateur
  // sans village choisi voit tout ce qui est autour de lui.
  const position = await positionDeReference().catch(() => null);
  if (jeton !== chargementGeo) return;
  geoEtat.position = position;
  if (position && !villageVisite) {
    const rayon = window.EST_EXPLORATEUR ? 30 : RAYON_VOISINS_GEO_KM;
    const res = await appelApi(urlGeoAilleurs(`?lat=${position.lat}&lng=${position.lng}&rayon_km=${rayon}`)).catch(() => null);
    if (res?.ok && jeton === chargementGeo) {
      const voisines = (await res.json()).cachettes || [];
      const connues = new Set(geoEtat.cachettes.map((c) => c.id));
      geoEtat.cachettes = [...geoEtat.cachettes, ...voisines.filter((c) => !connues.has(c.id))];
    }
  }
  if (jeton === chargementGeo) renderGeocachettes();
}

function distanceGeo(c) {
  if (!geoEtat.position) return c.distance_metres ?? null;
  return distanceEtCap(geoEtat.position.lat, geoEtat.position.lng, c.lat, c.lng).distance;
}

// ── Section de l'onglet Explorer ──

function renderGeocachettes() {
  const section = document.getElementById('sous-contenu-geocachettes');
  if (!section) return;
  section.hidden = false;
  const peutCacher = estChezMoiGeo();
  document.getElementById('btn-cacher-geocachette').hidden = !peutCacher;

  const filtrees = geoEtat.cachettes
    .filter((c) => [...geoEtat.filtres].every((f) => c[f]))
    .map((c) => ({ ...c, distance: distanceGeo(c) }))
    .sort((a, b) => (a.deja_trouvee - b.deja_trouvee) || ((a.distance ?? Infinity) - (b.distance ?? Infinity)) || (b.created_at || '').localeCompare(a.created_at || ''));
  const aTrouver = geoEtat.cachettes.filter((c) => !c.deja_trouvee && !c.est_moi).length;
  document.getElementById('compte-geocachettes').textContent = aTrouver ? `${aTrouver} à trouver` : '';

  document.getElementById('filtres-geocachettes').innerHTML = FILTRES_GEO.map(([cle, libelle]) => `
    <button type="button" class="filtre-categorie-btn${geoEtat.filtres.has(cle) ? ' active' : ''}" aria-pressed="${geoEtat.filtres.has(cle)}" data-filtre="${cle}">${libelle}</button>`).join('');

  const liste = document.getElementById('liste-geocachettes');
  const titre = document.getElementById('titre-liste-geocachettes');
  titre.textContent = geoEtat.position ? 'Autour de vous' : (villageVisite ? `À ${villageVisite.nom}` : 'Dans le village');
  if (!geoEtat.cachettes.length) {
    liste.innerHTML = `<p class="message-geocachettes">${messageAucuneGeocachette()}</p>`;
  } else if (!filtrees.length) {
    liste.innerHTML = '<p class="message-geocachettes">Aucune cachette avec ces filtres : retirez-en un.</p>';
  } else {
    const visibles = geoEtat.tout ? filtrees : filtrees.slice(0, NB_GEO_VISIBLES);
    liste.innerHTML = visibles.map(htmlLigneGeocachette).join('')
      + (filtrees.length > visibles.length ? `<button type="button" class="btn-secondaire-explorer btn-plus-geocachettes">Voir les ${filtrees.length - visibles.length} autres</button>` : '');
  }
  renderAutresGeocachettes();
  dessinerCarteGeocachettes(filtrees);
}

function messageAucuneGeocachette() {
  if (window.EST_EXPLORATEUR && !villageVisite) {
    return geoEtat.position ? 'Aucune géocachette à moins de 30 km pour l’instant.' : 'Autorisez la localisation pour voir les géocachettes autour de vous.';
  }
  if (villageVisite) return 'Aucune géocachette dans ce village pour l’instant.';
  return 'Aucune géocachette pour l’instant&nbsp;: cachez la première boîte du village&nbsp;! Badge 📦 Poseur de boîte à la clé.';
}

function htmlLigneGeocachette(c) {
  const ailleurs = c.commune_nom && (!villageVisite || c.commune_slug !== villageVisite.slug);
  const etat = c.est_moi ? 'mienne' : c.deja_trouvee ? 'trouvee' : c.nb_trouveurs ? 'a-trouver' : 'vierge';
  const icone = { mienne: '🏠', trouvee: escapeAttr(c.badge_emoji), 'a-trouver': '📦', vierge: '⭐' }[etat];
  const ligne = c.est_moi
    ? `Votre cachette · ${c.nb_trouveurs ? `trouvée par ${c.nb_trouveurs}` : 'pas encore trouvée'}`
    : c.deja_trouvee
      ? '✓ Trouvée · badge dans votre collection'
      : [ailleurs ? escapeAttr(c.commune_nom) : null, `Difficulté ${DIFFICULTES_GEO[c.difficulte].split(' ')[0]}`, `${TAILLES_GEO[c.taille][0].toLowerCase()}`,
        c.nb_trouveurs ? plurielGeo(c.nb_trouveurs, 'trouveur') : 'personne encore'].filter(Boolean).join(' · ');
  return `
    <button type="button" class="ligne-geocachette" data-id="${c.id}">
      <span class="ic-ligne-geo etat-${etat}" aria-hidden="true">${icone}</span>
      <span class="texte-ligne-geo"><strong>${escapeAttr(c.nom)}</strong><small>${ligne}${c.nb_objets ? ` · 🧳 ${plurielGeo(c.nb_objets, 'objet')}` : ''}</small></span>
      ${c.distance != null ? `<span class="distance-ligne-geo">${formaterDistance(c.distance)}</span>` : ''}
    </button>`;
}

// Lignes repliées : mes cachettes (avec leur état), ma collection de badges, et la file de la mairie.
function renderAutresGeocachettes() {
  const zone = document.getElementById('autres-geocachettes');
  const blocs = [];
  if (geoEtat.aTraiter && ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE) && estChezMoiGeo()) {
    blocs.push(`<button type="button" class="ligne-mairie-geo btn-geo-vers-moderation"><span>🛡️ ${plurielGeo(geoEtat.aTraiter, 'cachette')} à examiner (Modération)</span><span aria-hidden="true">›</span></button>`);
  }
  if (geoEtat.mesCachettes.length) {
    blocs.push(`
      <details class="ligne-repliee">
        <summary><span>📦 Mes cachettes</span><em>${geoEtat.mesCachettes.length}</em></summary>
        <div class="contenu-replie liste-mes-geo">
          ${(() => {
            const total = geoEtat.mesCachettes.reduce((n, c) => n + (c.nb_trouveurs || 0), 0);
            return total ? `<p class="total-mes-geo">📊 Vos cachettes ont été trouvées <strong>${total} fois</strong>. Touchez-en une pour voir ses statistiques.</p>` : '';
          })()}
          ${geoEtat.mesCachettes.map((c) => {
            const [libelle, classe] = STATUTS_GEO[c.statut] || [c.statut, 'attente'];
            return `<button type="button" class="ligne-ma-geo" data-id="${c.id}"${c.statut === 'brouillon' ? ' data-brouillon="1"' : ''}>
              <span class="ic-ligne-geo etat-mienne" aria-hidden="true">${escapeAttr(c.badge_emoji)}</span>
              <span class="texte-ligne-geo"><strong>${escapeAttr(c.nom)}</strong>
                <small>${c.statut === 'brouillon' ? (c.lat == null ? '📍 À terminer : position à relever sur place' : `À terminer et envoyer · modifié le ${dateCourteGeo(c.updated_at || c.created_at)}`) : c.statut === 'refusee' && c.motif_refus ? `Refusée : ${escapeAttr(c.motif_refus)}` : c.statut === 'active' ? `Trouvée par ${c.nb_trouveurs}` : c.validation === 'plateforme' && c.statut === 'en_attente' ? 'Vérifiée par Plateforme-Agora (pas de mairie équipée ici)' : `Cachée le ${dateCourteGeo(c.created_at)}`}</small></span>
              <span class="statut-geo statut-${classe}">${libelle}</span>
            </button>`;
          }).join('')}
        </div>
      </details>`);
  }
  const objets = htmlObjetsVoyageursGeo();
  if (objets) blocs.push(objets);
  blocs.push(`
    <details class="ligne-repliee">
      <summary><span>🏅 Ma collection</span><em>${geoEtat.collection.length}</em></summary>
      <div class="contenu-replie">
        ${geoEtat.collection.length
          ? `<div class="collection-geo">${geoEtat.collection.map((b) => `
              <button type="button" class="badge-collection-geo" data-souvenir="${escapeAttr(b.id)}" aria-label="${escapeAttr(b.nom)}, ${escapeAttr(b.commune_nom)} : faire sa photo souvenir">
                <span class="medaille-geo petite" aria-hidden="true">${escapeAttr(b.badge_emoji)}</span>
                <strong>${escapeAttr(b.nom)}</strong><small>${escapeAttr(b.commune_nom)} · ${dateCourteGeo(b.date)}${b.premier ? ' · ⭐ 1er' : ''}</small>
                <span class="photo-collection-geo" aria-hidden="true">📸</span>
              </button>`).join('')}</div>
            <p class="aide-repliee">Touchez un badge pour faire sa photo souvenir.</p>`
          : '<p class="aide-repliee">Chaque géocachette trouvée y range son badge, avec le nom de son village.</p>'}
      </div>
    </details>`);
  zone.innerHTML = blocs.join('');
  zone.hidden = !blocs.length;
}

function pastilleCarteGeo(c) {
  const etat = c.est_moi ? 'mienne' : c.deja_trouvee ? 'trouvee' : c.nb_trouveurs ? 'a-trouver' : 'vierge';
  const icone = { mienne: '🏠', trouvee: '✓', 'a-trouver': '📦', vierge: '⭐' }[etat];
  return L.divIcon({ className: '', html: `<span class="epingle-geo etat-${etat}"><span>${icone}</span></span>`, iconSize: [32, 32], iconAnchor: [16, 32], popupAnchor: [0, -30] });
}

function dessinerCarteGeocachettes(liste) {
  const zone = document.getElementById('carte-geocachettes');
  if (!zone || typeof L === 'undefined') return;
  if (!carteGeo) {
    carteGeo = L.map(zone, { zoomControl: false, attributionControl: true, maxZoom: 19 });
    L.tileLayer(TUILES_IGN_GEO, { attribution: '© IGN', maxNativeZoom: 19, maxZoom: 19 }).addTo(carteGeo);
    coucheGeo = L.layerGroup().addTo(carteGeo);
    carteGeo.setView([window.COMMUNE_LAT ?? 46.6, window.COMMUNE_LNG ?? 2.4], window.COMMUNE_LAT != null ? 14 : 5);
  }
  coucheGeo.clearLayers();
  liste.forEach((c) => {
    const popup = document.createElement('div');
    popup.className = 'popup-geo';
    popup.innerHTML = `<strong>${escapeAttr(c.nom)}</strong>${c.commune_nom ? `<br><small>${escapeAttr(c.commune_nom)}</small>` : ''}<br>`;
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.textContent = 'Voir la fiche';
    bouton.addEventListener('click', () => ouvrirFicheGeocachette(c.id));
    popup.appendChild(bouton);
    L.marker([c.lat, c.lng], { icon: pastilleCarteGeo(c), title: c.nom, alt: c.nom }).bindPopup(popup).addTo(coucheGeo);
  });
  const points = liste.map((c) => [c.lat, c.lng]);
  if (geoEtat.position) {
    L.marker([geoEtat.position.lat, geoEtat.position.lng], {
      icon: L.divIcon({ className: '', html: '<span class="point-moi-geo"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
      title: 'Vous', alt: 'Votre position', keyboard: false,
    }).addTo(coucheGeo);
    points.push([geoEtat.position.lat, geoEtat.position.lng]);
  }
  setTimeout(() => {
    carteGeo.invalidateSize();
    if (points.length > 1) carteGeo.fitBounds(points, { padding: [28, 28], maxZoom: 16 });
    else if (points.length === 1) carteGeo.setView(points[0], 15);
  }, 120);
}

function recentrerCarteGeo() {
  if (!carteGeo) return;
  if (geoEtat.position) carteGeo.setView([geoEtat.position.lat, geoEtat.position.lng], 16);
  positionDeReference().then((p) => { if (p) { geoEtat.position = p; renderGeocachettes(); } }).catch(() => {});
}

// ── Fiche d'une cachette ──

function cacheGeoParId(id) {
  return geoEtat.cachettes.find((c) => c.id === id) || geoEtat.mesCachettes.find((c) => c.id === id) || null;
}

async function ouvrirFicheGeocachette(id) {
  const connue = cacheGeoParId(id);
  const ailleurs = (connue?.commune_slug && connue.commune_slug !== window.COMMUNE_SLUG) || !estChezMoiGeo();
  const res = await appelApi(ailleurs ? urlGeoAilleurs(`/fiche/${id}`) : urlGeoChezMoi(`/${id}`)).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) { afficherToastMessage(data?.erreur || 'Cette géocachette n’est plus disponible.', 'erreur'); return; }
  const c = { ...data, ailleurs };
  const village = c.commune_nom || window.COMMUNE_NOM || '';
  const overlay = ouvrirModaleFormulaire('📦 Géocachette', `
    <div class="fiche-geo">
      <div class="entete-fiche-geo">
        <span class="medaille-geo" aria-hidden="true">${escapeAttr(c.badge_emoji)}<small>${escapeAttr(village.toUpperCase().slice(0, 14))}</small></span>
        <div>
          <h4>${escapeAttr(c.nom)}</h4>
          <p>${escapeAttr(village)} · cachée par ${escapeAttr(c.cachee_par)} le ${dateLongueGeo(c.created_at)}</p>
          <p class="etat-fiche-geo">${c.est_moi ? statutLisibleGeo(c) : c.deja_trouvee ? '✓ Trouvée : son badge est dans votre collection' : 'Son badge vous attend 🏅'}</p>
        </div>
      </div>
      <div class="puces-fiche-geo">
        <span>Difficulté ${DIFFICULTES_GEO[c.difficulte]}</span><span>${TAILLES_GEO[c.taille][0]} boîte</span>
        ${c.en_famille ? '<span>👨‍👩‍👧 En famille</span>' : ''}${c.accessible ? '<span>♿ Accessible</span>' : ''}${c.courte ? '<span>⏱️ Moins de 15 min</span>' : ''}
      </div>
      ${c.photo_url ? `<img class="photo-fiche-geo" src="${escapeAttr(c.photo_url)}" alt="${escapeAttr(c.photo_description || 'Photo du lieu de la cachette')}" loading="lazy">` : ''}
      ${c.histoire ? `<p class="histoire-fiche-geo">${escapeAttr(c.histoire)}</p>` : ''}
      ${c.indice ? `<details class="indice-fiche-geo"><summary>💡 Besoin d’un indice&nbsp;?</summary><p>${escapeAttr(c.indice)}</p></details>` : ''}
      ${c.deja_trouvee && !c.est_moi ? `
        <div class="actions-fiche-geo">
          <button type="button" class="btn-principal-explorer btn-souvenir-fiche-geo">📸 Ma photo souvenir</button>
        </div>` : !c.est_moi && c.statut === 'active' ? `
        <div class="actions-fiche-geo">
          <a class="btn-secondaire-explorer btn-guider-geo" href="${escapeAttr(lienItineraire(c.lat, c.lng, c.nom))}" target="_blank" rel="noopener">🧭 M’y guider</a>
          <button type="button" class="btn-principal-explorer btn-trouver-fiche-geo">📷 J’ai trouvé&nbsp;: scanner</button>
        </div>
        <p class="aide-repliee centre">Le scan ne compte que sur place (moins de ${geoEtat.rayon} m). Votre position est vérifiée, jamais enregistrée.</p>` : ''}
      ${c.est_moi || c.peut_gerer ? `<div class="actions-fiche-geo">
        ${c.peut_imprimer ? '<button type="button" class="btn-principal-explorer btn-etiquette-geo">🖨️ Imprimer l’étiquette</button>' : ''}
        ${c.statut === 'pause' && (c.est_moi || c.peut_gerer) ? '<button type="button" class="btn-secondaire-explorer btn-remettre-geo">✓ Elle est en place : remettre en ligne</button>' : ''}
      </div>` : ''}
      ${htmlObjetsDansCachetteGeo(c)}
      ${c.stats ? statsFicheGeo(c) : ''}
      <div class="registre-geo">
        <div class="titre-registre-geo"><h5>📖 Registre des trouveurs</h5><span>${c.registre.total}</span></div>
        ${c.registre.premier ? `<p class="premier-registre-geo"><span aria-hidden="true">⭐</span> <span><strong>${escapeAttr(c.registre.premier.nom)}</strong> l’a trouvée en premier, le ${dateLongueGeo(c.registre.premier.date)}</span></p>` : ''}
        ${c.registre.derniers.length
          ? `<ul>${c.registre.derniers.map((r) => `<li><strong>${escapeAttr(r.nom)}${r.moi ? ' (vous)' : ''}</strong><span>${dateCourteGeo(r.date)}</span></li>`).join('')}</ul>`
          : `<p class="aide-repliee">${c.est_moi ? 'Personne ne l’a encore trouvée.' : 'Personne ne l’a encore trouvée : soyez le premier&nbsp;!'}</p>`}
        ${c.registre.total > c.registre.derniers.length ? `<p class="aide-repliee">… et ${c.registre.total - c.registre.derniers.length} autres avant eux.</p>` : ''}
      </div>
      <div class="actions-discretes-explorer">
        ${!c.est_moi && c.statut === 'active' ? `<button type="button" class="lien-discret-explorer btn-disparue-geo" ${c.mes_signalements.includes('disparue') ? 'disabled' : ''}>${c.mes_signalements.includes('disparue') ? 'Disparition signalée' : '📦 La boîte a disparu&nbsp;?'}</button>
          <button type="button" class="lien-discret-explorer btn-signaler-geo">🚩 Signaler</button>` : ''}
        ${(c.est_moi || c.peut_gerer) && c.statut !== 'masquee' ? '<button type="button" class="lien-danger-explorer btn-archiver-geo">Archiver</button>' : ''}
      </div>
    </div>`);
  overlay.classList.add('overlay-fiche-geo');
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const photo = corps.querySelector('.photo-fiche-geo');
  if (photo) rendrePhotoAgrandissable(photo, c.photo_url, c.photo_description || 'Photo du lieu de la cachette', c.nom);
  corps.querySelector('.btn-trouver-fiche-geo')?.addEventListener('click', () => ouvrirTrouverGeocachette(c));
  brancherObjetsDansCachetteGeo(corps, c);
  corps.querySelector('.btn-souvenir-fiche-geo')?.addEventListener('click', () => ouvrirSouvenirGeo({
    nom: c.nom, badge_emoji: c.badge_emoji, commune_nom: village,
    date: geoEtat.collection.find((b) => b.id === c.id)?.date || c.registre.derniers.find((r) => r.moi)?.date,
  }));
  corps.querySelector('.btn-etiquette-geo')?.addEventListener('click', () => imprimerEtiquetteGeocachette(c.id));
  corps.querySelector('.btn-disparue-geo')?.addEventListener('click', () => signalerGeocachette(c, 'disparue', overlay));
  corps.querySelector('.btn-signaler-geo')?.addEventListener('click', () => choisirSignalementGeo(c, overlay));
  corps.querySelector('.btn-remettre-geo')?.addEventListener('click', () => changerEtatGeo(c, 'remettre', overlay));
  corps.querySelector('.btn-archiver-geo')?.addEventListener('click', () => changerEtatGeo(c, 'archiver', overlay));
}

function statutLisibleGeo(c) {
  if (c.statut === 'en_attente') return c.validation === 'plateforme' ? '⏳ En attente : Plateforme-Agora la vérifie' : '⏳ En attente : la mairie la vérifie';
  if (c.statut === 'refusee') return `Refusée${c.motif_refus ? ` : ${escapeAttr(c.motif_refus)}` : ''}`;
  if (c.statut === 'pause') return '⏸️ En pause : des joueurs ne la trouvent plus. Allez voir !';
  if (c.statut === 'masquee') return 'Masquée après un signalement, en attente de revue';
  return `✓ Publiée · trouvée par ${plurielGeo(c.nb_trouveurs, 'personne')}`;
}

// ── Signaler ──

function choisirSignalementGeo(c, ficheOverlay) {
  const overlay = ouvrirModaleFormulaire('🚩 Signaler un problème', `
    <div class="choix-signalement-geo">
      <button type="button" data-type="abimee"><strong>🛠️ La boîte est abîmée</strong><small>Mouillée, cassée, étiquette illisible : la personne qui l’a cachée est prévenue.</small></button>
      <button type="button" data-type="inadaptee"><strong>⚠️ Lieu dangereux, privé ou contenu inadapté</strong><small>La cachette est retirée de la carte tout de suite, puis examinée.</small></button>
    </div>`);
  overlay.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', async () => {
    fermerModaleFormulaire(overlay);
    await signalerGeocachette(c, b.dataset.type, ficheOverlay);
  }));
}

async function signalerGeocachette(c, type, ficheOverlay) {
  if (type === 'disparue' && !confirm('Vous avez bien cherché sur place et la boîte n’y est plus ? Après 3 signalements, elle est mise en pause et la personne qui l’a cachée est prévenue.')) return;
  const url = c.ailleurs ? urlGeoAilleurs(`/${c.id}/signaler`) : urlGeoChezMoi(`/${c.id}/signaler`);
  const res = await appelApi(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { afficherToastMessage(data.erreur || 'Signalement impossible.', 'erreur'); return; }
  afficherToastMessage({ inadaptee: 'Merci : la cachette est retirée de la carte en attendant la revue.', disparue: 'Merci : c’est noté.', abimee: 'Merci : la personne qui l’a cachée est prévenue.' }[type], 'succes');
  if (ficheOverlay) fermerModaleFormulaire(ficheOverlay);
  chargerGeocachettes();
}

async function changerEtatGeo(c, action, ficheOverlay) {
  if (action === 'archiver' && !confirm('Archiver cette géocachette ? Elle disparaît de la carte (pensez à récupérer la boîte).')) return;
  const res = await appelApi(urlGeoChezMoi(`/${c.id}/etat`), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { afficherToastMessage(data.erreur || 'Action impossible.', 'erreur'); return; }
  afficherToastMessage(action === 'remettre' ? 'La cachette est de nouveau sur la carte.' : 'Cachette archivée.', 'succes');
  if (ficheOverlay) fermerModaleFormulaire(ficheOverlay);
  chargerGeocachettes();
  if (document.getElementById('liste-geocachettes-mairie')) chargerGeocachettesMairie();
}

// ── Trouver : QR (ou code à la main) + position ──

function arreterCameraGeo(zone) {
  zone?.querySelectorAll('video').forEach((v) => { v.srcObject?.getTracks?.().forEach((t) => t.stop()); v.srcObject = null; });
}

// cachette : celle de la fiche ouverte (facultatif, seulement pour le titre). codeInitial : code
// arrivé par l'adresse du QR (jouer.html → ?cachette=CODE) : on valide aussitôt.
function ouvrirTrouverGeocachette(cachette = null, codeInitial = '') {
  const overlay = ouvrirModaleFormulaire(cachette ? `📦 ${escapeAttr(cachette.nom)}` : '📦 J’ai trouvé une boîte', `
    <div class="trouver-geo">
      <p class="aide-trouver-geo">Ouvrez la boîte&nbsp;: scannez le QR code de l’étiquette, ou tapez le code à 6 caractères écrit dessous.</p>
      <button type="button" class="btn-principal-explorer btn-scanner-geo">📷 Scanner le QR code</button>
      <div id="zone-scanner-geo" class="zone-scanner-geo" hidden></div>
      <form class="form-code-geo" novalidate>
        <label for="code-geo">Code de l’étiquette</label>
        <div class="ligne-code-geo">
          <input id="code-geo" type="text" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="8" placeholder="Ex. 7KQ2M9" value="${escapeAttr(codeInitial)}">
          <button type="submit" class="btn-secondaire-explorer">Valider</button>
        </div>
      </form>
      <p class="etat-trouver-geo" role="status" aria-live="polite"></p>
    </div>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const zone = corps.querySelector('#zone-scanner-geo');
  const champ = corps.querySelector('#code-geo');
  const etat = corps.querySelector('.etat-trouver-geo');
  let enCours = false;
  // La caméra s'éteint quand la fenêtre se ferme, même par la croix ou le bouton retour.
  const veille = setInterval(() => { if (!document.body.contains(overlay)) { arreterCameraGeo(zone); clearInterval(veille); } }, 500);

  const tenter = async (brut) => {
    if (enCours) return;
    const texte = String(brut || '').trim();
    if (!texte) { signalerChampInvalide(champ, 'Tapez le code écrit sous le QR code.'); return; }
    enCours = true;
    arreterCameraGeo(zone);
    zone.hidden = true;
    const resultat = await validerCodeGeocachette(texte, etat);
    enCours = false;
    if (resultat?.reussi) {
      fermerModaleFormulaire(overlay);
      document.querySelectorAll('.overlay-fiche-geo').forEach((o) => fermerModaleFormulaire(o));
      // Chaque fermeture rend son entrée d'historique (history.back, asynchrone) : on attend
      // qu'elles soient passées, sinon l'écran Bravo poserait la sienne au milieu et serait refermé.
      for (let i = 0; i < 20 && fermetureModaleProgrammatique > 0; i++) await new Promise((r) => setTimeout(r, 50));
      celebrerGeocachetteTrouvee(resultat);
      chargerGeocachettes();
    }
  };
  corps.querySelector('.btn-scanner-geo').addEventListener('click', async () => {
    zone.hidden = false;
    etat.textContent = 'Visez le QR code collé dans la boîte.';
    try {
      await demarrerScannerQr('zone-scanner-geo', (texte) => {
        // QR d'un objet voyageur scanné ici par erreur : on passe à « Prendre l'objet ».
        const codeObjet = /[?&]objet=([A-Za-z0-9]{6})/.exec(texte)?.[1];
        if (codeObjet) {
          arreterCameraGeo(zone);
          fermerModaleFormulaire(overlay);
          setTimeout(() => ouvrirPrendreObjetGeo(codeObjet.toUpperCase()), 400);
          return;
        }
        const code = /[?&]cachette=([A-Za-z0-9]{6})/.exec(texte)?.[1] || texte;
        champ.value = code.toUpperCase().slice(0, 8);
        tenter(texte);
      });
    } catch {
      zone.hidden = true;
      etat.textContent = 'Caméra indisponible : tapez le code écrit sous le QR code.';
    }
  });
  corps.querySelector('.form-code-geo').addEventListener('submit', (e) => { e.preventDefault(); tenter(champ.value); });
  if (codeInitial) tenter(codeInitial);
}

// Envoie code + position. Chez soi d'abord (sauf Explorateur) ; une boîte d'un autre village est
// renvoyée par le serveur vers la porte « jeux ailleurs », et inversement.
async function validerCodeGeocachette(texte, etat) {
  let position;
  try {
    etat.textContent = 'Localisation en cours…';
    position = await obtenirPositionPrecise((p) => { etat.textContent = `Précision : ±${Math.round(p)} m…`; }, 10000, 15);
  } catch {
    etat.textContent = 'Impossible de connaître votre position : autorisez la localisation, puis réessayez.';
    return null;
  }
  const corps = JSON.stringify({ code: texte, lat: position.coords.latitude, lng: position.coords.longitude });
  const envoyer = async (url) => {
    const res = await appelApi(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: corps });
    return { res, data: await res.json().catch(() => ({})) };
  };
  etat.textContent = 'Vérification…';
  let { res, data } = await envoyer(window.EST_EXPLORATEUR ? urlGeoAilleurs('/trouver') : urlGeoChezMoi('/trouver'));
  if (res.status === 409 && data.autre_commune) ({ res, data } = await envoyer(urlGeoAilleurs('/trouver')));
  else if (res.status === 409 && data.chez_vous && !window.EST_EXPLORATEUR) ({ res, data } = await envoyer(urlGeoChezMoi('/trouver')));
  if (!res.ok) { etat.textContent = data.erreur || 'Vérification impossible, réessayez.'; return null; }
  if (!data.reussi) {
    const temp = temperatureDistance(data.distance_metres, data.rayon_metres || geoEtat.rayon);
    etat.innerHTML = `<strong>${temp.texte}</strong> : vous êtes à environ ${formaterDistance(data.distance_metres)} de la cachette. Rapprochez-vous à moins de ${data.rayon_metres || geoEtat.rayon} m, puis validez de nouveau.`;
    return data;
  }
  return data;
}

// Écran « Bravo » (maquette « Trouvée ») : le badge, les points, le rang au registre, le prochain palier.
function celebrerGeocachetteTrouvee(data) {
  const palier = data.prochain_palier;
  const fait = palier ? palier.seuil - palier.reste : data.total_trouvees;
  const overlay = ouvrirModaleFormulaire('Géocachette trouvée', `
    <div class="ecran-trouvee-geo">
      <p class="surtitre-trouvee-geo">GÉOCACHETTE TROUVÉE</p>
      <p class="titre-trouvee-geo">Bravo, vous l’avez trouvée&nbsp;!</p>
      <div class="grand-badge-geo" aria-hidden="true">
        <div><span>${escapeAttr(data.cachette.badge_emoji)}</span><strong>${escapeAttr(data.cachette.nom)}</strong><small>${escapeAttr((data.cachette.commune_nom || '').toUpperCase())} · ${new Date().getFullYear()}</small></div>
      </div>
      <div class="puces-trouvee-geo"><span class="xp">+${data.xp_gagne || 0} XP</span><span>🏅 Badge ajouté</span></div>
      <p class="rang-trouvee-geo">${data.premier ? 'Vous êtes <strong>le tout premier</strong> à la trouver ⭐' : `Vous êtes le <strong>${data.rang}<sup>e</sup> trouveur</strong>.`}<br>Votre nom est inscrit au registre de la cachette.</p>
      ${palier ? `
        <div class="palier-trouvee-geo">
          <div><span>${plurielGeo(data.total_trouvees, 'géocachette trouvée')}</span><span>${fait} / ${palier.seuil}</span></div>
          <div class="barre-palier-geo"><i style="width:${Math.round((fait / palier.seuil) * 100)}%"></i></div>
          <small>Plus que ${palier.reste} pour le badge « ${escapeAttr(palier.nom)} ».</small>
        </div>` : `<p class="rang-trouvee-geo">${plurielGeo(data.total_trouvees, 'géocachette trouvée')} : tous les paliers sont atteints&nbsp;!</p>`}
      <button type="button" class="btn-souvenir-trouvee-geo">📸 Prendre ma photo souvenir</button>
      <button type="button" class="btn-retour-trouvee-geo">Retour à la carte</button>
      <p class="conseil-trouvee-geo">Pensez à bien refermer la boîte et à la remettre à sa place.</p>
    </div>`);
  overlay.classList.add('overlay-trouvee-geo');
  annoncer(`Géocachette trouvée : ${data.cachette.nom}. ${data.xp_gagne || 0} points gagnés.`);
  const fermer = () => { fermerModaleFormulaire(overlay); traiterRecompense({ ...data, xp_gagne: 0 }); };
  overlay.querySelector('.btn-retour-trouvee-geo').addEventListener('click', fermer);
  // La photo souvenir s'ouvre par-dessus : en la fermant, on retrouve cet écran.
  overlay.querySelector('.btn-souvenir-trouvee-geo').addEventListener('click', () => ouvrirSouvenirGeo({
    nom: data.cachette.nom, badge_emoji: data.cachette.badge_emoji,
    commune_nom: data.cachette.commune_nom || window.COMMUNE_NOM || '', date: new Date().toISOString(),
  }));
}

// ── Cacher une boîte (ou reprendre un brouillon, migration 140) ──
// Le texte se prépare au chaud et s'enregistre en brouillon ; la position se relève SUR PLACE (le
// point relevé est gardé dans le brouillon) et l'épingle ne s'ajuste qu'à AJUSTEMENT_EPINGLE_GEO m
// autour (le serveur le vérifie aussi) ; l'envoi à la mairie se fait de n'importe où.
const AJUSTEMENT_EPINGLE_GEO = 30;

// Photo du lieu : compressée puis envoyée ; renvoie sa clé, ou null (message déjà affiché).
async function envoyerPhotoLieuGeo(fichier) {
  const compresse = await compresserImage(fichier, 1400, 0.8);
  const res = await appelApi(urlGeoChezMoi('/upload'), { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse });
  const up = await res.json().catch(() => ({}));
  if (!res.ok) { afficherToastMessage(up.erreur || 'Photo refusée.', 'erreur'); return null; }
  return up.key;
}

async function ouvrirCreationGeocachette(brouillonId = null) {
  let b = null;
  if (brouillonId) {
    const res = await appelApi(urlGeoChezMoi(`/${brouillonId}/brouillon`)).catch(() => null);
    b = await res?.json().catch(() => null);
    if (!res?.ok || !b) { afficherToastMessage(b?.erreur || 'Ce brouillon n’existe plus.', 'erreur'); return; }
  }
  const gestionnaire = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  const destinataire = gestionnaire ? null : (window.COMMUNE_ESPACE_OFFICIEL === false ? 'Plateforme-Agora' : 'la mairie');
  let position = b?.lat != null ? { lat: b.lat, lng: b.lng, precision: b.precision_metres ?? null } : null;
  let releve = b?.releve_lat != null ? { lat: b.releve_lat, lng: b.releve_lng } : (position ? { lat: position.lat, lng: position.lng } : null);
  let emoji = b?.badge_emoji || '🫧';
  let theme = Math.max(0, THEMES_BADGES_GEO.findIndex(([, liste]) => liste.split(' ').includes(emoji)));
  if (!THEMES_BADGES_GEO[theme][1].split(' ').includes(emoji)) theme = 2;
  let photoRetiree = false;
  let carte = null;
  let marqueur = null;
  let zone = null;
  const radios = (nom, valeurs, defaut) => Object.entries(valeurs).map(([v, l]) => `
    <label class="choix-geo"><input type="radio" name="${nom}" value="${v}" ${String(v) === String(defaut) ? 'checked' : ''}><span>${Array.isArray(l) ? `${l[0]}<small>${l[1]}</small>` : l}</span></label>`).join('');
  const coche = (v) => (v ? 'checked' : '');
  const overlay = ouvrirModaleFormulaire(b ? '📝 Reprendre mon brouillon' : '+ Cacher une boîte', `
    <form class="form-creation-geo" novalidate>
      <fieldset class="etape-geo">
        <legend>1. Où est cachée la boîte&nbsp;?</legend>
        <p class="aide-champ-geo">Sur place, debout à côté de la cachette&nbsp;: c’est ce point que les joueurs devront atteindre. Pas encore sur place&nbsp;? Remplissez le reste et enregistrez le brouillon&nbsp;: vous relèverez la position en posant la boîte.</p>
        <button type="button" class="btn-secondaire-explorer btn-position-geo">${position ? '📍 Relever de nouveau (sur place)' : '📍 Relever ma position ici'}</button>
        <div class="carte-creation-geo" id="carte-creation-geo" hidden></div>
        <p class="etat-position-geo" role="status" aria-live="polite"></p>
      </fieldset>
      <label class="etape-geo">2. Nom de la cachette
        <input type="text" name="nom" maxlength="60" required placeholder="Ex. Le vieux lavoir" value="${escapeAttr(b?.nom || '')}">
      </label>
      <label class="etape-geo">3. Racontez le lieu <span class="facultatif-geo">(facultatif)</span>
        <textarea name="histoire" rows="3" maxlength="600" placeholder="Une anecdote, un peu d’histoire…">${escapeAttr(b?.histoire || '')}</textarea>
      </label>
      <label class="etape-geo">4. Un indice <span class="facultatif-geo">(facultatif)</span>
        <input type="text" name="indice" maxlength="200" placeholder="Ex. Sous la pierre plate, à gauche des marches." value="${escapeAttr(b?.indice || '')}">
        <span class="aide-champ-geo">Caché aux joueurs tant qu’ils ne le demandent pas.</span>
      </label>
      <fieldset class="etape-geo"><legend>5. Taille de la boîte</legend><div class="choix-ligne-geo">${radios('taille', TAILLES_GEO, b?.taille || 'petite')}</div></fieldset>
      <fieldset class="etape-geo"><legend>6. Difficulté</legend><div class="choix-ligne-geo">${radios('difficulte', DIFFICULTES_GEO, b?.difficulte || 1)}</div></fieldset>
      <fieldset class="etape-geo cases-geo"><legend>7. Pour qui&nbsp;?</legend>
        <label><input type="checkbox" name="en_famille" ${coche(b?.en_famille)}> 👨‍👩‍👧 Facile avec des enfants</label>
        <label><input type="checkbox" name="accessible" ${coche(b?.accessible)}> ♿ Accessible en fauteuil ou en poussette</label>
        <label><input type="checkbox" name="courte" ${coche(b?.courte)}> ⏱️ Moins de 15 minutes</label>
      </fieldset>
      <fieldset class="etape-geo"><legend>8. Le dessin du badge</legend>
        <div class="apercu-badge-geo"><span class="medaille-geo" aria-hidden="true"><span class="emoji-apercu-geo">${emoji}</span><small>${escapeAttr((window.COMMUNE_NOM || '').toUpperCase().slice(0, 14))}</small></span><span>Votre badge, aux couleurs de ${escapeAttr(window.COMMUNE_NOM || 'votre village')}. Touchez un thème, puis un dessin.</span></div>
        <div class="themes-badge-geo" role="group" aria-label="Thèmes"></div>
        <div class="grille-emojis-geo" role="group" aria-label="Dessins"></div>
        <span class="aide-champ-geo">Liste non exhaustive&nbsp;: on pourra en ajouter.</span>
      </fieldset>
      <div class="etape-geo">9. Une photo du lieu <span class="facultatif-geo">(facultatif)</span>
        ${b?.photo_url ? `<div class="photo-brouillon-geo"><img src="${escapeAttr(b.photo_url)}" alt="${escapeAttr(b.photo_description || 'Photo du lieu')}"><button type="button" class="lien-danger-explorer btn-retirer-photo-geo">Retirer la photo</button></div>` : ''}
        <input type="file" name="photo" accept="image/*" aria-label="${b?.photo_url ? 'Remplacer la photo du lieu' : 'Photo du lieu (jamais la cachette elle-même)'}">
        <span class="aide-champ-geo">Le lieu, jamais la cachette elle-même.</span>
        <input type="text" name="photo_description" maxlength="300" placeholder="Décrivez la photo en une phrase (pour les personnes qui ne la voient pas)" value="${escapeAttr(b?.photo_description || '')}" ${b?.photo_url ? '' : 'hidden'}>
      </div>
      <label class="engagement-geo"><input type="checkbox" name="engagement">
        <span>La boîte est sur un lieu public ou j’ai l’accord du propriétaire. Je n’ai rien creusé ni abîmé, et elle ne contient rien de dangereux ni de périssable.</span></label>
      <button type="submit" class="btn-principal-explorer">${gestionnaire ? 'Publier la cachette' : `Envoyer à ${destinataire}`}</button>
      <button type="button" class="btn-secondaire-explorer btn-brouillon-geo">💾 Enregistrer le brouillon</button>
      <p class="aide-champ-geo centre">${gestionnaire ? 'Publiée tout de suite : imprimez ensuite son étiquette et collez-la dans la boîte.' : `${destinataire === 'la mairie' ? 'La mairie vérifie' : 'Plateforme-Agora vérifie'} la cachette avant de la publier. Vous serez prévenu, puis vous imprimerez l’étiquette à coller dans la boîte.`} Pas fini&nbsp;? Le brouillon se retrouve dans «&nbsp;Mes cachettes&nbsp;», vous seul le voyez.</p>
      ${b ? '<button type="button" class="lien-danger-explorer btn-supprimer-brouillon-geo">🗑️ Supprimer ce brouillon</button>' : ''}
    </form>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const form = corps.querySelector('form');
  const etatPos = corps.querySelector('.etat-position-geo');
  const zoneCarte = corps.querySelector('#carte-creation-geo');

  const dessinerThemes = () => {
    corps.querySelector('.themes-badge-geo').innerHTML = THEMES_BADGES_GEO.map(([nom], i) => `<button type="button" class="filtre-categorie-btn${i === theme ? ' active' : ''}" aria-pressed="${i === theme}" data-theme="${i}">${nom}</button>`).join('');
    corps.querySelector('.grille-emojis-geo').innerHTML = THEMES_BADGES_GEO[theme][1].split(' ').map((e) => `<button type="button" class="emoji-geo${e === emoji ? ' choisi' : ''}" aria-pressed="${e === emoji}" data-emoji="${e}">${e}</button>`).join('');
  };
  dessinerThemes();
  corps.querySelector('.themes-badge-geo').addEventListener('click', (e) => {
    const bt = e.target.closest('[data-theme]');
    if (bt) { theme = Number(bt.dataset.theme); dessinerThemes(); }
  });
  corps.querySelector('.grille-emojis-geo').addEventListener('click', (e) => {
    const bt = e.target.closest('[data-emoji]');
    if (!bt) return;
    emoji = bt.dataset.emoji;
    corps.querySelector('.emoji-apercu-geo').textContent = emoji;
    dessinerThemes();
  });
  const majDescriptionPhoto = () => {
    form.photo_description.hidden = !form.photo.files.length && !(b?.photo_url && !photoRetiree);
  };
  form.photo.addEventListener('change', majDescriptionPhoto);
  corps.querySelector('.btn-retirer-photo-geo')?.addEventListener('click', (e) => {
    photoRetiree = true;
    e.currentTarget.closest('.photo-brouillon-geo').remove();
    form.photo_description.value = '';
    majDescriptionPhoto();
  });

  const textePosition = () => {
    if (!position) return '';
    const prec = position.precision != null ? ` · précision <strong>${position.precision} m</strong>${position.precision > 25 ? ' : un peu large, attendez quelques secondes à découvert puis relevez de nouveau.' : ''}` : '';
    return `📍 Position relevée${prec}. Ajustez l’épingle si besoin (${AJUSTEMENT_EPINGLE_GEO} m au plus).`;
  };
  // Carte IGN : l'épingle se déplace dans le cercle de AJUSTEMENT_EPINGLE_GEO m autour du relevé.
  const afficherCarte = () => {
    zoneCarte.hidden = false;
    if (!carte) {
      carte = L.map(zoneCarte, { zoomControl: false, attributionControl: false, maxZoom: 19 });
      L.tileLayer(TUILES_IGN_GEO, { maxNativeZoom: 19, maxZoom: 19 }).addTo(carte);
      zone = L.circle([releve.lat, releve.lng], { radius: AJUSTEMENT_EPINGLE_GEO, weight: 1, color: '#2D5F3F', fillOpacity: 0.08, interactive: false }).addTo(carte);
      marqueur = L.marker([position.lat, position.lng], { draggable: true, title: 'Cachette', alt: 'Position de la cachette' }).addTo(carte);
      marqueur.on('dragend', () => {
        const ll = marqueur.getLatLng();
        if (releve && L.latLng(releve.lat, releve.lng).distanceTo(ll) > AJUSTEMENT_EPINGLE_GEO) {
          marqueur.setLatLng([position.lat, position.lng]);
          etatPos.textContent = `L’épingle s’ajuste de ${AJUSTEMENT_EPINGLE_GEO} m au plus autour de la position relevée. Pour aller plus loin, relevez de nouveau, sur place.`;
          return;
        }
        position = { ...position, lat: ll.lat, lng: ll.lng };
        etatPos.innerHTML = textePosition();
      });
    }
    zone.setLatLng([releve.lat, releve.lng]);
    marqueur.setLatLng([position.lat, position.lng]);
    setTimeout(() => { carte.invalidateSize(); carte.setView([position.lat, position.lng], 18); }, 80);
  };
  if (position) { etatPos.innerHTML = textePosition(); afficherCarte(); }

  corps.querySelector('.btn-position-geo').addEventListener('click', async (e) => {
    const bouton = e.currentTarget;
    bouton.disabled = true;
    etatPos.textContent = 'Localisation en cours…';
    try {
      const p = await obtenirPositionPrecise((prec) => { etatPos.textContent = `Précision : ±${Math.round(prec)} m…`; }, 15000, 8);
      position = { lat: p.coords.latitude, lng: p.coords.longitude, precision: Math.round(p.coords.accuracy) };
      releve = { lat: position.lat, lng: position.lng };
      etatPos.innerHTML = textePosition();
      afficherCarte();
      bouton.textContent = '📍 Relever de nouveau (sur place)';
    } catch {
      etatPos.textContent = 'Impossible de connaître votre position : autorisez la localisation, puis réessayez.';
    }
    bouton.disabled = false;
  });

  // Corps commun aux deux envois. photo_r2_key : absent = on garde, null = retirée, texte = nouvelle.
  const corpsFormulaire = (photo_r2_key) => {
    const avecPhoto = photo_r2_key || (photo_r2_key === undefined && b?.photo_url && !photoRetiree);
    return {
      nom: form.nom.value.trim(), histoire: form.histoire.value.trim() || undefined, indice: form.indice.value.trim() || undefined,
      taille: form.taille.value, difficulte: Number(form.difficulte.value),
      en_famille: form.en_famille.checked, accessible: form.accessible.checked, courte: form.courte.checked, badge_emoji: emoji,
      ...(position ? { lat: position.lat, lng: position.lng, ...(position.precision != null ? { precision_metres: position.precision } : {}) } : {}),
      ...(releve ? { releve_lat: releve.lat, releve_lng: releve.lng } : {}),
      ...(photo_r2_key !== undefined ? { photo_r2_key } : {}),
      photo_description: avecPhoto ? form.photo_description.value.trim() || undefined : undefined,
    };
  };
  const occuper = async (bouton, texte, travail) => {
    const avant = bouton.textContent;
    form.querySelectorAll('button').forEach((x) => { x.disabled = true; });
    bouton.textContent = texte;
    try { await travail(); } catch { afficherToastMessage('Envoi impossible, vérifiez votre réseau.', 'erreur'); } finally {
      form.querySelectorAll('button').forEach((x) => { x.disabled = false; });
      bouton.textContent = avant;
    }
  };
  // Photo : la nouvelle (envoyée d'abord), sinon null si retirée, sinon on garde l'actuelle.
  const clePhoto = async () => {
    const fichier = form.photo.files[0];
    if (fichier) return envoyerPhotoLieuGeo(fichier);
    return photoRetiree ? null : undefined;
  };
  const appel = (chemin, methode, corpsJson) => appelApi(urlGeoChezMoi(chemin), {
    method: methode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpsJson),
  });

  corps.querySelector('.btn-brouillon-geo').addEventListener('click', (e) => {
    if (form.nom.value.trim().length < 3) { signalerChampInvalide(form.nom, 'Donnez au moins un nom à la cachette (3 caractères).'); return; }
    occuper(e.currentTarget, 'Enregistrement…', async () => {
      const cle = await clePhoto();
      if (cle === null && form.photo.files[0]) return; // photo refusée : message déjà affiché
      const res = b ? await appel(`/${b.id}/brouillon`, 'PUT', corpsFormulaire(cle)) : await appel('', 'POST', { brouillon: true, ...corpsFormulaire(cle) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.champ === 'position') etatPos.textContent = data.erreur;
        afficherToastMessage(data.erreur || 'Enregistrement impossible.', 'erreur');
        return;
      }
      fermerModaleFormulaire(overlay);
      afficherToastMessage('Brouillon enregistré : retrouvez-le dans « Mes cachettes ».', 'succes');
      chargerGeocachettes();
    });
  });

  corps.querySelector('.btn-supprimer-brouillon-geo')?.addEventListener('click', (e) => {
    if (!confirm('Supprimer ce brouillon ? Il ne pourra pas être récupéré.')) return;
    occuper(e.currentTarget, 'Suppression…', async () => {
      const res = await appelApi(urlGeoChezMoi(`/${b.id}/brouillon`), { method: 'DELETE' });
      if (!res.ok) { afficherToastMessage('Suppression impossible.', 'erreur'); return; }
      fermerModaleFormulaire(overlay);
      afficherToastMessage('Brouillon supprimé.', 'succes');
      chargerGeocachettes();
    });
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!position) { etatPos.textContent = 'Relevez d’abord la position, sur place (étape 1). Pas sur place ? Enregistrez le brouillon.'; corps.querySelector('.btn-position-geo').focus(); return; }
    if (form.nom.value.trim().length < 3) { signalerChampInvalide(form.nom, 'Donnez un nom à la cachette (3 caractères au moins).'); return; }
    if (!form.engagement.checked) { signalerChampInvalide(form.engagement, 'Cochez l’engagement pour continuer.'); return; }
    const photoAvecTexte = form.photo.files[0] || (b?.photo_url && !photoRetiree);
    if (photoAvecTexte && !form.photo_description.value.trim()) { signalerChampInvalide(form.photo_description, 'Décrivez la photo en une phrase.'); return; }
    occuper(form.querySelector('button[type="submit"]'), 'Envoi…', async () => {
      const cle = await clePhoto();
      if (cle === null && form.photo.files[0]) return;
      const corpsEnvoi = { ...corpsFormulaire(cle), engagement: true };
      const res = b ? await appel(`/${b.id}/brouillon`, 'PUT', { envoyer: true, ...corpsEnvoi }) : await appel('', 'POST', corpsEnvoi);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.champ === 'position') etatPos.textContent = data.erreur;
        afficherToastMessage(data.erreur || 'Envoi impossible.', 'erreur');
        return;
      }
      fermerModaleFormulaire(overlay);
      if (data.statut === 'active') {
        traiterRecompense(data);
        afficherToastMessage('Cachette publiée ! Imprimez son étiquette et collez-la dans la boîte.', 'succes');
        imprimerEtiquetteGeocachette(data.id);
      } else {
        afficherToastMessage(`Envoyée à ${data.validation === 'plateforme' ? 'Plateforme-Agora' : 'la mairie'} : vous serez prévenu dès qu’elle est publiée.`, 'succes');
      }
      chargerGeocachettes();
    });
  });
}

// ── Étiquette à imprimer (format A6, maquette « Étiquette ») ──

// Volet replié « Pas d'imprimante ? » (cachettes et objets voyageurs) : le code à 6 caractères suffit
// (on le tape dans l'appli, le QR n'est pas indispensable). On le recopie à la main en attendant de
// pouvoir imprimer ; l'étiquette imprimée le remplacera, le code reste le même. Jamais imprimé
// (dans .actions-etiquette-geo, masqué à l'impression).
function htmlSansImprimanteGeo({ titre, nom, consigne, code, support }) {
  return `
      <details class="sans-imprimante-geo">
        <summary>Pas d’imprimante&nbsp;?</summary>
        <p>Recopiez ceci à la main, ${support}&nbsp;:</p>
        <div class="modele-manuscrit-geo">
          <small>${escapeAttr(titre)}</small>
          <strong>${escapeAttr(nom)}</strong>
          <span>${consigne}</span>
          <span>Code&nbsp;: <b>${escapeAttr(code)}</b></span>
          <span>plateforme-agora.fr</span>
        </div>
        <p>Le code suffit&nbsp;: les joueurs le tapent dans l’appli. Vous pourrez le remplacer plus tard par l’étiquette imprimée (le code ne change pas). «&nbsp;Imprimer&nbsp;» propose aussi «&nbsp;Enregistrer au format PDF&nbsp;», pour l’imprimer ailleurs.</p>
      </details>`;
}

async function imprimerEtiquetteGeocachette(id) {
  const res = await appelApi(urlGeoChezMoi(`/${id}/etiquette`)).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) { afficherToastMessage(data?.erreur || 'Étiquette indisponible.', 'erreur'); return; }
  const overlay = ouvrirModaleFormulaire('🖨️ Étiquette à imprimer', `
    <div class="feuille-etiquette-geo">
      <div class="entete-etiquette-geo">
        <span class="medaille-geo" aria-hidden="true">${escapeAttr(data.badge_emoji)}</span>
        <div><small>GÉOCACHETTE · ${escapeAttr(data.commune_nom.toUpperCase())}</small><strong>${escapeAttr(data.nom)}</strong></div>
      </div>
      <div class="corps-etiquette-geo">
        <p class="bravo-etiquette-geo">Bravo, vous l’avez trouvée&nbsp;!</p>
        <div class="qr-etiquette-geo" role="img" aria-label="QR code de la cachette">${data.qr_svg}</div>
        <p>Scannez ce code avec l’appareil photo de votre téléphone pour gagner le badge.</p>
        <p class="code-etiquette-geo">Le scan ne marche pas&nbsp;? Dans l’appli, tapez le code <strong>${escapeAttr(data.code)}</strong></p>
        <p class="hasard-etiquette-geo"><strong>Vous êtes tombé dessus par hasard&nbsp;?</strong> Ce n’est pas un déchet, c’est un jeu du village. Merci de la laisser à sa place.</p>
      </div>
      <div class="pied-etiquette-geo"><span><img src="/icons/agora-icone-1024-fond-transparent.png" alt="">plateforme-agora.fr</span><span>Posée le ${new Date().toLocaleDateString('fr-FR')}</span></div>
    </div>
    <div class="actions-etiquette-geo">
      <button type="button" class="btn-principal-explorer btn-imprimer-geo">🖨️ Imprimer</button>
      <p class="aide-champ-geo centre">Format carte postale (A6). Glissez l’étiquette dans une pochette plastique pour la protéger de l’humidité.</p>
      ${htmlSansImprimanteGeo({
        titre: `GÉOCACHETTE · ${data.commune_nom.toUpperCase()}`, nom: data.nom, code: data.code,
        consigne: 'Jeu du village : merci de la laisser à sa place.',
        support: 'sur un papier glissé dans un sachet plastique, ou au marqueur indélébile sur la boîte',
      })}
    </div>`);
  overlay.classList.add('overlay-etiquette-geo');
  overlay.querySelector('.btn-imprimer-geo').addEventListener('click', () => {
    document.documentElement.classList.add('impression-etiquette-geo');
    const fin = () => { document.documentElement.classList.remove('impression-etiquette-geo'); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    window.print();
    setTimeout(fin, 1500); // certains navigateurs mobiles n'envoient pas « afterprint »
  });
}

// ── Liens directs : notification (type=geocachette) et QR scanné hors de l'appli (?cachette=) ──

async function ouvrirGeocachetteParId(id) {
  await chargerGeocachettes();
  document.getElementById('section-geocachettes')?.scrollIntoView({ block: 'start' });
  ouvrirFicheGeocachette(id);
}

function traiterCachetteDemandee(code) {
  if (!/^[A-Za-z0-9]{6}$/.test(code || '')) return;
  document.getElementById('section-geocachettes')?.scrollIntoView({ block: 'start' });
  ouvrirTrouverGeocachette(null, code.toUpperCase());
}

// ── File de la mairie (onglet Modération) ──

// Les chiffres du village (lot 3) : replié, au-dessus de la file. Des totaux, jamais un nom de joueur.
async function chargerStatsGeocachettesMairie() {
  const zone = document.getElementById('stats-geocachettes-mairie');
  if (!zone) return;
  const res = await appelApi(urlGeoChezMoi('/stats')).catch(() => null);
  const s = res?.ok ? await res.json().catch(() => null) : null;
  if (!s) { zone.innerHTML = ''; return; }
  const enLigne = s.cachettes.active;
  if (!enLigne && !s.trouvailles.total) { zone.innerHTML = ''; return; }
  const ecart = s.trouvailles.trente_jours - s.trouvailles.trente_jours_avant;
  const tendance = !s.trouvailles.trente_jours_avant && !s.trouvailles.trente_jours ? ''
    : ecart > 0 ? `↑ ${ecart} de plus que les 30 jours d’avant` : ecart < 0 ? `↓ ${-ecart} de moins que les 30 jours d’avant` : 'autant que les 30 jours d’avant';
  const joueurs = s.joueurs.habitants + s.joueurs.visiteurs + s.joueurs.explorateurs;
  const autresEtats = [
    s.cachettes.en_attente && `${s.cachettes.en_attente} en attente`,
    s.cachettes.pause && `${s.cachettes.pause} en pause`,
    s.cachettes.masquee && `${plurielGeo(s.cachettes.masquee, 'signalée')}`,
    s.cachettes.archivee && `${plurielGeo(s.cachettes.archivee, 'archivée')}`,
  ].filter(Boolean).join(' · ');
  const ligneCachette = (x, droite) => `<li><button type="button" class="ligne-stats-mairie-geo" data-id="${escapeAttr(x.id)}"><span aria-hidden="true">${escapeAttr(x.badge_emoji)}</span><strong>${escapeAttr(x.nom)}</strong><small>${droite}</small></button></li>`;
  zone.innerHTML = `
    <details class="stats-geo stats-mairie-geo">
      <summary>📊 En chiffres<em>${plurielGeo(s.trouvailles.trente_jours, 'trouvaille')} en 30 jours</em></summary>
      ${chiffresGeo([
        [enLigne, enLigne > 1 ? 'cachettes en ligne' : 'cachette en ligne', autresEtats],
        [s.trouvailles.trente_jours, s.trouvailles.trente_jours > 1 ? 'trouvailles ces 30 jours' : 'trouvaille ces 30 jours', tendance],
        [joueurs, joueurs > 1 ? 'joueurs en 6 mois' : 'joueur en 6 mois', `${plurielGeo(s.trouvailles.total, 'trouvaille')} depuis le début`],
      ])}
      <h5 class="titre-stats-geo">Trouvailles par mois</h5>
      ${barresMoisGeo(s.par_mois)}
      ${joueurs ? `<h5 class="titre-stats-geo">Qui joue (6 derniers mois)</h5>${originesGeo(s.joueurs)}` : ''}
      ${s.plus_trouvees.length ? `<h5 class="titre-stats-geo">Les plus trouvées (6 derniers mois)</h5>
        <ol class="liste-stats-mairie-geo">${s.plus_trouvees.map((x) => ligneCachette(x, `${x.nb} fois`)).join('')}</ol>` : ''}
      ${s.a_verifier.length ? `<h5 class="titre-stats-geo">À vérifier sur place</h5>
        <p class="aide-repliee">En ligne, mais personne ne les a trouvées depuis plus de 60 jours : un petit passage pour voir si la boîte est toujours là&nbsp;?</p>
        <ul class="liste-stats-mairie-geo">${s.a_verifier.map((x) => ligneCachette(x, x.derniere ? `dernière le ${dateCourteGeo(x.derniere)}` : 'jamais trouvée')).join('')}</ul>` : ''}
      ${s.tronque ? '<p class="aide-repliee">Très nombreuses trouvailles : les chiffres par mois portent sur les 10 000 plus récentes.</p>' : ''}
      <p class="aide-repliee">Aucun nom de joueur ici : seulement des totaux.</p>
    </details>`;
  zone.querySelectorAll('.ligne-stats-mairie-geo').forEach((b) => b.addEventListener('click', () => ouvrirFicheGeocachette(b.dataset.id)));
}

async function chargerGeocachettesMairie() {
  const zone = document.getElementById('liste-geocachettes-mairie');
  if (!zone) return;
  chargerStatsGeocachettesMairie();
  const res = await appelApi(urlGeoChezMoi('/gestion')).catch(() => null);
  if (!res?.ok) { zone.innerHTML = ''; return; }
  const { cachettes, motifs, objets = [] } = await res.json();
  const compte = document.getElementById('compte-geocachettes-mairie');
  const total = cachettes.length + objets.length;
  if (compte) compte.textContent = total ? ` · ${total}` : '';
  if (!total) { zone.innerHTML = '<p class="dechets-vide">Aucune géocachette ni aucun objet voyageur à examiner.</p>'; return; }
  zone.innerHTML = '';
  cachettes.forEach((c) => {
    const carte = document.createElement('div');
    carte.className = `carte-mairie-geo statut-${c.statut}`;
    const nbSignal = c.signalements.inadaptee + c.signalements.disparue + c.signalements.abimee;
    const etiquette = { en_attente: c.validation === 'plateforme' ? 'À valider (ou Plateforme-Agora)' : 'À valider', masquee: 'Signalée', pause: 'En pause' }[c.statut];
    carte.innerHTML = `
      <div class="entete-mairie-geo">
        <div><strong>${escapeAttr(c.badge_emoji)} ${escapeAttr(c.nom)}</strong><small>Proposée par ${escapeAttr(c.cachee_par)} · ${dateCourteGeo(c.created_at)}</small></div>
        <span class="statut-geo statut-${c.statut === 'en_attente' ? 'attente' : 'refusee'}">${etiquette}</span>
      </div>
      <div class="carte-mini-mairie-geo" aria-label="Position de la cachette"></div>
      <p class="precision-mairie-geo">${c.precision_metres != null ? `Précision du relevé : ${Math.round(c.precision_metres)} m · ` : ''}<a href="${escapeAttr(lienItineraire(c.lat, c.lng, c.nom))}" target="_blank" rel="noopener">Y aller</a></p>
      ${c.photo_url ? `<img src="${escapeAttr(c.photo_url)}" alt="${escapeAttr(c.photo_description || 'Photo du lieu')}" class="photo-mairie-geo" loading="lazy">` : ''}
      <dl class="details-mairie-geo">
        ${c.indice ? `<dt>Indice</dt><dd>${escapeAttr(c.indice)}</dd>` : ''}
        ${c.histoire ? `<dt>Récit</dt><dd>${escapeAttr(c.histoire)}</dd>` : ''}
        <dt>Boîte</dt><dd>${TAILLES_GEO[c.taille][0]} · ${DIFFICULTES_GEO[c.difficulte].split(' ')[1].toLowerCase()}</dd>
        <dt>Engagement</dt><dd>✓ Lieu public ou accord, rien d’abîmé ni de dangereux</dd>
        ${nbSignal ? `<dt>Signalements</dt><dd>${[c.signalements.inadaptee && `${c.signalements.inadaptee} « inadaptée »`, c.signalements.disparue && `${c.signalements.disparue} « disparue »`, c.signalements.abimee && `${c.signalements.abimee} « abîmée »`].filter(Boolean).join(', ')}</dd>` : ''}
      </dl>
      ${c.statut === 'en_attente' ? `
        <div class="actions-mairie-geo">
          <button type="button" class="btn-principal-explorer" data-action="publier">✓ Publier</button>
          <button type="button" class="btn-secondaire-explorer" data-action="refuser">Refuser…</button>
        </div>
        <label class="motif-mairie-geo" hidden>Motif du refus (montré à l’habitant)
          <select><option value="">Choisir un motif…</option>${Object.entries(motifs).map(([k, v]) => `<option value="${k}">${escapeAttr(v)}</option>`).join('')}</select>
        </label>` : `
        <div class="actions-mairie-geo">
          <button type="button" class="btn-secondaire-explorer" data-action="remettre">Remettre en ligne</button>
          <button type="button" class="btn-secondaire-explorer" data-action="archiver">${c.statut === 'masquee' ? 'Archiver (signalement fondé)' : 'Archiver'}</button>
        </div>`}`;
    zone.appendChild(carte);
    const mini = carte.querySelector('.carte-mini-mairie-geo');
    setTimeout(() => {
      const m = L.map(mini, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false }).setView([c.lat, c.lng], 17);
      L.tileLayer(TUILES_IGN_GEO, { maxNativeZoom: 19, maxZoom: 19 }).addTo(m);
      L.marker([c.lat, c.lng], { icon: L.divIcon({ className: '', html: '<span class="epingle-geo etat-a-trouver"><span>📦</span></span>', iconSize: [32, 32], iconAnchor: [16, 32] }), keyboard: false }).addTo(m);
    }, 60);
    const decider = async (corps, chemin) => {
      const r = await appelApi(urlGeoChezMoi(`/${c.id}/${chemin}`), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { afficherToastMessage(d.erreur || 'Action impossible.', 'erreur'); return; }
      afficherToastMessage('C’est fait : la personne qui l’a cachée est prévenue.', 'succes');
      chargerGeocachettesMairie();
      if (dejaCharges.has('chasse-tresor')) chargerGeocachettes();
    };
    carte.querySelector('[data-action="publier"]')?.addEventListener('click', () => decider({ decision: 'publier' }, 'decision'));
    carte.querySelector('[data-action="refuser"]')?.addEventListener('click', () => {
      const label = carte.querySelector('.motif-mairie-geo');
      if (label.hidden) { label.hidden = false; label.querySelector('select').focus(); return; }
      const motif = label.querySelector('select').value;
      if (!motif) { signalerChampInvalide(label.querySelector('select'), 'Choisissez un motif.'); return; }
      decider({ decision: 'refuser', motif }, 'decision');
    });
    carte.querySelector('.motif-mairie-geo select')?.addEventListener('change', (e) => { if (e.target.value) decider({ decision: 'refuser', motif: e.target.value }, 'decision'); });
    carte.querySelector('[data-action="remettre"]')?.addEventListener('click', () => decider({ action: 'remettre' }, 'etat'));
    carte.querySelector('[data-action="archiver"]')?.addEventListener('click', () => {
      if (confirm(c.statut === 'masquee' ? 'Archiver cette cachette ? Les personnes qui l’ont signalée seront récompensées.' : 'Archiver cette cachette ?')) decider({ action: 'archiver' }, 'etat');
    });
  });
  // Objets voyageurs signalés (lot 4), à la suite des cachettes.
  if (objets.length) {
    const bloc = document.createElement('div');
    bloc.innerHTML = htmlObjetsMairieGeo(objets);
    zone.appendChild(bloc);
    brancherObjetsMairieGeo(bloc);
  }
}

function ouvrirGeocachettesMairie() {
  activerOnglet('moderation');
  const volet = document.getElementById('volet-geocachettes-mairie');
  const contenu = volet?.querySelector('.volet-contenu');
  if (contenu && !contenu.classList.contains('ouvert')) volet.querySelector('.volet-entete-generique')?.click();
  setTimeout(() => volet?.scrollIntoView({ block: 'start' }), 120);
}

// ── Branchements (une fois, au démarrage) ──

function initGeocachettes() {
  const section = document.getElementById('sous-contenu-geocachettes');
  if (!section) return;
  section.addEventListener('click', (e) => {
    const filtre = e.target.closest('[data-filtre]');
    if (filtre) {
      const cle = filtre.dataset.filtre;
      if (geoEtat.filtres.has(cle)) geoEtat.filtres.delete(cle); else geoEtat.filtres.add(cle);
      renderGeocachettes();
      return;
    }
    const souvenir = e.target.closest('[data-souvenir]');
    if (souvenir) {
      const b = geoEtat.collection.find((x) => x.id === souvenir.dataset.souvenir);
      if (b) ouvrirSouvenirGeo({ nom: b.nom, badge_emoji: b.badge_emoji, commune_nom: b.commune_nom, date: b.date });
      return;
    }
    const deposer = e.target.closest('[data-deposer]');
    if (deposer) { ouvrirDeposerObjetGeo(geoEtat.sac.find((o) => o.id === deposer.dataset.deposer)); return; }
    const objet = e.target.closest('.ouvrir-objet-geo');
    if (objet) { ouvrirFicheObjetGeo(objet.dataset.objet); return; }
    if (e.target.closest('.btn-creer-objet-geo')) { ouvrirCreationObjetGeo(); return; }
    const ligne = e.target.closest('.ligne-geocachette, .ligne-ma-geo');
    if (ligne) { if (ligne.dataset.brouillon) ouvrirCreationGeocachette(ligne.dataset.id); else ouvrirFicheGeocachette(ligne.dataset.id); return; }
    if (e.target.closest('.btn-plus-geocachettes')) { geoEtat.tout = true; renderGeocachettes(); return; }
    if (e.target.closest('.btn-geo-vers-moderation')) ouvrirGeocachettesMairie();
  });
  document.getElementById('btn-trouver-geocachette')?.addEventListener('click', () => ouvrirTrouverGeocachette());
  document.getElementById('btn-cacher-geocachette')?.addEventListener('click', () => ouvrirCreationGeocachette());
  document.getElementById('btn-recentrer-geo')?.addEventListener('click', () => recentrerCarteGeo());
  if (window.EST_EXPLORATEUR) {
    document.getElementById('aide-geocachettes').textContent = 'Des boîtes cachées par les habitants des villages. Trouvez-les, scannez leur étiquette : leur badge rejoint votre collection.';
  }
}
