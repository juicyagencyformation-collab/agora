// frontend/js/agenda.js
let modeHistoriqueAgenda = false;

// Construit un lien "Ajouter à Google Agenda" — plus fiable que le .ics sur Android,
// où le comportement d'ouverture des fichiers .ics par le navigateur est très inégal.
function urlGoogleCalendar(event) {
  const versGoogleDate = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.titre,
    dates: `${versGoogleDate(event.date_debut)}/${versGoogleDate(event.date_fin)}`,
    details: event.description || '',
    location: event.lieu || '',
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function formatDateAffichageEvent(event) {
  const debut = new Date(event.date_debut);
  const fin = new Date(event.date_fin);
  const estJourneeEntiere = debut.getHours() === 0 && debut.getMinutes() === 0 && fin.getHours() === 23 && fin.getMinutes() === 59;
  const jour = debut.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  if (estJourneeEntiere) {
    const jourFin = fin.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    return jour === jourFin ? jour : `${jour} → ${jourFin}`;
  }
  return debut.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function badgeQuandEvenement(dateDebutIso) {
  const dateEvent = new Date(dateDebutIso);
  const aujourdhui = new Date();
  const memeJour = (a, b) => a.toDateString() === b.toDateString();
  if (memeJour(dateEvent, aujourdhui)) return { texte: 'Aujourd\'hui', classe: 'badge-aujourdhui' };
  const demain = new Date(aujourdhui);
  demain.setDate(demain.getDate() + 1);
  if (memeJour(dateEvent, demain)) return { texte: 'Demain', classe: 'badge-demain' };
  return null;
}

// Un seul bouton : détecte iOS (Calendrier natif via .ics) vs le reste (Google Agenda,
// plus fiable qu'un .ics sur Android où le comportement du navigateur est très inégal).
// Le .ics est une route protégée (jeton de 15 min) : un lien direct répondait « Non
// authentifié » si l'appli était restée inactive. On renouvelle d'abord la session via
// appelApi, puis on navigue vers le fichier (seule façon fiable d'ouvrir Calendrier sur iOS).
document.addEventListener('click', async (e) => {
  const lien = e.target.closest('a[data-ics-protege]');
  if (!lien) return;
  e.preventDefault();
  const res = await appelApi(lien.getAttribute('href').replace(window.API_BASE, '')).catch(() => null);
  if (res?.ok) window.location.href = lien.href;
  else afficherToastMessage('Impossible d’ajouter l’événement au calendrier.', 'erreur');
});

function lienCalendrierAuto(event) {
  const estIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  if (estIOS) {
    return `<a href="${window.API_BASE}/${window.COMMUNE_SLUG}/agenda/${event.id}/ics" class="lien-calendrier" data-ics-protege>📅 Ajouter à mon calendrier</a>`;
  }
  return `<a href="${urlGoogleCalendar(event)}" target="_blank" rel="noopener" class="lien-calendrier">📅 Ajouter à mon calendrier</a>`;
}

// Ouvre un événement précis (venant d'un lien de notification) : le déplie et y fait défiler.
function ouvrirEventParId(id) {
  const carte = document.querySelector(`[data-event-id="${id}"]`);
  if (!carte) return;
  carte.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const zoneDepliee = carte.querySelector('.contenu-article-deplie');
  if (zoneDepliee?.hidden) carte.querySelector('.entete-event-compact').click();
}

let rayonAutourDeMoi = 20;
let vueAgenda = 'local';
let evenementsAgenda = [];

function afficherListeAgenda() {
  const conteneur = document.getElementById('liste-events');
  if (!conteneur) return;
  const mes = vueAgenda === 'mes';
  document.getElementById('outils-agenda').hidden = mes;
  const liste = mes ? evenementsAgenda.filter((e) => e.je_participe || e.est_moi) : evenementsAgenda;
  conteneur.innerHTML = '';
  if (!liste.length) {
    conteneur.innerHTML = `<p class="dechets-vide">${mes ? 'Vous n\'êtes inscrit à aucun événement à venir. Touchez « Je viens » sur un événement !'
      : modeHistoriqueAgenda ? 'Aucun événement passé.' : 'Aucun événement à venir — proposez le premier !'}</p>`;
  }
  liste.forEach((e) => conteneur.appendChild(renderEvent(e)));
}

function initSousOngletsAgenda() {
  document.querySelectorAll('.sous-onglet-agenda-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sous-onglet-agenda-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const estAutour = btn.dataset.sousonglet === 'autour';
      document.getElementById('sous-contenu-agenda-local').hidden = estAutour;
      document.getElementById('sous-contenu-agenda-autour').hidden = !estAutour;
      if (estAutour) { chargerAutourDeMoi(); return; }
      // « Mes inscriptions » : la même liste, filtrée sur les événements où l'on est inscrit.
      vueAgenda = btn.dataset.sousonglet;
      if (vueAgenda === 'mes' && modeHistoriqueAgenda) document.getElementById('btn-toggle-historique-agenda')?.click();
      else afficherListeAgenda();
    });
  });

  document.querySelectorAll('#lignes-rayon-autour button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#lignes-rayon-autour button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      rayonAutourDeMoi = parseInt(btn.dataset.rayon, 10);
      chargerAutourDeMoi();
    });
  });
}

