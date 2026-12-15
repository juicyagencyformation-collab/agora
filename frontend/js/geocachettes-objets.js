// frontend/js/geocachettes-objets.js
// Objets voyageurs des géocachettes (lot 4, migration 139, validé par Léandre le 2026-12-15) : créer un
// objet et imprimer sa petite étiquette, le prendre dans une boîte (QR de l'objet + position), le
// déposer dans une autre (QR de la cachette + position), suivre son voyage (fiche, trajet sur la carte).
// S'appuie sur geocachettes.js (chargé avant : geoEtat, urlGeoChezMoi, urlGeoAilleurs, estChezMoiGeo,
// THEMES_BADGES_GEO, TUILES_IGN_GEO, dates, plurielGeo, arreterCameraGeo).
// Serveur : worker/src/routes/geocachettes.ts (chez soi), worker/src/routes/jeux_ailleurs.ts (ailleurs).
// Le code de l'étiquette d'un objet n'arrive ici que pour l'imprimer (son créateur).

const kmObjetGeo = (m) => {
  const v = Number(m) || 0;
  if (v < 1000) return `${Math.round(v)} m`;
  return `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: v >= 10_000 ? 0 : 1 })} km`;
};

function lieuObjetGeo(o) {
  const l = o.lieu || {};
  if (o.statut === 'masque') return '🚩 Signalé : en attente de la revue';
  if (o.statut === 'archive') return 'Archivé';
  if (l.type === 'cachette') return `📦 Dans « ${escapeAttr(l.nom)} » · ${escapeAttr(l.commune_nom)}`;
  if (l.type === 'cachette_hors_ligne') return '📦 Dans une cachette qui n’est plus sur la carte';
  if (l.type === 'sac') return l.moi ? `🎒 Dans votre sac${l.depuis ? ` depuis le ${dateCourteGeo(l.depuis)}` : ''}` : `🎒 Dans le sac d’un joueur${l.depuis ? ` depuis le ${dateCourteGeo(l.depuis)}` : ''}`;
  if (l.type === 'perdu' || o.statut === 'perdu') return '❔ Perdu : le premier qui le retrouve le reprend';
  return '';
}

// Le bloc replié de la section Explorer : mon sac, mes objets, créer.
function htmlObjetsVoyageursGeo() {
  const sac = geoEtat.sac || [];
  const miens = geoEtat.mesObjets || [];
  const peutCreer = estChezMoiGeo();
  if (!peutCreer && !sac.length) return '';
  const ligne = (o, enSac) => `
    <div class="ligne-objet-geo">
      <button type="button" class="ouvrir-objet-geo" data-objet="${escapeAttr(o.id)}">
        <span class="ic-ligne-geo etat-objet" aria-hidden="true">${escapeAttr(o.emoji)}</span>
        <span class="texte-ligne-geo"><strong>${escapeAttr(o.nom)}</strong>
          <small>${enSac ? (o.nb_depots ? `${kmObjetGeo(o.distance_metres)} parcourus · déposez-le dans une autre boîte` : 'Déposez-le dans une géocachette du village pour lancer son voyage') : `${lieuObjetGeo(o)}${o.nb_depots ? ` · ${kmObjetGeo(o.distance_metres)}` : ''}`}</small></span>
      </button>
      ${enSac ? `<button type="button" class="btn-secondaire-explorer btn-deposer-objet-geo" data-deposer="${escapeAttr(o.id)}">📥 Déposer</button>` : ''}
    </div>`;
  return `
    <details class="ligne-repliee">
      <summary><span>🧳 Objets voyageurs</span><em>${sac.length ? `${sac.length} dans votre sac` : miens.length || ''}</em></summary>
      <div class="contenu-replie objets-geo">
        <p class="aide-repliee">Un petit objet qui passe de boîte en boîte, d’un village à l’autre. Prenez-en un dans une géocachette, déposez-le dans une autre : +10 XP, et on suit son voyage.</p>
        <h5 class="titre-objets-geo">🎒 Mon sac <span>${sac.length} / 3</span></h5>
        ${sac.length ? sac.map((o) => ligne(o, true)).join('') : '<p class="aide-repliee">Votre sac est vide. Quand une géocachette contient un objet (🧳), prenez-le avec vous.</p>'}
        ${peutCreer ? `
          <h5 class="titre-objets-geo">✨ Mes objets <span>${miens.length}</span></h5>
          ${miens.filter((o) => !(o.lieu?.type === 'sac' && o.lieu.moi)).map((o) => ligne(o, false)).join('') || (miens.length ? '' : '<p class="aide-repliee">Créez votre objet, imprimez sa petite étiquette, attachez-la (porte-clés, figurine, galet peint…) et lancez-le dans une boîte du village.</p>')}
          <button type="button" class="btn-secondaire-explorer btn-creer-objet-geo">+ Créer un objet voyageur</button>` : ''}
      </div>
    </details>`;
}

