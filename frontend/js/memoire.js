// frontend/js/memoire.js
// "La mémoire du village" : récits patrimoniaux des habitants (texte + photos + audio).
const DUREE_MAX_AUDIO_SEC = 300; // 5 min : évite les enregistrements géants qui saturent R2
const LABELS_THEME_MEMOIRE = {
  ecole: "L'école d'autrefois", metiers: 'Les métiers', guerre: 'La guerre',
  fetes: 'Les fêtes', quartier: 'Mon quartier', famille: 'Familles & ancêtres',
  commerces: 'Commerces d\'antan', autre: 'Autre',
};

// Icône de chaque thème : vignette des récits sans photo et pastilles de filtre (2026-11-30).
const ICONES_THEME_MEMOIRE = {
  ecole: '🏫', metiers: '⚒️', guerre: '🕊️', fetes: '🎉', quartier: '🏘️', famille: '🌳', commerces: '🏪', autre: '📜',
};
let souvenirsMemoire = [];
let themeMemoire = '';

async function chargerMemoire() {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/memoire`);
  if (!res.ok) return;
  souvenirsMemoire = (await res.json()).souvenirs;
  afficherSouvenirs();
}

function afficherSouvenirs() {
  const conteneur = document.getElementById('liste-souvenirs');
  const filtres = document.getElementById('filtres-memoire');
  if (!conteneur) return;
  const presents = Object.keys(LABELS_THEME_MEMOIRE).filter((t) => souvenirsMemoire.some((s) => s.theme === t));
  if (themeMemoire && !presents.includes(themeMemoire)) themeMemoire = '';
  if (filtres) {
    filtres.hidden = presents.length < 2;
    filtres.innerHTML = [['', 'Tous', souvenirsMemoire.length], ...presents.map((t) => [t, `${ICONES_THEME_MEMOIRE[t] || '📜'} ${LABELS_THEME_MEMOIRE[t]}`, souvenirsMemoire.filter((s) => s.theme === t).length])]
      .map(([t, libelle, n]) => `<button type="button" class="filtre-categorie-btn ${t === themeMemoire ? 'active' : ''}" data-theme="${t}">${libelle} <i>${n}</i></button>`).join('');
    filtres.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { themeMemoire = b.dataset.theme; afficherSouvenirs(); }));
  }
  conteneur.innerHTML = '';
  if (!souvenirsMemoire.length) {
    conteneur.innerHTML = `<div class="vide-memoire"><span>📖</span><strong>Aucun souvenir partagé pour l'instant</strong>L'école d'autrefois, les fêtes, les commerces d'antan… Soyez le premier à raconter une histoire du village !</div>`;
  }
  souvenirsMemoire.filter((s) => !themeMemoire || s.theme === themeMemoire).forEach((s) => conteneur.appendChild(renderSouvenir(s)));
}

function renderSouvenir(s) {
  const el = document.createElement('article');
  el.className = 'carte-article-compacte';
  el.dataset.souvenirId = s.id;
  const date = new Date(s.created_at).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const extraitBrut = (s.recit || (s.audio_url ? '🎙️ Témoignage audio' : '')).replace(/\s+/g, ' ').trim();
  const miniature = s.images?.[0]?.url;
  el.classList.add('carte-souvenir');

  // Ligne compacte : photo (ou icône du thème), thème, titre, deux lignes du récit, auteur
  // (2026-11-30 — les grands carrés « 📖 » vides prenaient la moitié de la carte).
  el.innerHTML = `
    <button type="button" class="entete-article-compact ligne-souvenir">
      <span class="vignette-souvenir theme-${escapeAttr(s.theme)}">${miniature ? `<img src="${escapeAttr(miniature)}" alt="" loading="lazy">` : (ICONES_THEME_MEMOIRE[s.theme] || '📜')}</span>
      <div class="texte-entete-article">
        <span class="theme-souvenir">${escapeAttr(LABELS_THEME_MEMOIRE[s.theme] ?? s.theme)}${s.audio_url ? ' · <b>🎙️ à écouter</b>' : ''}</span>
        <h3 class="titre-souvenir">${escapeAttr(s.titre)}</h3>
        <p class="extrait-souvenir">${escapeAttr(extraitBrut)}</p>
        <span class="auteur-souvenir">${escapeAttr(s.auteur_prenom)} ${escapeAttr(s.auteur_nom)} · ${date}</span>
      </div>
    </button>
    <div class="contenu-article-deplie" hidden></div>
  `;

  const zone = el.querySelector('.contenu-article-deplie');
  let deploye = false;
  // État lu par le lecteur d'écran : « réduit » / « développé » (audit RGAA lot 6, critère 7.1).
  const enteteDepliable = el.querySelector('.entete-article-compact');
  enteteDepliable.setAttribute('aria-expanded', 'false');
  enteteDepliable.addEventListener('click', () => {
    deploye = !deploye;
    enteteDepliable.setAttribute('aria-expanded', String(deploye));
    zone.hidden = !deploye;
    el.classList.toggle('ouverte', deploye);
    if (deploye && zone.dataset.rempli !== 'true') { remplirSouvenir(zone, s); zone.dataset.rempli = 'true'; }
  });
  return el;
}

// Transcription du témoignage vocal (accessibilité RGAA 4.1, lot 3) : ce qui est dit, à lire sans le
// son. Préparée automatiquement par l'appli (Whisper) quelques minutes après la publication, et
// corrigeable par l'auteur ou la mairie (« ✏️ Modifier »).
function htmlTranscriptionSouvenir(s) {
  if (s.transcription) {
    const note = s.transcription_statut === 'automatique'
      ? '<p class="note-transcription">Transcription automatique, elle peut contenir des erreurs.</p>' : '';
    return `<details class="transcription-souvenir"><summary>Lire la transcription</summary>
      <p>${escapeAttr(s.transcription)}</p>${note}</details>`;
  }
  if (s.transcription_statut === 'en_attente') {
    return '<p class="note-transcription">La transcription écrite de ce témoignage est en préparation.</p>';
  }
  return '';
}

function remplirSouvenir(zone, s) {
  let html = '';
  if (s.personne_nom) {
    const debut = s.personne_date_naissance ? new Date(s.personne_date_naissance).getFullYear() : null;
    const fin = s.personne_date_deces ? new Date(s.personne_date_deces).getFullYear() : null;
    const dates = debut ? ` (${debut} – ${fin || ''})` : '';
    html += `<p class="personne-souvenir">👤 <strong>${escapeAttr(s.personne_nom)}</strong>${dates}</p>`;
  }
  // Le récit comme une citation, signé de son auteur.
  if (s.recit) html += `<blockquote class="recit-souvenir">${texteAvecLiensCliquables(s.recit)}</blockquote>`;
  if (s.audio_url) {
    html += `<audio controls preload="none" src="${escapeAttr(s.audio_url)}" class="audio-souvenir" aria-label="Écouter le témoignage : ${escapeAttr(s.titre)}"></audio>`;
    html += htmlTranscriptionSouvenir(s);
  }
  html += '<div class="images-article"></div>';
  const dateSignature = new Date(s.created_at).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  html += `<p class="signature-souvenir">— ${escapeAttr(s.auteur_prenom)} ${escapeAttr(s.auteur_nom)}, ${dateSignature}</p>`;
  zone.innerHTML = html;

  const zoneImages = zone.querySelector('.images-article');
  (s.images || []).forEach((img) => {
    const el = document.createElement('img');
    el.src = img.url; el.loading = 'lazy'; el.className = 'miniature-article';
    rendrePhotoAgrandissable(el, img.url, img.texte_alternatif, s.titre);
    zoneImages.appendChild(el);
  });

  // « ✏️ Modifier » visible pour l'auteur et la mairie ; Supprimer et Signaler dans « ··· ».
  const peutGerer = s.est_moi || ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  let menu = '';
  if (!s.est_moi && !s.deja_signale) menu += '<button type="button" data-action="signaler">🚩 Signaler ce souvenir</button>';
  if (peutGerer) menu += '<button type="button" data-action="supprimer">🗑️ Supprimer</button>';
  if (!peutGerer && !menu) return;

  const bar = document.createElement('div');
  bar.className = 'gestion-fiche-annuaire';
  bar.innerHTML = (peutGerer ? '<button type="button" class="filtre-categorie-btn pastille-outil" data-action="modifier">✏️ Modifier</button>' : '')
    + (menu ? `<details class="menu-photo-jour"><summary aria-label="Autres actions">···</summary><div class="liste-menu-photo">${menu}</div></details>` : '');
  bar.querySelector('[data-action="modifier"]')?.addEventListener('click', () => ouvrirModaleSouvenir(s));
  bar.querySelector('[data-action="supprimer"]')?.addEventListener('click', async () => {
    if (!confirm('Supprimer ce souvenir ?')) return;
    if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/memoire/${s.id}`, 'Souvenir supprimé.')) return;
    chargerMemoire();
  });
  bar.querySelector('[data-action="signaler"]')?.addEventListener('click', async () => {
    if (!confirm('Signaler ce souvenir à la mairie ? Il sera masqué en attendant sa revue.')) return;
    await appelApi(`/${window.COMMUNE_SLUG}/memoire/${s.id}/signaler`, { method: 'POST' });
    afficherToastMessage('Merci, la mairie va examiner ce souvenir.', 'succes');
    chargerMemoire();
  });
  zone.appendChild(bar);
}