async function chargerAutourDeMoi() {
  const zoneMessage = document.getElementById('message-autour-de-moi');
  const zoneListe = document.getElementById('liste-autour-de-moi');

  if (window.COMMUNE_COORDS_MANQUANTES || !window.COMMUNE_LAT) {
    zoneMessage.textContent = 'La position de votre commune n\'est pas encore renseignée (Modération) — impossible de chercher autour.';
    zoneListe.innerHTML = '';
    afficherEvenementsAutourSurCarte([]);
    return;
  }

  zoneMessage.textContent = 'Recherche en cours…';
  try {
    const url = `${window.API_BASE}/decouverte/evenements?lat=${window.COMMUNE_LAT}&lng=${window.COMMUNE_LNG}&rayon=${rayonAutourDeMoi}&exclure=${window.COMMUNE_SLUG}`;
    const res = await fetch(url);
    const data = await res.json();

    if (!res.ok) {
      zoneMessage.textContent = texteErreur(data, 'Erreur lors de la recherche.');
      zoneListe.innerHTML = '';
      afficherEvenementsAutourSurCarte([]);
      return;
    }

    zoneListe.innerHTML = '';
    // Fêtes et manifestations des offices de tourisme (DATAtourisme, migration 133), mêlées par date.
    const tourisme = data.evenements_tourisme || [];
    const tous = [...data.evenements, ...tourisme].sort((a, b) => String(a.date_debut).localeCompare(String(b.date_debut)));
    if (!tous.length) {
      zoneMessage.textContent = data.communes_participantes
        ? `${data.communes_participantes} commune(s) partenaire(s) à moins de ${rayonAutourDeMoi} km, mais rien de prévu pour l'instant.`
        : `Aucun événement dans un rayon de ${rayonAutourDeMoi} km pour l'instant.`;
      afficherEvenementsAutourSurCarte([]);
      return;
    }

    zoneMessage.textContent = [
      data.evenements.length ? `${data.evenements.length} événement${data.evenements.length > 1 ? 's' : ''} des communes voisines` : '',
      tourisme.length ? `${tourisme.length} des offices de tourisme` : '',
    ].filter(Boolean).join(' · ');
    tous.forEach((e) => zoneListe.appendChild(renderCarteEvenementAutour(e)));
    if (tourisme.length) {
      zoneListe.insertAdjacentHTML('beforeend', '<p class="source-tourisme">Événements des offices de tourisme : <a href="https://www.datatourisme.fr" target="_blank" rel="noopener">DATAtourisme</a> (Licence Ouverte). Horaires et tarifs à confirmer auprès de l\'organisateur.</p>');
    }
    afficherEvenementsAutourSurCarte(tous);
  } catch {
    zoneMessage.textContent = 'Erreur lors de la recherche.';
  }
}

function renderCarteEvenementAutour(e) {
  const el = document.createElement('article');
  el.className = 'carte-article-compacte';
  const tourisme = e.source === 'datatourisme';
  const jourCourt = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const dateAffichee = e.en_cours ? `En cours · jusqu'au ${jourCourt(e.date_fin)}`
    : e.toute_la_journee ? jourCourt(e.date_debut)
      : new Date(e.date_debut).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const badgeOrigine = tourisme
    ? `🧭 Office de tourisme · ${escapeAttr(e.commune_nom)}${e.commune_distance_km !== null && e.commune_distance_km !== undefined ? ` · ${String(e.commune_distance_km).replace('.', ',')} km` : ''}`
    : (e.association_nom ? `${iconeFiche(e.association_categorie)} ${escapeAttr(e.association_nom)} · ` : '') + (e.commune_nationale
    ? `🇫🇷 ${escapeAttr(e.commune_nom)} · National`
    : `📍 ${escapeAttr(e.commune_nom)} · ${e.commune_distance_km} km`);
  // Vignette : la photo si elle existe, sinon le jour et le mois (les offices de tourisme du secteur
  // ne publient pas d'image avec leurs événements, constaté le 2026-12-01).
  const debut = new Date(e.date_debut);
  const vignette = e.photo_url
    ? `<img src="${escapeAttr(e.photo_url)}" class="vignette-autour" alt="${escapeAttr(e.photo_texte_alternatif || '')}" loading="lazy">`
    : e.en_cours
      ? '<div class="vignette-autour vignette-date-autour en-cours"><b>⏳</b><span>en cours</span></div>'
      : `<div class="vignette-autour vignette-date-autour ${tourisme ? 'tourisme' : ''}"><b>${debut.getDate()}</b><span>${debut.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}</span></div>`;
  el.innerHTML = `
    <div class="ligne-evenement-autour">
      ${vignette}
      <div class="texte-evenement-autour">
        <span class="badge-categorie-article ${tourisme ? 'badge-tourisme' : ''}">${badgeOrigine}</span>
        <h3 class="titre-article-compact">${escapeAttr(e.titre)}</h3>
        <p class="extrait-article-compact">${dateAffichee}${e.lieu ? ' · ' + escapeAttr(e.lieu) : ''}</p>
        ${e.description ? `<p class="description-evenement-autour">${texteAvecLiensCliquables(e.description)}</p>` : ''}
        <div class="actions-moderation"></div>
      </div>
    </div>
  `;
  // Description longue repliée sur 3 lignes ; un toucher la déplie.
  el.querySelector('.description-evenement-autour')?.addEventListener('click', (ev) => ev.currentTarget.classList.toggle('depliee'));
  // La mairie peut masquer chez elle un événement partagé par une autre commune (migration 122).
  if (!tourisme && estGestionnaireModeration()) {
    el.querySelector('.actions-moderation').appendChild(boutonMasquerChezNous({ event_id: e.id }, chargerAutourDeMoi));
  }
  return el;
}

let carteAgenda;

async function chargerAgenda() {
  const url = new URL(`${window.API_BASE}/${window.COMMUNE_SLUG}/agenda`, window.location.origin);
  if (modeHistoriqueAgenda) url.searchParams.set('historique', 'true');
  const res = await appelApi(url);
  if (!res.ok) return;
  const { events } = await res.json();
  evenementsAgenda = events;
  afficherListeAgenda();
  afficherEvenementsSurCarte(events);
}

function initToggleCarteAgenda() {
  const btn = document.getElementById('btn-toggle-carte-agenda');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const zone = document.getElementById('carte-agenda');
    const ouverte = zone.hidden;
    zone.hidden = !ouverte;
    // La liste reste affichée sous la carte ; état ouvert/fermé lu par le lecteur d'écran (RGAA lot 6).
    btn.setAttribute('aria-expanded', String(ouverte));
    btn.textContent = ouverte ? '🗺️ Masquer la carte' : '🗺️ Voir sur la carte';
    if (ouverte) {
      setTimeout(() => {
        if (!carteAgenda) {
          carteAgenda = L.map('carte-agenda', { maxZoom: 20 }).setView(
            [window.COMMUNE_LAT ?? 43.6047, window.COMMUNE_LNG ?? 1.4442],
            window.COMMUNE_COORDS_MANQUANTES ? 6 : 14,
          );
          L.tileLayer(
            'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
            { attribution: '© IGN-F/Geoportail', maxNativeZoom: 19, maxZoom: 20 },
          ).addTo(carteAgenda);
        }
        carteAgenda.invalidateSize();
      }, 50);
    }
  });
}