// Dans la fiche d'une cachette : les objets qui attendent dedans.
function htmlObjetsDansCachetteGeo(c) {
  const objets = c.objets || [];
  const sac = geoEtat.sac || [];
  if (c.statut !== 'active' || (!objets.length && !sac.length)) return '';
  return `
    <div class="objets-cachette-geo">
      <h5>🧳 Objets voyageurs dans cette boîte <span>${objets.length}</span></h5>
      ${objets.map((o) => `<button type="button" class="ligne-objet-cachette-geo" data-objet="${escapeAttr(o.id)}"><span aria-hidden="true">${escapeAttr(o.emoji)}</span><span><strong>${escapeAttr(o.nom)}</strong>${o.mission ? `<small>« ${escapeAttr(o.mission)} »</small>` : ''}</span><span aria-hidden="true">›</span></button>`).join('')}
      <div class="actions-fiche-geo">
        ${objets.length ? '<button type="button" class="btn-secondaire-explorer btn-prendre-objet-geo">🧳 Prendre un objet</button>' : ''}
        ${sac.length ? '<button type="button" class="btn-secondaire-explorer btn-deposer-ici-geo">📥 Déposer un objet de mon sac</button>' : ''}
      </div>
    </div>`;
}

function brancherObjetsDansCachetteGeo(corps, c) {
  corps.querySelectorAll('.ligne-objet-cachette-geo').forEach((b) => b.addEventListener('click', () => ouvrirFicheObjetGeo(b.dataset.objet)));
  corps.querySelector('.btn-prendre-objet-geo')?.addEventListener('click', () => ouvrirPrendreObjetGeo());
  corps.querySelector('.btn-deposer-ici-geo')?.addEventListener('click', () => choisirObjetADeposerGeo());
}

// ── Scanner commun (prendre : QR de l'objet ; déposer : QR de la cachette) ──