// ── Formulaire de création / édition ──

function initFormulaireMemoire() {
  const btn = document.getElementById('btn-ouvrir-creation-souvenir');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleSouvenir());
  initSousOngletsMemoire();
}

// ── Sous-onglets Récits / Frise des ancêtres ──

function initSousOngletsMemoire() {
  document.querySelectorAll('.sous-onglet-memoire-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sous-onglet-memoire-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const estFrise = btn.dataset.sousonglet === 'frise';
      document.getElementById('sous-contenu-recits-memoire').hidden = estFrise;
      document.getElementById('sous-contenu-frise-memoire').hidden = !estFrise;
      if (estFrise) chargerFriseAncetres();
    });
  });
}

// Ouvre un souvenir précis depuis la frise : revient sur "Récits", recharge la liste,
// déplie la carte et y fait défiler.
async function ouvrirSouvenirParId(id) {
  document.querySelectorAll('.sous-onglet-memoire-btn').forEach((b) => b.classList.toggle('active', b.dataset.sousonglet === 'recits'));
  document.getElementById('sous-contenu-recits-memoire').hidden = false;
  document.getElementById('sous-contenu-frise-memoire').hidden = true;
  themeMemoire = ''; // le souvenir ouvert depuis la frise ne doit pas être caché par un filtre
  await chargerMemoire();
  const carte = document.querySelector(`[data-souvenir-id="${id}"]`);
  if (!carte) return;
  carte.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const zoneDepliee = carte.querySelector('.contenu-article-deplie');
  if (zoneDepliee?.hidden) carte.querySelector('.entete-article-compact').click();
}