function afficherEvenementsSurCarte(events) {
  if (!carteAgenda) return;
  carteAgenda.eachLayer((couche) => {
    if (couche instanceof L.Marker) carteAgenda.removeLayer(couche);
  });
  events.filter((e) => e.lat && e.lng).forEach((e) => {
    L.marker([e.lat, e.lng]).addTo(carteAgenda).bindPopup(`<strong>${escapeAttr(e.titre)}</strong><br>${formatDateAffichageEvent(e)}`);
  });
}

let carteAutourDeMoi;

function initToggleCarteAutourDeMoi() {
  const btn = document.getElementById('btn-toggle-carte-autour');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const zone = document.getElementById('carte-autour-de-moi');
    const ouverte = zone.hidden;
    zone.hidden = !ouverte;
    btn.setAttribute('aria-expanded', String(ouverte));
    btn.textContent = ouverte ? '🗺️ Masquer la carte' : '🗺️ Voir sur la carte';
    if (ouverte) {
      setTimeout(() => {
        if (!carteAutourDeMoi) {
          carteAutourDeMoi = L.map('carte-autour-de-moi', { maxZoom: 20 }).setView(
            [window.COMMUNE_LAT ?? 43.6047, window.COMMUNE_LNG ?? 1.4442],
            window.COMMUNE_COORDS_MANQUANTES ? 6 : 10,
          );
          L.tileLayer(
            'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
            { attribution: '© IGN-F/Geoportail', maxNativeZoom: 19, maxZoom: 20 },
          ).addTo(carteAutourDeMoi);
        }
        carteAutourDeMoi.invalidateSize();
      }, 50);
    }
  });
}

// Marqueurs colorés par origine — distingue en un coup d'œil une commune partenaire locale
// d'un événement national, comme les badges déjà utilisés dans la liste (🇫🇷 vs 📍).
function afficherEvenementsAutourSurCarte(events) {
  if (!carteAutourDeMoi) return;
  carteAutourDeMoi.eachLayer((couche) => {
    if (couche instanceof L.Marker) carteAutourDeMoi.removeLayer(couche);
  });
  events.filter((e) => e.lat && e.lng).forEach((e) => {
    const icone = L.divIcon({
      className: 'marqueur-autour-de-moi',
      html: e.commune_nationale ? '🇫🇷' : '📍',
      iconSize: [26, 26],
    });
    const dateAffichee = e.en_cours ? `jusqu'au ${new Date(e.date_fin).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`
      : new Date(e.date_debut).toLocaleString('fr-FR', e.toute_la_journee ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    L.marker([e.lat, e.lng], { icon: icone }).addTo(carteAutourDeMoi).bindPopup(
      `<strong>${escapeAttr(e.titre)}</strong><br>${escapeAttr(e.commune_nom)}${e.commune_distance_km != null ? ` · ${e.commune_distance_km} km` : ''}<br>${dateAffichee}`,
    );
  });
}

function initToggleHistoriqueAgenda() {
  const btn = document.getElementById('btn-toggle-historique-agenda');
  if (!btn) return;
  btn.addEventListener('click', () => {
    modeHistoriqueAgenda = !modeHistoriqueAgenda;
    btn.textContent = modeHistoriqueAgenda ? '📅 Voir les événements à venir' : '🕰️ Voir les événements passés';
    chargerAgenda();
  });
}

function renderEvent(event) {
  const el = document.createElement('article');
  el.className = 'carte-event-compact';
  el.dataset.eventId = event.id;
  const estGestionnaireEvent = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  // peut_gerer (serveur) inclut les responsables de l'association organisatrice (migration 102).
  const peutModifier = event.peut_gerer ?? (event.est_moi || estGestionnaireEvent);
  const badgeOrigine = event.association
    ? `<span class="badge-categorie-article badge-association">${iconeFiche(event.association.categorie)} ${escapeAttr(event.association.nom)}</span>`
    : `<span class="badge-categorie-article ${event.officiel ? 'badge-officiel-event' : ''}">${event.officiel ? '🏛️ Officiel' : '👤 Citoyen'}</span>`;
  const dateAffichee = formatDateAffichageEvent(event);
  const badgeQuand = !modeHistoriqueAgenda ? badgeQuandEvenement(event.date_debut) : null;

  const debutEvent = new Date(event.date_debut);
  const moisAbrege = debutEvent.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '').toUpperCase();
  const vignetteSansPhoto = `
    <div class="miniature-liste-article miniature-vide vignette-date-event">
      <span class="jour-vignette-event">${debutEvent.getDate()}</span>
      <span class="mois-vignette-event">${moisAbrege}</span>
    </div>`;

  el.innerHTML = `
    <button type="button" class="entete-event-compact">
      ${event.photo_url ? `<img src="${event.photo_url}" class="miniature-liste-article" alt="${escapeAttr(event.photo_texte_alternatif || '')}">` : vignetteSansPhoto}
      <div class="texte-entete-event">
        <div class="badges-event-compact">
          ${badgeOrigine}
          ${badgeQuand ? `<span class="badge-categorie-article ${badgeQuand.classe}">${badgeQuand.texte}</span>` : ''}
          ${event.statut !== 'masquee' ? ''
            : event.motif_retrait
              ? `<span class="badge-categorie-article badge-retire">🚫 Retiré : ${escapeAttr(event.motif_retrait)}</span>`
              : '<span class="badge-categorie-article badge-masque">⚠️ Masqué (signalé)</span>'}
        </div>
        <h3 class="titre-article-compact">${escapeAttr(event.titre)}</h3>
        <p class="extrait-article-compact">${dateAffichee}${event.lieu ? ' · ' + escapeAttr(event.lieu) : ''}</p>
        <span class="ligne-infos">👥 ${event.total_participants ? `${event.total_participants} inscrit${event.total_participants > 1 ? 's' : ''}` : 'Soyez le premier inscrit'}</span>
      </div>
    </button>
    <div class="contenu-article-deplie" hidden></div>
  `;

  // « Je viens » directement sur la carte (2026-11-30, maquette validée) ; jamais pour son propre
  // événement ni pour un événement passé.
  if (!event.est_moi && !modeHistoriqueAgenda) {
    const bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = `btn-je-viens${event.je_participe ? ' inscrit' : ''}`;
    bouton.textContent = event.je_participe ? '✓ J\'y vais' : 'Je viens';
    // Le nom lu commence par le texte affiché (RGAA 11.2 / WCAG 2.5.3 : la commande vocale « Je viens » doit marcher).
    bouton.setAttribute('aria-label', event.je_participe ? 'J\'y vais : inscrit, toucher pour se désinscrire' : 'Je viens : s\'inscrire à cet événement');
    bouton.addEventListener('click', () => ouvrirDialogueParticipation(event));
    el.insertBefore(bouton, el.querySelector('.contenu-article-deplie'));
    el.classList.add('avec-je-viens');
  }

  const zoneDepliee = el.querySelector('.contenu-article-deplie');
  let deploye = false;
  // État lu par le lecteur d'écran : « réduit » / « développé » (audit RGAA lot 6, critère 7.1).
  const enteteDepliable = el.querySelector('.entete-event-compact');
  enteteDepliable.setAttribute('aria-expanded', 'false');
  enteteDepliable.addEventListener('click', () => {
    deploye = !deploye;
    enteteDepliable.setAttribute('aria-expanded', String(deploye));
    zoneDepliee.hidden = !deploye;
    if (deploye && zoneDepliee.dataset.rempli !== 'true') {
      remplirContenuEvenement(zoneDepliee, event, peutModifier);
      zoneDepliee.dataset.rempli = 'true';
    }
  });

  const img = el.querySelector('.entete-event-compact img');
  if (img) {
    img.style.cursor = 'zoom-in';
    img.addEventListener('click', (e) => {
      e.stopPropagation(); // empêche le clic de remonter jusqu'au bouton d'accordéon
      ouvrirLightbox(event.photo_url, '', event.photo_texte_alternatif || '', textePhoto(event.photo_texte_alternatif, event.titre));
    });
  }

  return el;
}