function ouvrirScanObjetGeo({ titre, aide, libelle, parametre, codeInitial = '', valider }) {
  const overlay = ouvrirModaleFormulaire(titre, `
    <div class="trouver-geo">
      <p class="aide-trouver-geo">${aide}</p>
      <button type="button" class="btn-principal-explorer btn-scanner-objet-geo">📷 Scanner le QR code</button>
      <div id="zone-scanner-objet-geo" class="zone-scanner-geo" hidden></div>
      <form class="form-code-geo" novalidate>
        <label for="code-objet-geo">${libelle}</label>
        <div class="ligne-code-geo">
          <input id="code-objet-geo" type="text" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="8" placeholder="Ex. 7KQ2M9" value="${escapeAttr(codeInitial)}">
          <button type="submit" class="btn-secondaire-explorer">Valider</button>
        </div>
      </form>
      <p class="etat-trouver-geo" role="status" aria-live="polite"></p>
    </div>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const zone = corps.querySelector('#zone-scanner-objet-geo');
  const champ = corps.querySelector('#code-objet-geo');
  const etat = corps.querySelector('.etat-trouver-geo');
  let enCours = false;
  const veille = setInterval(() => { if (!document.body.contains(overlay)) { arreterCameraGeo(zone); clearInterval(veille); } }, 500);
  const tenter = async (brut) => {
    if (enCours) return;
    const texte = String(brut || '').trim();
    if (!texte) { signalerChampInvalide(champ, 'Tapez le code écrit sous le QR code.'); return; }
    enCours = true;
    arreterCameraGeo(zone);
    zone.hidden = true;
    let position;
    try {
      etat.textContent = 'Localisation en cours…';
      position = await obtenirPositionPrecise((p) => { etat.textContent = `Précision : ±${Math.round(p)} m…`; }, 10000, 15);
    } catch {
      etat.textContent = 'Impossible de connaître votre position : autorisez la localisation, puis réessayez.';
      enCours = false;
      return;
    }
    etat.textContent = 'Vérification…';
    const { res, data } = await valider(texte, { lat: position.coords.latitude, lng: position.coords.longitude });
    enCours = false;
    if (!res.ok) { etat.textContent = data.erreur || 'Vérification impossible, réessayez.'; return; }
    if (!data.reussi) {
      const temp = temperatureDistance(data.distance_metres, data.rayon_metres || geoEtat.rayon);
      etat.innerHTML = `<strong>${temp.texte}</strong> : vous êtes à environ ${formaterDistance(data.distance_metres)} de la cachette. Rapprochez-vous à moins de ${data.rayon_metres || geoEtat.rayon} m, puis validez de nouveau.`;
      return;
    }
    fermerModaleFormulaire(overlay);
    document.querySelectorAll('.overlay-fiche-geo, .overlay-objet-geo').forEach((o) => fermerModaleFormulaire(o));
    for (let i = 0; i < 20 && fermetureModaleProgrammatique > 0; i++) await new Promise((r) => setTimeout(r, 50));
    return data;
  };
  let suite = null;
  const lancer = async (texte) => { const data = await tenter(texte); if (data && suite) suite(data); };
  corps.querySelector('.btn-scanner-objet-geo').addEventListener('click', async () => {
    zone.hidden = false;
    etat.textContent = 'Visez le QR code.';
    try {
      await demarrerScannerQr('zone-scanner-objet-geo', (texte) => {
        const code = new RegExp(`[?&]${parametre}=([A-Za-z0-9]{6})`).exec(texte)?.[1] || texte;
        champ.value = code.toUpperCase().slice(0, 8);
        lancer(texte);
      });
    } catch {
      zone.hidden = true;
      etat.textContent = 'Caméra indisponible : tapez le code écrit sous le QR code.';
    }
  });
  corps.querySelector('.form-code-geo').addEventListener('submit', (e) => { e.preventDefault(); lancer(champ.value); });
  return { surSucces: (f) => { suite = f; if (codeInitial) lancer(codeInitial); } };
}

// Envoie chez soi, puis à la bonne porte si le serveur répond « autre village » (ou l'inverse).
async function envoyerObjetGeo(cheminChezMoi, cheminAilleurs, corps) {
  const envoyer = async (url) => {
    const res = await appelApi(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    return { res, data: await res.json().catch(() => ({})) };
  };
  const ailleursDAbord = window.EST_EXPLORATEUR;
  let r = await envoyer(ailleursDAbord ? urlGeoAilleurs(cheminAilleurs) : urlGeoChezMoi(cheminChezMoi));
  if (r.res.status === 409 && r.data.autre_commune) r = await envoyer(urlGeoAilleurs(cheminAilleurs));
  else if (r.res.status === 409 && r.data.chez_vous && !window.EST_EXPLORATEUR) r = await envoyer(urlGeoChezMoi(cheminChezMoi));
  return r;
}

// ── Prendre ──

function ouvrirPrendreObjetGeo(codeInitial = '') {
  const scan = ouvrirScanObjetGeo({
    titre: '🧳 Prendre un objet voyageur', parametre: 'objet', codeInitial,
    aide: 'Scannez le QR code de l’étiquette attachée à l’objet, ou tapez le code écrit dessous. Votre position est vérifiée, jamais enregistrée.',
    libelle: 'Code de l’objet',
    valider: (code, pos) => envoyerObjetGeo('/objets/prendre', '/objets/prendre', { code, ...pos }),
  });
  scan.surSucces((data) => {
    afficherToastMessage(data.retrouve
      ? `Bravo, vous avez retrouvé ${data.objet.nom} ! Il est dans votre sac : emmenez-le dans une géocachette.`
      : `${data.objet.nom} est dans votre sac. Emmenez-le dans une autre géocachette pour le faire voyager.`, 'succes');
    annoncer(`${data.objet.nom} est dans votre sac.`);
    chargerGeocachettes();
  });
}

// ── Déposer ──

function choisirObjetADeposerGeo() {
  const sac = geoEtat.sac || [];
  if (sac.length === 1) { ouvrirDeposerObjetGeo(sac[0]); return; }
  const overlay = ouvrirModaleFormulaire('📥 Quel objet déposer ?', `
    <div class="choix-signalement-geo">
      ${sac.map((o) => `<button type="button" data-objet="${escapeAttr(o.id)}"><strong>${escapeAttr(o.emoji)} ${escapeAttr(o.nom)}</strong><small>${o.nb_depots ? `${kmObjetGeo(o.distance_metres)} parcourus` : 'Son voyage n’a pas encore commencé'}</small></button>`).join('')}
    </div>`);
  overlay.querySelectorAll('[data-objet]').forEach((b) => b.addEventListener('click', async () => {
    fermerModaleFormulaire(overlay);
    for (let i = 0; i < 20 && fermetureModaleProgrammatique > 0; i++) await new Promise((r) => setTimeout(r, 50));
    ouvrirDeposerObjetGeo(sac.find((o) => o.id === b.dataset.objet));
  }));
}

function ouvrirDeposerObjetGeo(objet) {
  if (!objet) return;
  const scan = ouvrirScanObjetGeo({
    titre: `📥 Déposer ${escapeAttr(objet.nom)}`, parametre: 'cachette',
    aide: objet.nb_depots
      ? 'Dans la géocachette où vous le laissez, scannez le QR code de la boîte (ou tapez son code). Pas celle d’où il vient : il veut voyager !'
      : 'Son voyage part d’une géocachette de votre village : sur place, scannez le QR code de la boîte (ou tapez son code).',
    libelle: 'Code de la cachette',
    valider: (code, pos) => envoyerObjetGeo(`/objets/${objet.id}/deposer`, `/objets/${objet.id}/deposer`, { code, ...pos }),
  });
  scan.surSucces((data) => celebrerDepotObjetGeo(data));
}

function celebrerDepotObjetGeo(data) {
  const overlay = ouvrirModaleFormulaire('Objet déposé', `
    <div class="ecran-trouvee-geo ecran-depot-objet-geo">
      <p class="surtitre-trouvee-geo">${data.depart ? 'DÉPART' : 'NOUVELLE ÉTAPE'}</p>
      <p class="titre-trouvee-geo">${data.depart ? 'Son voyage commence&nbsp;!' : 'Bon voyage&nbsp;!'}</p>
      <div class="grand-badge-geo" aria-hidden="true"><div><span>${escapeAttr(data.objet.emoji)}</span><strong>${escapeAttr(data.objet.nom)}</strong><small>${escapeAttr((data.cachette.commune_nom || '').toUpperCase())}</small></div></div>
      ${data.xp_gagne ? `<div class="puces-trouvee-geo"><span class="xp">+${data.xp_gagne} XP</span></div>` : ''}
      <p class="rang-trouvee-geo">Il attend maintenant dans «&nbsp;${escapeAttr(data.cachette.nom)}&nbsp;» (${escapeAttr(data.cachette.commune_nom)}).<br>
        ${data.depart ? 'Le prochain joueur qui ouvre la boîte pourra l’emmener.' : `${data.distance_etape_metres >= 100 ? `${kmObjetGeo(data.distance_etape_metres)} de plus · ` : ''}${kmObjetGeo(data.distance_totale_metres)} parcourus en ${plurielGeo(data.nb_depots, 'étape')}.`}</p>
      ${!data.depart && !data.xp_gagne ? '<p class="conseil-trouvee-geo">Pas de points cette fois : vous l’aviez déjà déposé dans cette boîte.</p>' : ''}
      <button type="button" class="btn-souvenir-trouvee-geo btn-voir-voyage-geo">🗺️ Voir son voyage</button>
      <button type="button" class="btn-retour-trouvee-geo">Retour à la carte</button>
    </div>`);
  overlay.classList.add('overlay-trouvee-geo');
  annoncer(`${data.objet.nom} est déposé dans ${data.cachette.nom}. ${data.xp_gagne || 0} points gagnés.`);
  const fermer = () => { fermerModaleFormulaire(overlay); traiterRecompense({ ...data, xp_gagne: 0 }); };
  overlay.querySelector('.btn-retour-trouvee-geo').addEventListener('click', fermer);
  overlay.querySelector('.btn-voir-voyage-geo').addEventListener('click', async () => {
    fermer();
    for (let i = 0; i < 20 && fermetureModaleProgrammatique > 0; i++) await new Promise((r) => setTimeout(r, 50));
    ouvrirFicheObjetGeo(data.objet.id);
  });
  chargerGeocachettes();
}

// ── Fiche d'un objet et son voyage ──

async function lireFicheObjetGeo(id) {
  const lire = async (url) => {
    const res = await appelApi(url).catch(() => null);
    return { ok: !!res?.ok, data: await res?.json().catch(() => null) };
  };
  // Un Explorateur n'a que la porte « ailleurs » ; un habitant essaie chez lui d'abord (objet d'ici,
  // de son sac ou d'une boîte d'ici, y compris masqué s'il l'a créé), puis ailleurs.
  if (!window.EST_EXPLORATEUR) {
    const ici = await lire(urlGeoChezMoi(`/objets/${id}`));
    if (ici.ok) return ici.data;
  }
  const loin = await lire(urlGeoAilleurs(`/objets/${id}`));
  return loin.ok ? loin.data : null;
}

async function ouvrirFicheObjetGeo(id) {
  const o = await lireFicheObjetGeo(id);
  if (!o) { afficherToastMessage('Cet objet n’est plus disponible.', 'erreur'); return; }
  const villages = new Set(o.trajet.map((e) => e.commune)).size;
  const enJeu = ['dans_sac', 'dans_cachette', 'perdu'].includes(o.statut);
  const overlay = ouvrirModaleFormulaire('🧳 Objet voyageur', `
    <div class="fiche-geo fiche-objet-geo">
      <div class="entete-fiche-geo">
        <span class="medaille-geo" aria-hidden="true">${escapeAttr(o.emoji)}<small>VOYAGEUR</small></span>
        <div>
          <h4>${escapeAttr(o.nom)}</h4>
          <p>Lancé par ${escapeAttr(o.cree_par)} le ${dateLongueGeo(o.created_at)}</p>
          <p class="etat-fiche-geo">${lieuObjetGeo(o)}</p>
        </div>
      </div>
      ${o.mission ? `<p class="mission-objet-geo"><span>Sa mission</span>« ${escapeAttr(o.mission)} »</p>` : ''}
      <dl class="chiffres-geo">
        <div><dt>parcourus</dt><dd class="nombre-chiffre-geo">${kmObjetGeo(o.distance_metres)}</dd></div>
        <div><dt>${o.nb_depots > 1 ? 'étapes' : 'étape'}</dt><dd class="nombre-chiffre-geo">${o.nb_depots}</dd></div>
        <div><dt>${villages > 1 ? 'villages' : 'village'}</dt><dd class="nombre-chiffre-geo">${villages}</dd></div>
      </dl>
      ${o.trajet.length ? '<div class="carte-trajet-geo" role="img" aria-label="Carte du trajet de l’objet (la liste des étapes suit)"></div>' : ''}
      <div class="actions-fiche-geo">
        ${o.est_porteur ? '<button type="button" class="btn-principal-explorer btn-deposer-fiche-objet-geo">📥 Le déposer dans une géocachette</button>' : ''}
        ${o.peut_imprimer ? '<button type="button" class="btn-secondaire-explorer btn-etiquette-objet-geo">🖨️ Imprimer son étiquette</button>' : ''}
        ${o.peut_gerer && o.statut === 'masque' ? '<button type="button" class="btn-secondaire-explorer" data-etat-objet="remettre">✓ Remettre en jeu</button>' : ''}
      </div>
      <details class="registre-geo trajet-objet-geo" open>
        <summary class="titre-registre-geo"><h5>🗺️ Son voyage</h5><span>${plurielGeo(o.trajet.length, 'étape')}</span></summary>
        ${o.trajet.length ? `<ol>${[...o.trajet].reverse().map((e) => `
          <li><strong>${e.depart ? '🚩' : '📦'} ${escapeAttr(e.cachette)} · ${escapeAttr(e.commune)}</strong>
            <span>${e.depart ? 'Départ' : 'Déposé'} par ${escapeAttr(e.nom)}${e.moi ? ' (vous)' : ''} · ${dateCourteGeo(e.date)}${e.distance_metres >= 100 ? ` · +${kmObjetGeo(e.distance_metres)}` : ''}</span></li>`).join('')}</ol>`
          : `<p class="aide-repliee">${o.est_createur ? 'Déposez-le dans une géocachette du village pour lancer son voyage.' : 'Son voyage n’a pas encore commencé.'}</p>`}
      </details>
      <div class="actions-discretes-explorer">
        ${!o.est_createur && enJeu ? `<button type="button" class="lien-discret-explorer btn-signaler-objet-geo" ${o.deja_signale ? 'disabled' : ''}>${o.deja_signale ? 'Signalé' : '🚩 Signaler (nom ou mission inadaptés)'}</button>` : ''}
        ${o.peut_declarer_perdu ? '<button type="button" class="lien-discret-explorer" data-etat-objet="perdu">❔ Je pense qu’il est perdu</button>' : ''}
        ${o.peut_supprimer ? '<button type="button" class="lien-danger-explorer btn-supprimer-objet-geo">🗑️ Supprimer cet objet</button>'
          : (o.est_createur || o.peut_gerer) && o.statut !== 'archive' ? '<button type="button" class="lien-danger-explorer" data-etat-objet="archiver">Archiver</button>' : ''}
      </div>
    </div>`);
  overlay.classList.add('overlay-objet-geo');
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const zoneCarte = corps.querySelector('.carte-trajet-geo');
  if (zoneCarte && typeof L !== 'undefined') {
    setTimeout(() => {
      const points = o.trajet.map((e) => [e.lat, e.lng]);
      const carte = L.map(zoneCarte, { zoomControl: false, attributionControl: true, scrollWheelZoom: false, maxZoom: 17 });
      L.tileLayer(TUILES_IGN_GEO, { attribution: '© IGN', maxNativeZoom: 19, maxZoom: 17 }).addTo(carte);
      if (points.length > 1) L.polyline(points, { color: getComputedStyle(document.documentElement).getPropertyValue('--eau').trim() || '#2C5F6E', weight: 3, dashArray: '6 6' }).addTo(carte);
      o.trajet.forEach((e, i) => {
        const dernier = i === o.trajet.length - 1;
        L.marker([e.lat, e.lng], {
          icon: L.divIcon({ className: '', html: `<span class="epingle-geo ${dernier ? 'etat-a-trouver' : 'etat-trouvee'}"><span>${dernier ? escapeAttr(o.emoji) : i + 1}</span></span>`, iconSize: [32, 32], iconAnchor: [16, 32] }),
          title: `${e.cachette} (${e.commune})`, alt: `${e.cachette} (${e.commune})`, keyboard: false,
        }).addTo(carte);
      });
      if (points.length > 1) carte.fitBounds(points, { padding: [28, 28], maxZoom: 15 });
      else carte.setView(points[0], 14);
    }, 80);
  }
  corps.querySelector('.btn-deposer-fiche-objet-geo')?.addEventListener('click', async () => {
    fermerModaleFormulaire(overlay);
    for (let i = 0; i < 20 && fermetureModaleProgrammatique > 0; i++) await new Promise((r) => setTimeout(r, 50));
    ouvrirDeposerObjetGeo(o);
  });
  corps.querySelector('.btn-etiquette-objet-geo')?.addEventListener('click', () => imprimerEtiquetteObjetGeo(o.id));
  corps.querySelector('.btn-signaler-objet-geo')?.addEventListener('click', async () => {
    if (!confirm('Signaler cet objet ? Son nom ou sa mission est inadapté : il est retiré du jeu aussitôt, puis examiné.')) return;
    const r = await envoyerObjetGeo(`/objets/${o.id}/signaler`, `/objets/${o.id}/signaler`, {});
    if (r.res.status === 409 && r.data.ailleurs) {
      const res = await appelApi(urlGeoAilleurs(`/objets/${o.id}/signaler`), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (!res.ok) { afficherToastMessage((await res.json().catch(() => ({}))).erreur || 'Signalement impossible.', 'erreur'); return; }
    } else if (!r.res.ok) { afficherToastMessage(r.data.erreur || 'Signalement impossible.', 'erreur'); return; }
    afficherToastMessage('Merci : l’objet est retiré du jeu en attendant la revue.', 'succes');
    fermerModaleFormulaire(overlay);
    chargerGeocachettes();
  });
  corps.querySelector('.btn-supprimer-objet-geo')?.addEventListener('click', async () => {
    if (!confirm('Supprimer cet objet ? Il n’a pas encore voyagé : il est effacé pour de bon (jetez son étiquette si vous l’avez imprimée).')) return;
    const res = await appelApi(urlGeoChezMoi(`/objets/${o.id}`), { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { afficherToastMessage(data.erreur || 'Suppression impossible.', 'erreur'); return; }
    afficherToastMessage('Objet supprimé.', 'succes');
    fermerModaleFormulaire(overlay);
    chargerGeocachettes();
  });
  corps.querySelectorAll('[data-etat-objet]').forEach((b) => b.addEventListener('click', async () => {
    const action = b.dataset.etatObjet;
    const archiver = o.est_createur ? 'Archiver cet objet ? Il sort du jeu et disparaît de vos objets.' : 'Archiver cet objet ? Il sort du jeu.';
    const question = { perdu: 'Déclarer cet objet perdu ? Le prochain joueur qui le retrouve pourra le reprendre.', archiver, remettre: '' }[action];
    if (question && !confirm(question)) return;
    const res = await appelApi(urlGeoChezMoi(`/objets/${o.id}/etat`), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { afficherToastMessage(data.erreur || 'Action impossible.', 'erreur'); return; }
    afficherToastMessage({ perdu: 'Objet déclaré perdu.', archiver: 'Objet archivé.', remettre: 'L’objet est de nouveau en jeu.' }[action], 'succes');
    fermerModaleFormulaire(overlay);
    chargerGeocachettes();
    if (document.getElementById('liste-geocachettes-mairie')) chargerGeocachettesMairie();
  }));
}

// ── Créer un objet ──

function ouvrirCreationObjetGeo() {
  let theme = 3;
  let emoji = '🦊';
  const overlay = ouvrirModaleFormulaire('+ Créer un objet voyageur', `
    <form class="form-creation-geo" novalidate>
      <p class="aide-champ-geo">Un porte-clés, une petite figurine, un galet peint… Il passera de boîte en boîte : choisissez quelque chose de solide, qui tient dans une petite boîte.</p>
      <label class="etape-geo">1. Son nom
        <input type="text" name="nom" maxlength="40" required placeholder="Ex. Le petit renard">
      </label>
      <label class="etape-geo">2. Sa mission <span class="facultatif-geo">(facultatif)</span>
        <input type="text" name="mission" maxlength="200" placeholder="Ex. Je veux voir la mer">
      </label>
      <fieldset class="etape-geo"><legend>3. Son dessin</legend>
        <div class="apercu-badge-geo"><span class="medaille-geo" aria-hidden="true"><span class="emoji-apercu-geo">${emoji}</span><small>VOYAGEUR</small></span><span>Touchez un thème, puis un dessin.</span></div>
        <div class="themes-badge-geo" role="group" aria-label="Thèmes"></div>
        <div class="grille-emojis-geo" role="group" aria-label="Dessins"></div>
      </fieldset>
      <button type="submit" class="btn-principal-explorer">Créer et imprimer son étiquette</button>
      <p class="aide-champ-geo centre">Il arrive dans votre sac. Attachez son étiquette, puis déposez-le dans une géocachette du village : son voyage commence.</p>
    </form>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const form = corps.querySelector('form');
  const dessiner = () => {
    corps.querySelector('.themes-badge-geo').innerHTML = THEMES_BADGES_GEO.map(([nom], i) => `<button type="button" class="filtre-categorie-btn${i === theme ? ' active' : ''}" aria-pressed="${i === theme}" data-theme="${i}">${nom}</button>`).join('');
    corps.querySelector('.grille-emojis-geo').innerHTML = THEMES_BADGES_GEO[theme][1].split(' ').map((e) => `<button type="button" class="emoji-geo${e === emoji ? ' choisi' : ''}" aria-pressed="${e === emoji}" data-emoji="${e}">${e}</button>`).join('');
  };
  dessiner();
  corps.querySelector('.themes-badge-geo').addEventListener('click', (e) => { const b = e.target.closest('[data-theme]'); if (b) { theme = Number(b.dataset.theme); dessiner(); } });
  corps.querySelector('.grille-emojis-geo').addEventListener('click', (e) => {
    const b = e.target.closest('[data-emoji]');
    if (!b) return;
    emoji = b.dataset.emoji;
    corps.querySelector('.emoji-apercu-geo').textContent = emoji;
    dessiner();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.nom.value.trim().length < 3) { signalerChampInvalide(form.nom, 'Donnez-lui un nom (3 caractères au moins).'); return; }
    const bouton = form.querySelector('button[type="submit"]');
    bouton.disabled = true;
    try {
      const res = await appelApi(urlGeoChezMoi('/objets'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nom: form.nom.value.trim(), mission: form.mission.value.trim() || undefined, emoji }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { afficherToastMessage(data.erreur || 'Création impossible.', 'erreur'); return; }
      fermerModaleFormulaire(overlay);
      for (let i = 0; i < 20 && fermetureModaleProgrammatique > 0; i++) await new Promise((r) => setTimeout(r, 50));
      afficherToastMessage(`${data.objet.nom} est dans votre sac : imprimez son étiquette, puis déposez-le dans une géocachette du village.`, 'succes');
      imprimerEtiquetteObjetGeo(data.objet.id);
      chargerGeocachettes();
    } catch {
      afficherToastMessage('Création impossible, vérifiez votre réseau.', 'erreur');
    } finally {
      bouton.disabled = false;
    }
  });
}

// ── Étiquette de l'objet (format carte de visite, 85 × 55 mm, à glisser dans un porte-étiquette) ──

async function imprimerEtiquetteObjetGeo(id) {
  const res = await appelApi(urlGeoChezMoi(`/objets/${id}/etiquette`)).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok || !data) { afficherToastMessage(data?.erreur || 'Étiquette indisponible.', 'erreur'); return; }
  const overlay = ouvrirModaleFormulaire('🖨️ Étiquette de l’objet', `
    <div class="feuille-etiquette-geo feuille-objet-geo">
      <div class="qr-etiquette-geo" role="img" aria-label="QR code de l’objet">${data.qr_svg}</div>
      <div class="texte-objet-geo">
        <small>OBJET VOYAGEUR · ${escapeAttr(data.commune_nom.toUpperCase())}</small>
        <strong>${escapeAttr(data.emoji)} ${escapeAttr(data.nom)}</strong>
        ${data.mission ? `<em>« ${escapeAttr(data.mission)} »</em>` : ''}
        <p>Emmenez-moi dans une autre géocachette ! Scannez-moi pour me prendre et suivre mon voyage.</p>
        <p class="code-etiquette-geo">Code&nbsp;: <strong>${escapeAttr(data.code)}</strong> <span class="nowrap-geo">· plateforme-agora.fr</span></p>
      </div>
    </div>
    <div class="actions-etiquette-geo">
      <button type="button" class="btn-principal-explorer btn-imprimer-geo">🖨️ Imprimer</button>
      <p class="aide-champ-geo centre">Format carte de visite. Plastifiez-la ou glissez-la dans un porte-étiquette, puis attachez-la à l’objet.</p>
      ${htmlSansImprimanteGeo({
        titre: `OBJET VOYAGEUR · ${data.commune_nom.toUpperCase()}`, nom: data.nom, code: data.code,
        consigne: 'Emmenez-moi dans une autre géocachette !',
        support: 'sur un carton attaché à l’objet, ou au marqueur indélébile sur l’objet',
      })}
    </div>`);
  overlay.classList.add('overlay-etiquette-geo');
  overlay.querySelector('.btn-imprimer-geo').addEventListener('click', () => {
    document.documentElement.classList.add('impression-etiquette-geo');
    const fin = () => { document.documentElement.classList.remove('impression-etiquette-geo'); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    window.print();
    setTimeout(fin, 1500);
  });
}

// ── Mairie (Modération) : objets signalés ──

function htmlObjetsMairieGeo(objets) {
  if (!objets?.length) return '';
  return objets.map((o) => `
    <div class="carte-mairie-geo statut-masquee" data-objet-mairie="${escapeAttr(o.id)}">
      <div class="entete-mairie-geo">
        <div><strong>${escapeAttr(o.emoji)} ${escapeAttr(o.nom)}</strong><small>Objet voyageur de ${escapeAttr(o.cree_par)} · ${dateCourteGeo(o.created_at)}</small></div>
        <span class="statut-geo statut-refusee">Signalé</span>
      </div>
      <dl class="details-mairie-geo">
        ${o.mission ? `<dt>Mission</dt><dd>${escapeAttr(o.mission)}</dd>` : ''}
        <dt>Voyage</dt><dd>${plurielGeo(o.nb_depots || 0, 'étape')}</dd>
        <dt>Signalements</dt><dd>${o.signalements}</dd>
      </dl>
      <div class="actions-mairie-geo">
        <button type="button" class="btn-secondaire-explorer" data-action-objet="remettre">Remettre en jeu</button>
        <button type="button" class="btn-secondaire-explorer" data-action-objet="archiver" title="Le signalement était fondé : l’objet sort du jeu">Archiver</button>
      </div>
    </div>`).join('');
}

function brancherObjetsMairieGeo(zone) {
  zone.querySelectorAll('[data-objet-mairie]').forEach((carte) => carte.querySelectorAll('[data-action-objet]').forEach((b) => b.addEventListener('click', async () => {
    const action = b.dataset.actionObjet;
    if (action === 'archiver' && !confirm('Archiver cet objet ? Les personnes qui l’ont signalé seront récompensées.')) return;
    const res = await appelApi(urlGeoChezMoi(`/objets/${carte.dataset.objetMairie}/etat`), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { afficherToastMessage(data.erreur || 'Action impossible.', 'erreur'); return; }
    afficherToastMessage(action === 'remettre' ? 'L’objet est de nouveau en jeu.' : 'Objet archivé.', 'succes');
    chargerGeocachettesMairie();
  })));
}

// ── Liens directs : notification (type=objet) et QR de l'objet scanné hors de l'appli (?objet=) ──

async function ouvrirObjetParId(id) {
  await chargerGeocachettes();
  document.getElementById('section-geocachettes')?.scrollIntoView({ block: 'start' });
  ouvrirFicheObjetGeo(id);
}

function traiterObjetDemande(code) {
  if (!/^[A-Za-z0-9]{6}$/.test(code || '')) return;
  document.getElementById('section-geocachettes')?.scrollIntoView({ block: 'start' });
  ouvrirPrendreObjetGeo(code.toUpperCase());
}