// Frise chronologique : souvenirs du thème "famille" avec une date de naissance renseignée,
// triés du plus ancien au plus récent.
async function chargerFriseAncetres() {
  const zone = document.getElementById('frise-ancetres');
  const res = await appelApi(`/${window.COMMUNE_SLUG}/memoire`);
  if (!res.ok) { zone.innerHTML = ''; return; }
  const { souvenirs } = await res.json();

  const ancetres = souvenirs
    .filter((s) => s.theme === 'famille' && s.personne_date_naissance)
    .sort((a, b) => a.personne_date_naissance.localeCompare(b.personne_date_naissance));

  const aide = document.getElementById('aide-frise-ancetres');
  if (aide) aide.hidden = !ancetres.length;
  if (!ancetres.length) {
    zone.className = '';
    zone.innerHTML = `<div class="vide-memoire"><span>🌳</span><strong>La frise des ancêtres est encore vide</strong>Racontez l'histoire d'un grand-parent ou d'une figure du village : choisissez le thème « Familles & ancêtres » et indiquez sa date de naissance, son portrait prendra place ici.
      <button type="button" class="bouton-ouvrir-modale" id="btn-raconter-ancetre">+ Raconter un ancêtre</button></div>`;
    zone.querySelector('#btn-raconter-ancetre').addEventListener('click', () => ouvrirModaleSouvenir());
    return;
  }

  zone.innerHTML = '';
  zone.className = 'frise-ancetres';
  ancetres.forEach((s) => zone.appendChild(renderCarteAncetre(s)));
}

function renderCarteAncetre(s) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'carte-ancetre';
  const portrait = s.images?.[0]?.url;
  const debut = new Date(s.personne_date_naissance).getFullYear();
  const fin = s.personne_date_deces ? new Date(s.personne_date_deces).getFullYear() : null;
  el.innerHTML = `
    ${portrait ? `<img src="${portrait}" class="portrait-ancetre" alt="">` : '<div class="portrait-ancetre-vide" aria-hidden="true">👤</div>'}
    <span class="nom-ancetre">${escapeAttr(s.personne_nom || s.titre)}</span>
    <span class="dates-ancetre">${debut} – ${fin ?? ''}</span>
  `;
  el.addEventListener('click', () => ouvrirSouvenirParId(s.id));
  return el;
}