function remplirContenuEvenement(zone, event, peutModifier) {
  // Distinct de peutModifier (qui inclut admin) : validation des présences civiques réservée
  // à l'organisateur, élu ou superadmin — voir la garde bespoke côté serveur (agenda.ts).
  const peutValiderPresences = event.est_moi || ['elu', 'maire', 'superadmin'].includes(window.ROLE);

  zone.innerHTML = `
    ${event.description ? `<p>${texteAvecLiensCliquables(event.description)}</p>` : ''}
    <p style="font-size:11.5px;color:var(--roseau);">Organisé par ${event.association ? escapeAttr(event.association.nom) : `${escapeAttr(event.auteur_prenom)} ${escapeAttr(event.auteur_nom)}`}</p>

    <button type="button" class="btn-toggle-participants" aria-expanded="false">👥 Voir les participants ▾</button>
    <div class="zone-participants-repliable" hidden></div>


    ${event.necessite_validation_presence && !event.est_moi ? `<div class="carte-scan-civique">${renderZoneScanCivique(event)}</div>` : ''}
    ${event.necessite_validation_presence && peutModifier ? `
      <button type="button" class="lien-qr-civique" data-qr-page="/${window.COMMUNE_SLUG}/agenda/${event.id}/qr-page">📱 Voir le QR à afficher sur place</button>
    ` : ''}
    ${event.necessite_validation_presence && peutValiderPresences ? `
      <button type="button" class="btn-gerer-presences">🎫 Gérer les présences</button>
      <div class="zone-validation-presences" hidden></div>
    ` : ''}

    <div class="liens-calendrier">
      ${lienCalendrierAuto(event)}
    </div>

    <div class="actions-admin" style="margin-top:8px;">
      ${peutModifier ? '<button class="btn-modifier-event">Modifier</button><button class="btn-supprimer-event">Supprimer</button><button class="btn-voir-contacts-event">Voir les coordonnées</button>' : ''}
      ${event.statut === 'masquee' && estGestionnaireModeration() ? `<button class="btn-retablir-event">✓ Rétablir${event.motif_retrait ? '' : ' (signalement non fondé)'}</button>` : ''}
      ${event.statut === 'masquee' && estGestionnaireModeration() && !event.motif_retrait ? '<button class="btn-retirer-event">🚫 Confirmer le retrait…</button>' : ''}
    </div>
    ${event.signalable && event.statut !== 'masquee' && estGestionnaireModeration() ? '<button type="button" class="lien-discret btn-retirer-event">🚫 Retirer cet événement…</button>' : ''}
    ${event.signalable && !peutModifier && event.statut !== 'masquee' ? '<button type="button" class="lien-discret btn-signaler-event">🚩 Signaler cet événement</button>' : ''}
    <div class="zone-contacts-event" hidden></div>
  `;

  // Règle n°4 : signalement → masquage immédiat → revue mairie.
  zone.querySelector('.btn-signaler-event')?.addEventListener('click', async () => {
    if (!confirm('Signaler cet événement ? Il sera masqué le temps que la mairie le vérifie.')) return;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/agenda/${event.id}/signaler`, { method: 'POST' });
    if (res.ok) { afficherToastMessage('Merci, la mairie va vérifier cet événement.'); chargerAgenda(); }
  });
  zone.querySelector('.btn-retablir-event')?.addEventListener('click', async () => {
    await appelApi(`/${window.COMMUNE_SLUG}/agenda/${event.id}/restaurer`, { method: 'PATCH' });
    chargerAgenda();
  });
  // Retrait motivé (migration 122) : le motif part par email à l'organisateur.
  zone.querySelector('.btn-retirer-event')?.addEventListener('click', () => ouvrirModaleRetrait('agenda', event, chargerAgenda));

  if (event.necessite_validation_presence && !event.est_moi) {
    initZoneScanCivique(zone.querySelector('.carte-scan-civique'), event.id);
  }
  zone.querySelector('.btn-gerer-presences')?.addEventListener('click', () => {
    const zonePresences = zone.querySelector('.zone-validation-presences');
    if (!zonePresences.hidden) { zonePresences.hidden = true; return; }
    ouvrirPanneauValidationPresences(zonePresences, event.id);
  });

  const zoneParticipants = zone.querySelector('.zone-participants-repliable');
  zone.querySelector('.btn-toggle-participants').addEventListener('click', (e) => {
    const ouvert = zoneParticipants.hidden;
    zoneParticipants.hidden = !ouvert;
    e.currentTarget.setAttribute('aria-expanded', String(ouvert));
    e.target.textContent = `👥 ${ouvert ? 'Masquer' : 'Voir'} les participants ${ouvert ? '▲' : '▾'}`;
    if (ouvert && !zoneParticipants.dataset.rempli) {
      zoneParticipants.innerHTML = event.participants.length
        ? event.participants.map((p) => `<p class="commentaire">${escapeAttr(p.prenom)} ${escapeAttr(p.nom)}</p>`).join('')
        : `<p class="dechets-vide">Personne pour l'instant.</p>`;
      zoneParticipants.dataset.rempli = 'true';
    }
  });


  zone.querySelector('.btn-modifier-event')?.addEventListener('click', () => ouvrirEditionEvent(event));
  zone.querySelector('.btn-supprimer-event')?.addEventListener('click', async () => {
    if (!confirm('Supprimer cet événement ?')) return;
    if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/agenda/${event.id}`, 'Événement supprimé.')) return;
    chargerAgenda();
  });

  zone.querySelector('.btn-voir-contacts-event')?.addEventListener('click', async () => {
    const zoneContacts = zone.querySelector('.zone-contacts-event');
    zoneContacts.hidden = !zoneContacts.hidden;
    if (!zoneContacts.hidden) {
      const res = await appelApi(`/${window.COMMUNE_SLUG}/agenda/${event.id}/contacts`);
      if (!res.ok) { zoneContacts.innerHTML = '<p class="dechets-vide">Non autorisé.</p>'; return; }
      const { participants } = await res.json();
      zoneContacts.innerHTML = participants.length
        ? participants.map((p) => `
            <p class="commentaire">${escapeAttr(p.prenom)} ${escapeAttr(p.nom)}
              ${p.telephone ? ' · 📞 <a href="tel:' + escapeAttr(normaliserTel(p.telephone)) + '">' + escapeAttr(p.telephone) + '</a>' : ''}
              ${p.email ? ' · ✉️ <a href="mailto:' + escapeAttr(p.email) + '">' + escapeAttr(p.email) + '</a>' : ''}
            </p>`).join('')
        : `<p class="dechets-vide">Aucun participant avec coordonnées.</p>`;
    }
  });
}

function ouvrirDialogueParticipation(event) {
  if (event.je_participe) {
    if (confirm(`Vous désinscrire de « ${event.titre} » ?`)) envoyerParticipation(event.id, {});
    return;
  }
  // Une fenêtre au lieu de deux questions du navigateur (2026-11-30) ; coordonnées facultatives.
  const overlay = ouvrirModaleFormulaire('Je viens', `
    <form id="form-je-viens">
      <p style="margin-top:0;"><strong>${escapeAttr(event.titre)}</strong><br><span style="font-size:13px;color:var(--roseau);">${formatDateAffichageEvent(event)}${event.lieu ? ' · ' + escapeAttr(event.lieu) : ''}</span></p>
      <label class="label-champ-edition">Pour que l'organisateur puisse vous joindre (facultatif)</label>
      <input type="tel" name="telephone" placeholder="Téléphone" autocomplete="tel">
      <input type="email" name="email" placeholder="Email" autocomplete="email" style="margin-top:8px;">
      <button type="submit" style="margin-top:12px;width:100%;">✓ Je m'inscris</button>
    </form>`);
  overlay.querySelector('#form-je-viens').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    fermerModaleFormulaire(overlay);
    envoyerParticipation(event.id, { contact_telephone: f.telephone.value.trim() || undefined, contact_email: f.email.value.trim() || undefined });
  });
}

async function envoyerParticipation(eventId, contact) {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/agenda/${eventId}/participer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(contact),
  });
  const data = await res.clone().json().catch(() => null);
  if (res.ok) traiterRecompense(data);
  else if (data?.erreur) afficherToastMessage(data.erreur, 'erreur');
  chargerAgenda();
}

// ── Type d'action civique (points de participation citoyenne) — réservé aux gestionnaires,
// voir la garde côté serveur dans worker/src/routes/agenda.ts (POST / et PATCH /:id). ──

const OPTIONS_TYPE_ACTION = [
  { valeur: '', label: 'Événement classique (pas de suivi de présence)' },
  { valeur: 'reunion', label: '🏛️ Réunion publique / conseil de quartier' },
  { valeur: 'reunion_conseil', label: '🏛️ Réunion du conseil citoyen' },
  { valeur: 'atelier', label: '🎨 Atelier de concertation' },
  { valeur: 'nettoyage', label: '🧹 Nettoyage citoyen' },
  { valeur: 'plantation', label: '🌱 Plantation / jardin partagé' },
  { valeur: 'maraude', label: '🤝 Maraude solidaire' },
  { valeur: 'chantier', label: '🔨 Chantier participatif' },
  { valeur: 'aide_ponctuelle', label: '🙋 Aide ponctuelle' },
];

function htmlChampTypeAction(prefixe, valeurActuelle) {
  return `
    <div class="bloc-action-civique">
      <label class="label-champ-edition">🌍 Type d'action citoyenne (optionnel)</label>
      <select id="type-action-${prefixe}">
        ${OPTIONS_TYPE_ACTION.map((o) => `<option value="${o.valeur}" ${o.valeur === (valeurActuelle || '') ? 'selected' : ''}>${o.label}</option>`).join('')}
      </select>
      <p class="aide-action-civique">Si renseigné, les participants devront scanner un QR code sur place pour valider leur présence et gagner des points de participation citoyenne.</p>
    </div>
  `;
}
function lireChampTypeAction(corps, prefixe) {
  return corps.querySelector(`#type-action-${prefixe}`).value || undefined;
}

// Case "Autour de moi" — visible uniquement pour les gestionnaires (seuls à créer des
// événements officiels). Cochée par défaut (comportement actuel : partagé).
function htmlChampPartageAutour(prefixe, valeurActuelle) {
  const coche = valeurActuelle !== false;
  return `
    <label class="bloc-partage-autour">
      <input type="checkbox" id="partage-autour-${prefixe}" ${coche ? 'checked' : ''}>
      <span>
        <strong>🗺️ Afficher dans « Autour de moi »</strong>
        <small>Cet événement (de la mairie, d'une association ou d'un commerce) sera visible par les communes voisines partenaires, dont la mairie peut le masquer chez elle. Décochez pour le garder uniquement dans votre commune.</small>
      </span>
    </label>
  `;
}
function lireChampPartageAutour(corps, prefixe) {
  return corps.querySelector(`#partage-autour-${prefixe}`)?.checked;
}

// ── Aide date/heure : décompose une date/heure de début/fin optionnelle en horodatages,
// avec des valeurs par défaut sensées (pas d'heure = toute la journée ; pas d'heure de fin
// = +1h après le début). Aucun changement côté backend nécessaire : tout se calcule ici. ──

function versDateLocale(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function versHeureLocale(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function calculerDatesEvenement(date, heureDebut, dateFin, heureFin) {
  const finEffective = dateFin || date;
  if (heureDebut) {
    const debut = new Date(`${date}T${heureDebut}`);
    let fin;
    if (heureFin) {
      fin = new Date(`${finEffective}T${heureFin}`);
    } else {
      fin = new Date(debut);
      fin.setHours(fin.getHours() + 1); // pas d'heure de fin précisée : +1h par défaut
    }
    return { date_debut: debut.toISOString(), date_fin: fin.toISOString() };
  }
  // Pas d'heure du tout : événement "toute la journée"
  return {
    date_debut: new Date(`${date}T00:00:00`).toISOString(),
    date_fin: new Date(`${finEffective}T23:59:59`).toISOString(),
  };
}

function decomposerDatesEvenement(event) {
  const debut = new Date(event.date_debut);
  const fin = new Date(event.date_fin);
  const estJourneeEntiere = debut.getHours() === 0 && debut.getMinutes() === 0 && fin.getHours() === 23 && fin.getMinutes() === 59;
  return {
    date: versDateLocale(debut),
    heureDebut: estJourneeEntiere ? '' : versHeureLocale(debut),
    dateFin: versDateLocale(fin),
    heureFin: estJourneeEntiere ? '' : versHeureLocale(fin),
  };
}

function htmlChampsDateHeure(prefixe, valeurs = {}) {
  return `
    <label class="label-champ-edition">Date</label>
    <input type="date" id="date-${prefixe}" value="${valeurs.date || ''}" required>
    <label class="label-champ-edition">Heure (optionnel — sinon "toute la journée")</label>
    <input type="time" id="heure-debut-${prefixe}" value="${valeurs.heureDebut || ''}">
    <button type="button" id="btn-plus-options-${prefixe}" style="background:transparent;color:var(--eau);border:1.5px solid var(--eauL);font-size:12px;padding:6px 10px;margin-top:6px;">+ Heure de fin / plusieurs jours</button>
    <div id="options-avancees-${prefixe}" ${(valeurs.heureFin || (valeurs.dateFin && valeurs.dateFin !== valeurs.date)) ? '' : 'hidden'}>
      <label class="label-champ-edition">Heure de fin</label>
      <input type="time" id="heure-fin-${prefixe}" value="${valeurs.heureFin || ''}">
      <label class="label-champ-edition">Date de fin (si sur plusieurs jours)</label>
      <input type="date" id="date-fin-${prefixe}" value="${valeurs.dateFin || ''}">
    </div>
  `;
}

function initToggleOptionsAvancees(corps, prefixe) {
  corps.querySelector(`#btn-plus-options-${prefixe}`).addEventListener('click', () => {
    const zone = corps.querySelector(`#options-avancees-${prefixe}`);
    zone.hidden = !zone.hidden;
  });
}

function lireChampsDateHeure(corps, prefixe) {
  return calculerDatesEvenement(
    corps.querySelector(`#date-${prefixe}`).value,
    corps.querySelector(`#heure-debut-${prefixe}`).value,
    corps.querySelector(`#date-fin-${prefixe}`).value,
    corps.querySelector(`#heure-fin-${prefixe}`).value,
  );
}

function htmlChampPosition(prefixe, lat, lng) {
  return `
    <label class="label-champ-edition">📍 Lieu sur la carte (optionnel)</label>
    <div id="mini-carte-${prefixe}" class="mini-carte-position"></div>
    <button type="button" id="btn-position-${prefixe}" style="background:transparent;color:var(--eau);border:1.5px solid var(--eauL);font-size:12px;padding:6px 10px;margin-top:6px;">📍 Utiliser ma position actuelle</button>
    <p id="position-choisie-${prefixe}" style="font-size:12px;color:var(--roseau);margin-top:4px;">${lat && lng ? 'Position enregistrée — clique sur la carte pour la déplacer.' : 'Clique sur la carte pour placer le lieu (pas besoin d\'être sur place), ou utilise ta position actuelle.'}</p>
    <input type="hidden" id="lat-${prefixe}" value="${lat ?? ''}">
    <input type="hidden" id="lng-${prefixe}" value="${lng ?? ''}">
  `;
}

// La carte se centre sur le lieu déjà enregistré, sinon sur la commune — permet de
// programmer un événement sans être physiquement sur place au moment de la création.
function initBoutonPosition(corps, prefixe, latInitial, lngInitial) {
  const inputLat = corps.querySelector(`#lat-${prefixe}`);
  const inputLng = corps.querySelector(`#lng-${prefixe}`);
  const texteStatut = corps.querySelector(`#position-choisie-${prefixe}`);

  const latDepart = latInitial ?? window.COMMUNE_LAT ?? 43.6047;
  const lngDepart = lngInitial ?? window.COMMUNE_LNG ?? 1.4442;

  const carte = L.map(`mini-carte-${prefixe}`, { maxZoom: 20 }).setView(
    [latDepart, lngDepart],
    latInitial ? 15 : (window.COMMUNE_COORDS_MANQUANTES ? 6 : 13),
  );
  L.tileLayer(
    'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
    { attribution: '© IGN-F/Geoportail', maxNativeZoom: 19, maxZoom: 20 },
  ).addTo(carte);

  let marqueur = latInitial && lngInitial ? L.marker([latInitial, lngInitial]).addTo(carte) : null;

  const definirPosition = (lat, lng) => {
    inputLat.value = lat;
    inputLng.value = lng;
    if (marqueur) marqueur.setLatLng([lat, lng]);
    else marqueur = L.marker([lat, lng]).addTo(carte);
    texteStatut.textContent = 'Position enregistrée.';
  };

  carte.on('click', (e) => definirPosition(e.latlng.lat, e.latlng.lng));

  corps.querySelector(`#btn-position-${prefixe}`).addEventListener('click', () => {
    if (!navigator.geolocation) { afficherToastMessage('Géolocalisation indisponible.', 'erreur'); return; }
    navigator.geolocation.getCurrentPosition((position) => {
      definirPosition(position.coords.latitude, position.coords.longitude);
      carte.setView([position.coords.latitude, position.coords.longitude], 15);
    }, () => afficherToastMessage('Impossible de récupérer la position.', 'erreur'));
  });

  // La carte est créée dans une modale tout juste insérée dans le DOM : Leaflet a besoin
  // d'un invalidateSize() une fois le conteneur réellement visible, sinon les tuiles restent
  // grisées ou mal alignées (bug classique de Leaflet dans un conteneur caché/animé).
  setTimeout(() => carte.invalidateSize(), 80);
}

function ouvrirEditionEvent(event) {
  const valeurs = decomposerDatesEvenement(event);
  const estGestionnaireAgenda = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  const html = `
    <form id="form-modale-edition-event">
      <label class="label-champ-edition">Titre</label>
      <input type="text" id="titre-edition-event-modale" value="${escapeAttr(event.titre)}" maxlength="150">

      <label class="label-champ-edition">Description</label>
      <textarea id="description-edition-event-modale">${escapeAttr(event.description || '')}</textarea>

      <label class="label-champ-edition">Lieu</label>
      <input type="text" id="lieu-edition-event-modale" value="${escapeAttr(event.lieu || '')}" placeholder="Lieu">

      <label class="label-champ-edition">Image</label>
      ${event.photo_url ? `<img src="${event.photo_url}" style="width:100%;max-height:160px;object-fit:cover;border-radius:10px;margin-bottom:6px;" alt="${escapeAttr(textePhoto(event.photo_texte_alternatif, event.titre))}">
        <div id="description-photo-actuelle-event">${htmlChampDescriptionPhoto(event.photo_texte_alternatif || '', 'id="description-photo-existante-event"')}</div>` : ''}
      <input type="file" id="image-edition-event-modale" accept="image/*" aria-label="${event.photo_url ? 'Remplacer l’image' : 'Ajouter une image'} (facultatif)" title="${event.photo_url ? 'Remplacer l’image' : 'Ajouter une image'} (facultatif)">
      <div id="apercu-image-edition-event" class="apercu-images-modale"></div>
      <p style="font-size:12px;color:var(--roseau);margin:4px 0 0;">${event.photo_url ? 'Choisis un fichier pour la remplacer, laisse vide pour la garder.' : ''}</p>

      ${htmlChampsDateHeure('edition-event-modale', valeurs)}
      ${htmlChampPosition('edition-event-modale', event.lat, event.lng)}
      ${estGestionnaireAgenda ? htmlChampTypeAction('edition-event-modale', event.type_action) : ''}
      ${estGestionnaireAgenda || event.association ? htmlChampPartageAutour('edition-event-modale', event.partage_autour) : ''}

      <button type="submit" style="margin-top:12px;">✓ Enregistrer</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('Modifier l\'événement', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  initToggleOptionsAvancees(corps, 'edition-event-modale');
  initBoutonPosition(corps, 'edition-event-modale', event.lat, event.lng);
  // Nouvelle image : son propre champ de description remplace celui de l'image actuelle.
  const inputImageEdition = corps.querySelector('#image-edition-event-modale');
  const apercuImageEdition = corps.querySelector('#apercu-image-edition-event');
  inputImageEdition.addEventListener('change', () => {
    afficherApercuPhotosDecrites(apercuImageEdition, inputImageEdition.files, 1);
    const actuelle = corps.querySelector('#description-photo-actuelle-event');
    if (actuelle) actuelle.hidden = inputImageEdition.files.length > 0;
  });

  corps.querySelector('#form-modale-edition-event').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titre = corps.querySelector('#titre-edition-event-modale').value.trim();
    const description = corps.querySelector('#description-edition-event-modale').value.trim();
    const lieu = corps.querySelector('#lieu-edition-event-modale').value.trim();
    if (!titre) return;
    const { date_debut, date_fin } = lireChampsDateHeure(corps, 'edition-event-modale');
    const lat = corps.querySelector('#lat-edition-event-modale').value;
    const lng = corps.querySelector('#lng-edition-event-modale').value;
    const typeAction = estGestionnaireAgenda ? lireChampTypeAction(corps, 'edition-event-modale') : undefined;

    let r2Key;
    const fichier = corps.querySelector('#image-edition-event-modale').files[0];
    if (fichier) {
      try {
        const compresse = await compresserImage(fichier);
        const resUpload = await appelApi(`/${window.COMMUNE_SLUG}/agenda/upload`, {
          method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse,
        });
        if (resUpload.ok) { const { key } = await resUpload.json(); r2Key = key; }
      } catch { console.warn('Upload image échoué, image non modifiée.'); }
    }
    // Description : celle de la nouvelle image, sinon celle de l'image gardée si elle a changé.
    let photoTexteAlternatif;
    if (r2Key) photoTexteAlternatif = lireDescriptionsPhotos(apercuImageEdition)[0] ?? null;
    else if (event.photo_url) {
      const saisie = corps.querySelector('#description-photo-existante-event')?.value.replace(/\s+/g, ' ').trim() || null;
      if (saisie !== (event.photo_texte_alternatif || null)) photoTexteAlternatif = saisie;
    }

    const res = await appelApi(`/${window.COMMUNE_SLUG}/agenda/${event.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titre, description, lieu, date_debut, date_fin,
        ...(lat && lng ? { lat: parseFloat(lat), lng: parseFloat(lng) } : {}),
        ...(r2Key ? { r2_key: r2Key } : {}),
        ...(photoTexteAlternatif !== undefined ? { photo_texte_alternatif: photoTexteAlternatif } : {}),
        ...(estGestionnaireAgenda ? { type_action: typeAction ?? '' } : {}),
        ...(estGestionnaireAgenda || event.association ? { partage_autour: lireChampPartageAutour(corps, 'edition-event-modale') } : {}),
      }),
    });
    if (res.ok) { fermerModaleFormulaire(overlay); chargerAgenda(); }
    else { const data = await res.json(); afficherToastMessage(texteErreur(data), 'erreur'); }
  });
}

function initFormulaireAgenda() {
  const btn = document.getElementById('btn-ouvrir-creation-agenda');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleCreationAgenda());
}

// options.ficheId : ouverte depuis la vitrine d'une association (annuaire.js), présélectionnée.
async function ouvrirModaleCreationAgenda(options = {}) {
  // Responsable d'une fiche : charte de publication lue avant la première publication (migration 123).
  if (!(await exigerCharteAvantPublication(() => ouvrirModaleCreationAgenda(options)))) return;
  const estGestionnaireAgenda = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  const peutPublierPourAsso = (window.ASSOS_PUBLICATION || []).length > 0;
  const html = `
    <form id="form-modale-agenda">
      ${htmlChampPublierPour('agenda-modale', estGestionnaireAgenda ? '🏛️ La mairie' : '👤 Moi (habitant)', options.ficheId || '')}
      <input type="text" id="titre-agenda-modale" placeholder="Titre" maxlength="150" required>
      <textarea id="description-agenda-modale" placeholder="Description"></textarea>
      <input type="text" id="lieu-agenda-modale" placeholder="Lieu (texte)">
      <input type="file" id="image-agenda-modale" accept="image/*" aria-label="Image de l’événement (facultatif)" title="Image de l’événement (facultatif)">
      <div id="apercu-image-agenda-modale" class="apercu-images-modale"></div>
      ${htmlChampsDateHeure('agenda-modale')}
      ${htmlChampPosition('agenda-modale')}
      ${estGestionnaireAgenda ? htmlChampTypeAction('agenda-modale') : ''}
      ${estGestionnaireAgenda || peutPublierPourAsso ? htmlChampPartageAutour('agenda-modale') : ''}
      <button type="submit" style="margin-top:12px;">Créer</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('Proposer un événement', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  initToggleOptionsAvancees(corps, 'agenda-modale');
  initBoutonPosition(corps, 'agenda-modale');
  // L'image choisie avec son champ « Que montre la photo ? » (accessibilité, lot 3).
  const inputImage = corps.querySelector('#image-agenda-modale');
  const apercuImage = corps.querySelector('#apercu-image-agenda-modale');
  inputImage.addEventListener('change', () => afficherApercuPhotosDecrites(apercuImage, inputImage.files, 1));

  // Habitant responsable : « Autour de moi » ne concerne que ses événements d'association (ceux
  // publiés en son nom propre ne sont jamais partagés) — la case suit le menu « Publier pour ».
  const selectPublierPour = corps.querySelector('#publier-pour-agenda-modale');
  const blocPartage = corps.querySelector('.bloc-partage-autour');
  if (!estGestionnaireAgenda && selectPublierPour && blocPartage) {
    // style.display plutôt que hidden : la classe .bloc-partage-autour impose son propre display.
    const synchroniser = () => { blocPartage.style.display = selectPublierPour.value ? '' : 'none'; };
    selectPublierPour.addEventListener('change', synchroniser);
    synchroniser();
  }

  corps.querySelector('#form-modale-agenda').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titre = corps.querySelector('#titre-agenda-modale').value.trim();
    const description = corps.querySelector('#description-agenda-modale').value.trim();
    const lieu = corps.querySelector('#lieu-agenda-modale').value.trim();
    if (!titre) return;
    const { date_debut, date_fin } = lireChampsDateHeure(corps, 'agenda-modale');
    const lat = corps.querySelector('#lat-agenda-modale').value;
    const lng = corps.querySelector('#lng-agenda-modale').value;
    const typeAction = estGestionnaireAgenda ? lireChampTypeAction(corps, 'agenda-modale') : undefined;
    const partageAutour = lireChampPartageAutour(corps, 'agenda-modale');
    const ficheId = lireChampPublierPour(corps, 'agenda-modale');

    let r2Key;
    const fichier = corps.querySelector('#image-agenda-modale').files[0];
    if (fichier) {
      try {
        const compresse = await compresserImage(fichier);
        const resUpload = await appelApi(`/${window.COMMUNE_SLUG}/agenda/upload`, {
          method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse,
        });
        if (resUpload.ok) { const { key } = await resUpload.json(); r2Key = key; }
      } catch { console.warn('Upload image échoué, événement publié sans image.'); }
    }

    const photoTexteAlternatif = r2Key ? (lireDescriptionsPhotos(apercuImage)[0] ?? null) : undefined;
    const res = await creerEvent(titre, description, lieu, date_debut, date_fin, r2Key, lat, lng, typeAction, partageAutour, ficheId, photoTexteAlternatif);
    if (res.ok) {
      fermerModaleFormulaire(overlay);
    } else {
      const data = await res.json();
      afficherToastMessage(texteErreur(data, 'Erreur de création'), 'erreur');
    }
  });
}

async function creerEvent(titre, description, lieu, dateDebut, dateFin, r2Key, lat, lng, typeAction, partageAutour, ficheId, photoTexteAlternatif) {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/agenda`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      titre, description, lieu, date_debut: dateDebut, date_fin: dateFin, r2_key: r2Key,
      ...(lat && lng ? { lat: parseFloat(lat), lng: parseFloat(lng) } : {}),
      ...(typeAction ? { type_action: typeAction } : {}),
      ...(partageAutour !== undefined ? { partage_autour: partageAutour } : {}),
      ...(ficheId ? { fiche_id: ficheId } : {}),
      ...(r2Key && photoTexteAlternatif ? { photo_texte_alternatif: photoTexteAlternatif } : {}),
    }),
  });
  if (res.ok) chargerAgenda();
  return res;
}