// souvenir fourni = édition (titre/récit/thème, descriptions des photos et transcription de l'audio ;
// photos et audio eux-mêmes non modifiables ici).
function ouvrirModaleSouvenir(souvenir = null) {
  const optionsTheme = Object.entries(LABELS_THEME_MEMOIRE)
    .map(([cle, label]) => `<option value="${cle}" ${souvenir?.theme === cle ? 'selected' : ''}>${label}</option>`).join('');

  const html = `
    <form id="form-souvenir">
      <input type="text" id="titre-souvenir" placeholder="Titre du souvenir" maxlength="150" required value="${souvenir ? escapeAttr(souvenir.titre) : ''}">
      <select id="theme-souvenir" aria-label="Thème du souvenir" title="Thème du souvenir">${optionsTheme}</select>
      <div id="champs-personne-souvenir" style="display:none;margin-top:8px;">
        <input type="text" id="personne-nom-souvenir" placeholder="Nom de la personne (ex : Jean Dupont)" maxlength="100" value="${souvenir ? escapeAttr(souvenir.personne_nom || '') : ''}">
        <div style="display:flex;gap:8px;margin-top:8px;">
          <div style="flex:1;">
            <label style="display:block;font-size:12px;color:var(--roseau);margin-bottom:3px;">Date de naissance</label>
            <input type="date" id="personne-naissance-souvenir" value="${souvenir?.personne_date_naissance || ''}">
          </div>
          <div style="flex:1;">
            <label style="display:block;font-size:12px;color:var(--roseau);margin-bottom:3px;">Date de décès (si applicable)</label>
            <input type="date" id="personne-deces-souvenir" value="${souvenir?.personne_date_deces || ''}">
          </div>
        </div>
        <p style="font-size:11.5px;color:var(--roseau);margin:4px 0 0;">Avec une photo et une date de naissance, cette personne apparaît sur la frise des ancêtres.</p>
      </div>
      <textarea id="recit-souvenir" placeholder="Racontez votre souvenir, l'histoire du lieu, de vos ancêtres…" maxlength="10000">${souvenir ? escapeAttr(souvenir.recit || '') : ''}</textarea>
      ${souvenir?.images?.length ? `
        <label style="display:block;margin:10px 0 4px;font-size:13px;color:var(--roseau);">Photos</label>
        <div id="photos-edition-souvenir" class="apercu-images-modale apercu-photos-decrites">
          <p class="aide-description-photo">${AIDE_DESCRIPTION_PHOTO}</p>
          ${souvenir.images.map((img) => `
            <div class="photo-decrite">
              <img src="${escapeAttr(img.url)}" class="apercu-image-modale" alt="${escapeAttr(textePhoto(img.texte_alternatif, souvenir.titre))}">
              ${htmlChampDescriptionPhoto(img.texte_alternatif || '', `data-id="${escapeAttr(img.id)}"`)}
            </div>`).join('')}
        </div>` : ''}
      ${souvenir?.audio_url ? `
        <label for="transcription-souvenir" style="display:block;margin:10px 0 4px;font-size:13px;color:var(--roseau);">Transcription du témoignage vocal</label>
        <textarea id="transcription-souvenir" maxlength="20000" rows="5" placeholder="Ce qui est dit dans l'enregistrement">${escapeAttr(souvenir.transcription || '')}</textarea>
        <p class="note-transcription">${souvenir.transcription_statut === 'automatique' ? 'Préparée automatiquement : relisez-la et corrigez les erreurs éventuelles.' : souvenir.transcription_statut === 'en_attente' ? 'En préparation automatique ; vous pouvez aussi l’écrire vous-même.' : 'Pour les personnes qui ne peuvent pas écouter l’enregistrement.'}</p>` : ''}
      ${souvenir ? '' : `
        <label style="display:block;margin:10px 0 4px;font-size:13px;color:var(--roseau);">Photos d'époque (optionnel)</label>
        <input type="file" id="photos-souvenir" accept="image/*" multiple>
        <div id="apercu-photos-souvenir" class="apercu-images-modale"></div>
        <label style="display:block;margin:12px 0 4px;font-size:13px;color:var(--roseau);">Témoignage vocal (optionnel)</label>
        <div id="zone-audio-souvenir" class="zone-audio-souvenir">
          <button type="button" id="btn-enregistrer-audio">🎙️ Enregistrer</button>
          <span id="statut-audio" style="font-size:12.5px;color:var(--roseau);"></span>
        </div>
        <div id="apercu-audio-souvenir"></div>
        <div id="zone-transcription-souvenir" hidden>
          <label for="transcription-souvenir" style="display:block;margin:10px 0 4px;font-size:13px;color:var(--roseau);">Transcription écrite (facultatif)</label>
          <textarea id="transcription-souvenir" maxlength="20000" rows="4" placeholder="Ce que vous dites dans l'enregistrement"></textarea>
          <p class="note-transcription">Laissez vide : l’appli l’écrit automatiquement dans les minutes qui suivent, et vous pourrez la corriger. Elle sert aux personnes qui ne peuvent pas écouter.</p>
        </div>
      `}
      <button type="submit" style="margin-top:12px;">${souvenir ? 'Enregistrer' : 'Partager ce souvenir'}</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire(souvenir ? 'Modifier le souvenir' : 'Partager un souvenir', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  // Champs "personne" affichés uniquement pour le thème Familles & ancêtres.
  const selectTheme = corps.querySelector('#theme-souvenir');
  const champsPersonne = corps.querySelector('#champs-personne-souvenir');
  const majAffichagePersonne = () => { champsPersonne.style.display = selectTheme.value === 'famille' ? 'block' : 'none'; };
  selectTheme.addEventListener('change', majAffichagePersonne);
  majAffichagePersonne();

  // État audio (création uniquement).
  let blobAudio = null;
  let mediaRecorder = null;
  let morceaux = [];
  let minuterieAudio = null;
  let arretAutoAudio = null;
  if (!souvenir) {
    initApercuPhotosSouvenir(corps);
    const btnRec = corps.querySelector('#btn-enregistrer-audio');
    const statut = corps.querySelector('#statut-audio');
    const apercuAudio = corps.querySelector('#apercu-audio-souvenir');
    btnRec.addEventListener('click', async () => {
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.stop();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        afficherToastMessage('Enregistrement audio non supporté sur cet appareil.', 'erreur');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaRecorder = new MediaRecorder(stream);
        morceaux = [];
        mediaRecorder.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
        mediaRecorder.onstop = () => {
          clearInterval(minuterieAudio);
          clearTimeout(arretAutoAudio);
          stream.getTracks().forEach((t) => t.stop());
          blobAudio = new Blob(morceaux, { type: mediaRecorder.mimeType });
          btnRec.textContent = '🎙️ Refaire';
          statut.textContent = '';
          apercuAudio.innerHTML = `<audio controls src="${URL.createObjectURL(blobAudio)}" style="width:100%;margin-top:8px;" aria-label="Réécouter votre enregistrement"></audio>`;
          corps.querySelector('#zone-transcription-souvenir').hidden = false;
        };
        mediaRecorder.start();
        btnRec.textContent = '⏹️ Arrêter';
        // Minuteur visible + arrêt automatique à 5 min (plafond anti-saturation R2).
        const debut = Date.now();
        const dureeMax = `${Math.floor(DUREE_MAX_AUDIO_SEC / 60)}:00`;
        statut.textContent = `0:00 / ${dureeMax}`;
        minuterieAudio = setInterval(() => {
          const s = Math.floor((Date.now() - debut) / 1000);
          statut.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} / ${dureeMax}`;
        }, 1000);
        arretAutoAudio = setTimeout(() => {
          if (mediaRecorder && mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
            afficherToastMessage('Durée maximale atteinte (5 min).', 'succes');
          }
        }, DUREE_MAX_AUDIO_SEC * 1000);
      } catch {
        afficherToastMessage('Micro refusé ou indisponible.', 'erreur');
      }
    });
  }

  corps.querySelector('#form-souvenir').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titre = corps.querySelector('#titre-souvenir').value.trim();
    const theme = corps.querySelector('#theme-souvenir').value;
    const recit = corps.querySelector('#recit-souvenir').value.trim();
    if (!titre) return;

    const personne_nom = corps.querySelector('#personne-nom-souvenir').value.trim();
    const personne_date_naissance = corps.querySelector('#personne-naissance-souvenir').value;
    const personne_date_deces = corps.querySelector('#personne-deces-souvenir').value;
    const champsPersonneUtiles = theme === 'famille'
      ? { ...(personne_nom ? { personne_nom } : {}), ...(personne_date_naissance ? { personne_date_naissance } : {}), ...(personne_date_deces ? { personne_date_deces } : {}) }
      : {};

    const boutonSubmit = corps.querySelector('button[type="submit"]');
    boutonSubmit.disabled = true;

    if (souvenir) {
      // Seulement ce qui a changé : une transcription automatique non retouchée reste « automatique ».
      const descriptions_photos = [...corps.querySelectorAll('#photos-edition-souvenir .saisie-description-photo')]
        .map((champ) => ({ id: champ.dataset.id, texte_alternatif: champ.value.replace(/\s+/g, ' ').trim() || null }))
        .filter((d) => d.texte_alternatif !== ((souvenir.images || []).find((i) => i.id === d.id)?.texte_alternatif || null));
      const champTranscription = corps.querySelector('#transcription-souvenir');
      const transcription = champTranscription && champTranscription.value.trim() !== (souvenir.transcription || '').trim()
        ? champTranscription.value.trim() : undefined;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/memoire/${souvenir.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          titre, theme, recit, ...champsPersonneUtiles,
          ...(descriptions_photos.length ? { descriptions_photos } : {}),
          ...(transcription !== undefined ? { transcription } : {}),
        }),
      });
      boutonSubmit.disabled = false;
      if (res.ok) { fermerModaleFormulaire(overlay); chargerMemoire(); }
      else { const d = await res.json(); afficherToastMessage(texteErreur(d), 'erreur'); }
      return;
    }

    if (!recit && !blobAudio) {
      signalerChampInvalide(corps.querySelector('#recit-souvenir'), 'Ajoutez un récit écrit ou un enregistrement vocal.');
      boutonSubmit.disabled = false;
      return;
    }

    // Upload des photos.
    const image_r2_keys = [];
    const images_textes_alternatifs = [];
    const descriptions = lireDescriptionsPhotos(corps.querySelector('#apercu-photos-souvenir'));
    const photosRefusees = [];
    for (const [i, fichier] of [...corps.querySelector('#photos-souvenir').files].slice(0, 10).entries()) {
      try {
        const compresse = await compresserImage(fichier);
        const up = await appelApi(`/${window.COMMUNE_SLUG}/memoire/upload-photo`, {
          method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse,
        });
        if (up.ok) {
          const { key } = await up.json();
          image_r2_keys.push(key);
          images_textes_alternatifs.push(descriptions[i] ?? null);
        } else {
          const data = await up.json().catch(() => ({}));
          photosRefusees.push(data.erreur || fichier.name);
        }
      } catch { photosRefusees.push(fichier.name); }
    }
    if (photosRefusees.length) alert(`${photosRefusees.length} photo(s) non ajoutée(s) :\n${photosRefusees.join('\n')}`);

    // Upload de l'audio.
    let audio_r2_key;
    if (blobAudio) {
      try {
        const typeAudio = (blobAudio.type || 'audio/webm').split(';')[0];
        const up = await appelApi(`/${window.COMMUNE_SLUG}/memoire/upload-audio`, {
          method: 'POST', headers: { 'Content-Type': typeAudio }, body: blobAudio,
        });
        if (up.ok) { const { key } = await up.json(); audio_r2_key = key; }
      } catch { console.warn('Upload audio souvenir échoué.'); }
    }

    const res = await appelApi(`/${window.COMMUNE_SLUG}/memoire`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titre, theme, recit, image_r2_keys, images_textes_alternatifs, audio_r2_key, ...champsPersonneUtiles,
        ...(audio_r2_key && corps.querySelector('#transcription-souvenir')?.value.trim()
          ? { transcription: corps.querySelector('#transcription-souvenir').value.trim() } : {}),
      }),
    });
    boutonSubmit.disabled = false;
    if (res.ok) {
      fermerModaleFormulaire(overlay);
      chargerMemoire();
      afficherToastMessage('Merci pour ce souvenir ! 📖', 'succes');
    } else {
      const d = await res.json();
      afficherToastMessage(texteErreur(d, 'Erreur de publication'), 'erreur');
    }
  });
}

function initApercuPhotosSouvenir(corps) {
  const input = corps.querySelector('#photos-souvenir');
  const apercu = corps.querySelector('#apercu-photos-souvenir');
  // Chaque photo choisie avec son champ « Que montre la photo ? » (accessibilité, lot 3).
  input.addEventListener('change', () => afficherApercuPhotosDecrites(apercu, input.files, 10));
}
