// frontend/js/utils.js
// Extrait le texte brut d'un contenu HTML — corrige les entités (&nbsp; etc.) que les
// simples regex .replace(/<[^>]+>/g, '') laissent affichées telles quelles.
function texteBrutDepuisHtml(html) {
  const div = document.createElement('div');
  // Fin de ligne, de sous-titre ou de puce : un espace, pour que les mots ne se collent pas.
  div.innerHTML = String(html ?? '').replace(/<br\s*\/?>|<\/(?:p|h3|li)>/gi, (m) => `${m} `);
  return div.textContent || '';
}

function escapeAttr(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function normaliserTel(numero) {
  return numero.replace(/[\s.-]/g, '');
}

// Un champ "site web" dédié (contrairement au texte libre) doit rester cliquable même saisi
// sans protocole ("monasso.fr") — on ne peut pas compter sur la présence de "http(s)://"/"www."
// comme le fait segmenterTexteAvecLiens.
function normaliserSiteWeb(url) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

// Détection auto de site web / email / téléphone dans du texte libre — utilisé partout où
// un citoyen ou la mairie saisit du texte (description, message, article...). Un seul passage
// avec alternation (plutôt que 3 regex séparées) pour que les segments restent dans l'ordre.
const REGEX_AUTO_LIEN = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)|([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})|((?:\+33[\s.-]?|0)[1-9](?:[\s.-]?\d{2}){4})/g;

function segmenterTexteAvecLiens(texteBrut) {
  const segments = [];
  let dernierIndex = 0;
  for (const m of texteBrut.matchAll(REGEX_AUTO_LIEN)) {
    if (m.index > dernierIndex) segments.push({ texte: texteBrut.slice(dernierIndex, m.index) });
    const [brutComplet, url, email, tel] = m;
    let brut = brutComplet;
    let reste = '';
    let href;
    if (url) {
      // Une URL en fin de phrase traîne souvent sa ponctuation (. , ) ...) — on la détache.
      const [, sansPonctuation, ponctuation] = brut.match(/^(.*?)([.,;:!?)\]}'"]*)$/s);
      brut = sansPonctuation;
      reste = ponctuation;
      href = /^www\./i.test(brut) ? `https://${brut}` : brut;
    } else if (email) {
      href = `mailto:${brut}`;
    } else if (tel) {
      href = `tel:${normaliserTel(brut)}`;
    }
    segments.push({ texte: brut, href });
    if (reste) segments.push({ texte: reste });
    dernierIndex = m.index + brutComplet.length;
  }
  if (dernierIndex < texteBrut.length) segments.push({ texte: texteBrut.slice(dernierIndex) });
  return segments;
}

// Texte brut (pas de HTML) → chaîne HTML échappée avec liens tel:/mailto:/https: cliquables.
function texteAvecLiensCliquables(texteBrut) {
  if (!texteBrut) return '';
  return segmenterTexteAvecLiens(texteBrut).map((seg) => {
    if (!seg.href) return escapeAttr(seg.texte);
    const nouvelOnglet = seg.href.startsWith('tel:') || seg.href.startsWith('mailto:') ? '' : ' target="_blank" rel="noopener"';
    return `<a href="${escapeAttr(seg.href)}"${nouvelOnglet}>${escapeAttr(seg.texte)}</a>`;
  }).join('');
}

// Même détection pour du HTML riche (article, bulletin, compte-rendu...) : on marche sur les
// noeuds texte du DOM pour ne pas casser le HTML existant (gras, liens déjà posés...) et on
// ignore le texte déjà à l'intérieur d'un <a> pour ne jamais imbriquer deux liens.
function linkifierHtmlRiche(html) {
  if (!html) return html;
  const conteneur = document.createElement('div');
  conteneur.innerHTML = html;
  const walker = document.createTreeWalker(conteneur, NodeFilter.SHOW_TEXT, {
    acceptNode: (noeud) => (noeud.parentElement?.closest('a') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const noeudsTexte = [];
  let noeud;
  while ((noeud = walker.nextNode())) noeudsTexte.push(noeud);

  noeudsTexte.forEach((n) => {
    const segments = segmenterTexteAvecLiens(n.textContent);
    if (!segments.some((seg) => seg.href)) return;
    const fragment = document.createDocumentFragment();
    segments.forEach((seg) => {
      if (seg.href) {
        const a = document.createElement('a');
        a.href = seg.href;
        a.textContent = seg.texte;
        if (!seg.href.startsWith('tel:') && !seg.href.startsWith('mailto:')) {
          a.target = '_blank';
          a.rel = 'noopener';
        }
        fragment.appendChild(a);
      } else {
        fragment.appendChild(document.createTextNode(seg.texte));
      }
    });
    n.replaceWith(fragment);
  });

  return conteneur.innerHTML;
}

// legende : texte affiché sous la photo (sa description) ; texteAlternatif : ce que lit le lecteur
// d'écran quand il n'y a pas de description (« Photo jointe à : <titre> », accessibilité lot 3).
function ouvrirLightbox(url, filtreCss = '', legende = '', texteAlternatif = '') {
  const nom = legende || texteAlternatif;
  const overlay = document.createElement('div');
  overlay.className = 'lightbox-overlay';
  // Fenêtre au sens du lecteur d'écran : Échap la ferme et le focus revient d'où l'on venait
  // (voir « Accessibilité » en bas de ce fichier).
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', nom || 'Image agrandie');
  overlay.tabIndex = -1;
  // Bouton « Fermer » visible (audit RGAA lot 6) : sans lui, la fenêtre n'avait aucun élément où
  // poser le focus ; NVDA gardait alors Échap pour lui-même et la photo restait ouverte.
  overlay.innerHTML = `
    <button type="button" class="lightbox-fermer" aria-label="Fermer la photo">✕</button>
    <img src="${url}" class="lightbox-image" alt="${escapeAttr(nom)}" style="filter:${filtreCss};">
    ${legende ? `<div class="lightbox-legende" aria-hidden="true">${escapeAttr(legende)}</div>` : ''}
  `;
  const ouvreur = document.activeElement;
  overlay.fermerDialogue = () => { overlay.remove(); rendreFocus(ouvreur); };
  overlay.addEventListener('click', overlay.fermerDialogue);
  document.body.appendChild(overlay);
  overlay.querySelector('.lightbox-fermer').focus();
}

// Composant sondage réutilisé par Actualités et Thermomètre : carte avec volet dépliable
// et options sous forme de barres cliquables (remplacement du radio/checkbox + jauge empilés).
const sondagesOuvertsMemoire = new Set();

function renderSondageJoli({ id, question, choix, totalVotes, mesVotes, multiChoix, onVoter }) {
  const wrap = document.createElement('div');
  wrap.className = 'carte-sondage-jolie';

  wrap.innerHTML = `
    <button type="button" class="sondage-entete">
      <span class="sondage-question-jolie">🗳️ ${escapeAttr(question)}</span>
      <span class="sondage-meta">${totalVotes} vote(s)${multiChoix ? ' · plusieurs réponses' : ''} <span class="chevron">▼</span></span>
    </button>
    <div class="sondage-options-volet"></div>
  `;

  const boutonEntete = wrap.querySelector('.sondage-entete');
  const zoneOptions = wrap.querySelector('.sondage-options-volet');

  // Un seul envoi à la fois : un 2e toucher rapide partirait avec des choix périmés.
  let envoiEnCours = false;
  function rendreOptions() {
    zoneOptions.innerHTML = '';
    choix.forEach((c) => {
      const pct = totalVotes ? Math.round((c.total / totalVotes) * 100) : 0;
      const choisi = mesVotes.includes(c.id);
      const barre = document.createElement('button');
      barre.type = 'button';
      barre.className = `option-sondage-barre ${choisi ? 'choisi' : ''}`;
      barre.innerHTML = `
        <div class="option-sondage-remplissage" style="width:${pct}%"></div>
        <span class="option-sondage-label">${choisi ? '✓ ' : ''}${escapeAttr(c.label)}</span>
        <span class="option-sondage-pct">${pct}%</span>
      `;
      barre.addEventListener('click', async () => {
        const nouveauxVotes = multiChoix
          ? (choisi ? mesVotes.filter((v) => v !== c.id) : [...mesVotes, c.id])
          : [c.id];
        if (!nouveauxVotes.length || envoiEnCours) return;
        sondagesOuvertsMemoire.add(id); // on vient d'interagir : rester ouvert au rechargement
        envoiEnCours = true;
        wrap.classList.add('sondage-envoi');
        try { await onVoter(nouveauxVotes); } finally {
          envoiEnCours = false;
          wrap.classList.remove('sondage-envoi');
        }
      });
      zoneOptions.appendChild(barre);
    });
  }
  rendreOptions();

  boutonEntete.addEventListener('click', () => {
    const ouvert = zoneOptions.classList.toggle('ouvert');
    boutonEntete.querySelector('.chevron').textContent = ouvert ? '▲' : '▼';
    if (ouvert) sondagesOuvertsMemoire.add(id); else sondagesOuvertsMemoire.delete(id);
  });

  // Ouvert par défaut : pas encore voté, OU déjà ouvert avant le dernier rechargement.
  if (!mesVotes.length || sondagesOuvertsMemoire.has(id)) {
    zoneOptions.classList.add('ouvert');
    boutonEntete.querySelector('.chevron').textContent = '▲';
  }

  return wrap;
}
// ── Célébration XP / badges ──
// Traite la réponse d'une action (xp_gagne, nouveaux_badges) et déclenche les animations.
function traiterRecompense(data) {
  if (!data) return;
  if (data.xp_gagne) afficherToastXp(data.xp_gagne);
  // La montée de niveau est le grand moment : on la joue en plein écran. Les éventuels badges
  // débloqués s'enchaînent après (leur file d'attente les affiche à la fermeture).
  if (data.monte_de_niveau) celebrerMonteeNiveau(data.niveau);
  if (data.nouveaux_badges && data.nouveaux_badges.length) {
    data.nouveaux_badges.forEach((cle) => mettreEnFileBadge(cle));
  }
  // Badges de parcours (fin d'une chasse ou d'une balade) : voir badges-parcours.js.
  if (data.badges_parcours?.length && typeof celebrerBadgesParcours === 'function') celebrerBadgesParcours(data.badges_parcours);
}

function afficherToastXp(montant) {
  const toast = document.createElement('div');
  toast.className = 'toast-xp';
  toast.textContent = `+${montant} XP`;
  annoncer(`${montant} points d’expérience gagnés`);
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('visible'));
  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 400);
  }, 1700);
}

let fileCelebrationsBadges = [];
let celebrationBadgeEnCours = false;

function mettreEnFileBadge(cleBadge) {
  fileCelebrationsBadges.push(cleBadge);
  traiterFileCelebrationsBadges();
}

function traiterFileCelebrationsBadges() {
  if (celebrationBadgeEnCours || !fileCelebrationsBadges.length) return;
  celebrationBadgeEnCours = true;
  const cle = fileCelebrationsBadges.shift();
  const badge = (typeof LABELS_BADGES !== 'undefined' && LABELS_BADGES[cle]) || { nom: cle, icone: '🏅', description: '' };

  const overlay = document.createElement('div');
  overlay.className = 'overlay-badge-debloque';
  overlay.innerHTML = `
    <div class="confettis"></div>
    <div class="carte-badge-debloque">
      <div class="icone-badge-geant">${badge.icone}</div>
      <div class="titre-badge-debloque">Badge débloqué !</div>
      <div class="nom-badge-debloque">${escapeAttr(badge.nom)}</div>
      <div class="description-badge-debloque">${escapeAttr(badge.description)}</div>
      <button class="btn-fermer-badge">Super !</button>
    </div>
  `;
  const couleurs = ['#2C5F6E', '#E2C97E', '#5C7A4E', '#C0392B'];
  const zoneConfettis = overlay.querySelector('.confettis');
  for (let i = 0; i < 26; i++) {
    const confetti = document.createElement('span');
    confetti.className = 'confetti';
    confetti.style.left = `${Math.random() * 100}%`;
    confetti.style.animationDelay = `${Math.random() * 0.4}s`;
    confetti.style.background = couleurs[i % couleurs.length];
    zoneConfettis.appendChild(confetti);
  }

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));

  const fermer = () => {
    overlay.classList.remove('visible');
    setTimeout(() => {
      overlay.remove();
      celebrationBadgeEnCours = false;
      traiterFileCelebrationsBadges();
    }, 300);
  };
  overlay.querySelector('.btn-fermer-badge').addEventListener('click', fermer);
  declarerDialogue(overlay, `Badge débloqué : ${badge.nom}`, fermer);
}

// ── Célébration du parrainage (migration 127) : un proche invité vient de valider son 3e jour.
// Plein écran, compteur d'XP qui défile, palier atteint, jauge vers le palier suivant et bouton
// « Inviter encore » ; les badges de palier s'enchaînent ensuite (file des badges). Les paliers
// viennent de profil.js (PALIERS_PARRAINAGE), toujours chargé avec l'appli.
function celebrerParrainage(c) {
  if (!c || !c.nouveaux) return;
  const paliers = typeof PALIERS_PARRAINAGE !== 'undefined' ? PALIERS_PARRAINAGE : [];
  const prochain = paliers.find((p) => p.n > c.total) || null;
  const precedent = [...paliers].reverse().find((p) => p.n <= c.total)?.n ?? 0;
  const pct = prochain ? Math.round(((c.total - precedent) / (prochain.n - precedent)) * 100) : 100;
  const libelle = (cle) => (typeof LABELS_BADGES !== 'undefined' && LABELS_BADGES[cle]) || { nom: cle, icone: '🏅' };
  const dernierPalier = c.paliers?.[c.paliers.length - 1];
  const overlay = document.createElement('div');
  overlay.className = 'overlay-parrainage';
  overlay.innerHTML = `
    <div class="confettis"></div>
    <div class="carte-parrainage">
      <div class="halo-parrainage"><span>🤝</span></div>
      <div class="titre-parrainage">${c.nouveaux > 1 ? `${c.nouveaux} proches vous ont rejoint !` : 'Un proche vous a rejoint !'}</div>
      <div class="sous-titre-parrainage">Grâce à vous, Plateforme-Agora grandit 💚</div>
      ${c.xp ? `<div class="xp-parrainage">+<span class="compteur-xp-parrainage">0</span> XP</div>` : ''}
      ${dernierPalier ? `<div class="palier-atteint-parrainage">🎁 Palier ${dernierPalier.n} atteint : ${libelle(dernierPalier.badge).icone} ${escapeAttr(libelle(dernierPalier.badge).nom)} · +${dernierPalier.bonus} XP bonus</div>` : ''}
      <div class="total-parrainage"><b>${c.total}</b> proche${c.total > 1 ? 's' : ''} inscrit${c.total > 1 ? 's' : ''} grâce à vous</div>
      ${prochain ? `<div class="jauge-celebration-parrainage"><div class="barre-badge"><i style="width:0%" data-pct="${pct}"></i></div>
        <small>Encore ${prochain.n - c.total} pour ${libelle(prochain.badge).icone} ${escapeAttr(libelle(prochain.badge).nom)} : +${prochain.bonus} XP bonus</small></div>` : ''}
      <button type="button" class="btn-inviter-encore">📤 Inviter encore un proche</button>
      <button type="button" class="btn-fermer-parrainage">Continuer</button>
    </div>`;
  const couleurs = ['#2C5F6E', '#E2C97E', '#5C7A4E', '#C0392B', '#d98a1c'];
  const zone = overlay.querySelector('.confettis');
  for (let i = 0; i < 44; i++) {
    const confetti = document.createElement('span');
    confetti.className = 'confetti';
    confetti.style.left = `${Math.random() * 100}%`;
    confetti.style.animationDelay = `${Math.random() * 0.8}s`;
    confetti.style.background = couleurs[i % couleurs.length];
    zone.appendChild(confetti);
  }
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));

  // Compteur d'XP qui défile, puis la jauge qui se remplit.
  const compteur = overlay.querySelector('.compteur-xp-parrainage');
  if (compteur) {
    const debut = performance.now();
    const duree = 1200;
    const pas = (t) => {
      const k = Math.min(1, (t - debut) / duree);
      compteur.textContent = String(Math.round(c.xp * (1 - Math.pow(1 - k, 3))));
      if (k < 1) requestAnimationFrame(pas);
    };
    setTimeout(() => requestAnimationFrame(pas), 450);
  }
  const jauge = overlay.querySelector('.jauge-celebration-parrainage i');
  if (jauge) setTimeout(() => { jauge.style.width = `${jauge.dataset.pct}%`; }, 1500);

  const fermer = () => {
    overlay.classList.remove('visible');
    setTimeout(() => {
      overlay.remove();
      (c.paliers || []).forEach((p) => mettreEnFileBadge(p.badge));
    }, 300);
  };
  overlay.querySelector('.btn-fermer-parrainage').addEventListener('click', fermer);
  declarerDialogue(overlay, c.nouveaux > 1 ? `${c.nouveaux} proches vous ont rejoint` : 'Un proche vous a rejoint', fermer);
  overlay.querySelector('.btn-inviter-encore').addEventListener('click', () => {
    fermer();
    if (typeof partagerLienInvitation === 'function') partagerLienInvitation();
  });
}

// ── Célébration de montée de niveau : fusée qui décolle → explosion → feux d'artifice →
// le nouveau niveau qui jaillit, rayons dorés tournants et pluie de confettis. Full écran,
// pensé pour "en mettre plein la vue". Tout en CSS/JS vanilla, aucune dépendance. ──
// Petite animation de série de connexion, affichée une fois par jour à la première ouverture
// (bien plus légère que la montée de niveau : la série avance tous les jours).
function celebrerStreakConnexion(streak) {
  const n = Number(streak) || 1;
  const popup = document.createElement('div');
  popup.className = 'popup-streak';
  popup.innerHTML = `
    <div class="popup-streak-carte">
      <div class="popup-streak-flamme">🔥</div>
      <div class="popup-streak-nombre">${n}</div>
      <div class="popup-streak-label">jour${n > 1 ? 's' : ''} d'affilée</div>
      <div class="popup-streak-xp">+5 XP · à demain !</div>
    </div>
  `;
  document.body.appendChild(popup);
  const fermer = () => { popup.classList.remove('visible'); setTimeout(() => popup.remove(), 400); };
  requestAnimationFrame(() => popup.classList.add('visible'));
  popup.addEventListener('click', fermer);
  setTimeout(fermer, 2600);
}

function celebrerMonteeNiveau(niveau) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay-niveau';
  overlay.innerHTML = `
    <div class="etoiles-niveau"></div>
    <div class="fusee-niveau">🚀</div>
    <div class="onde-choc"></div>
    <div class="feux-niveau"></div>
    <div class="contenu-niveau">
      <div class="rayons-niveau"></div>
      <div class="cercle-niveau"><span class="chiffre-niveau">${niveau}</span></div>
      <div class="label-niveau">Niveau atteint</div>
      <div class="titre-niveau">NIVEAU ${niveau} !</div>
      <div class="sous-titre-niveau">Bravo, tu montes en grade 🎉</div>
      <button type="button" class="btn-fermer-niveau">Continuer</button>
    </div>
    <div class="confettis confettis-niveau"></div>
  `;
  document.body.appendChild(overlay);

  // Champ d'étoiles scintillantes en fond.
  const zoneEtoiles = overlay.querySelector('.etoiles-niveau');
  for (let i = 0; i < 34; i++) {
    const e = document.createElement('span');
    e.className = 'etoile';
    e.style.left = `${Math.random() * 100}%`;
    e.style.top = `${Math.random() * 100}%`;
    e.style.animationDelay = `${Math.random() * 2}s`;
    e.style.transform = `scale(${0.4 + Math.random()})`;
    zoneEtoiles.appendChild(e);
  }

  // Feux d'artifice : plusieurs explosions de particules, décalées dans le temps et l'espace,
  // déclenchées à l'instant où la fusée atteint le sommet.
  const couleurs = ['#E2C97E', '#2C5F6E', '#5C7A4E', '#C0392B', '#ffffff', '#4FA3B8'];
  const zoneFeux = overlay.querySelector('.feux-niveau');
  const lancerExplosion = (x, y, retardMs) => {
    for (let i = 0; i < 16; i++) {
      const p = document.createElement('span');
      p.className = 'particule-feu';
      const angle = (Math.PI * 2 * i) / 16 + Math.random() * 0.3;
      const dist = 70 + Math.random() * 70;
      p.style.left = `${x}%`;
      p.style.top = `${y}%`;
      p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      p.style.setProperty('--dy', `${Math.sin(angle) * dist}px`);
      p.style.background = couleurs[Math.floor(Math.random() * couleurs.length)];
      p.style.animationDelay = `${retardMs}ms`;
      zoneFeux.appendChild(p);
    }
  };
  [[50, 34, 950], [28, 26, 1250], [72, 30, 1450], [40, 20, 1700], [62, 42, 1900]]
    .forEach(([x, y, t]) => lancerExplosion(x, y, t));

  // Pluie de confettis (réutilise .confetti / @keyframes chute-confetti déjà en place).
  const zoneConfettis = overlay.querySelector('.confettis-niveau');
  for (let i = 0; i < 40; i++) {
    const c = document.createElement('span');
    c.className = 'confetti';
    c.style.left = `${Math.random() * 100}%`;
    c.style.animationDelay = `${1 + Math.random() * 1.2}s`;
    c.style.background = couleurs[i % couleurs.length];
    zoneConfettis.appendChild(c);
  }

  requestAnimationFrame(() => overlay.classList.add('visible'));

  const fermer = () => {
    overlay.classList.remove('visible');
    setTimeout(() => overlay.remove(), 350);
  };
  overlay.querySelector('.btn-fermer-niveau').addEventListener('click', fermer);
  declarerDialogue(overlay, `Niveau ${niveau} atteint`, fermer);
  // Sécurité : auto-fermeture au bout de 9s si l'utilisateur ne clique pas (ex. écran laissé de côté).
  setTimeout(() => { if (overlay.isConnected) fermer(); }, 9000);
}

// Réduit la charge R2/bande passante — utile notamment pour les photos prises au mobile.
function compresserImage(fichier, maxLargeur = 1600, qualite = 0.82) {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const ratio = Math.min(1, maxLargeur / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * ratio);
        canvas.height = Math.round(img.height * ratio);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Compression échouée'))), 'image/jpeg', qualite);
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    lecteur.onerror = reject;
    lecteur.readAsDataURL(fichier);
  });
}

// Convertit une date ISO en valeur pour <input type="datetime-local"> (heure locale) —
// réutilisé par les formulaires de sondage (Thermomètre, Actus).
function isoVersDatetimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const decalage = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - decalage).toISOString().slice(0, 16);
}

// Cherche une position GPS suffisamment précise avant de la retourner, réutilisé partout où
// une validation par proximité GPS existe (Énigme photo, Chasse au trésor). Un simple
// getCurrentPosition() peut retomber sur un premier point Wi-Fi/réseau très imprécis (parfois
// des centaines de mètres d'erreur — typiquement à l'intérieur d'un bâtiment ou près d'un mur
// épais) avant que la puce GPS n'ait eu le temps de s'affiner. watchPosition() laisse quelques
// secondes de chance au GPS de s'affiner ; on garde la MEILLEURE lecture vue, pas juste la
// première. callbackProgres(precisionMetres), optionnel, permet d'afficher un retour visuel
// pendant l'attente ("Précision : ±120 m…").
function obtenirPositionPrecise(callbackProgres, dureeMaxMs = 8000, precisionSuffisanteM = 25) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Géolocalisation indisponible')); return; }
    let meilleure = null;
    let watchId = null;
    let termine = false;
    const terminer = () => {
      if (termine) return;
      termine = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      if (meilleure) resolve(meilleure); else reject(new Error('Position indisponible'));
    };
    const minuteur = setTimeout(terminer, dureeMaxMs);
    watchId = navigator.geolocation.watchPosition((position) => {
      if (!meilleure || position.coords.accuracy < meilleure.coords.accuracy) meilleure = position;
      callbackProgres?.(position.coords.accuracy);
      if (position.coords.accuracy <= precisionSuffisanteM) {
        clearTimeout(minuteur);
        terminer();
      }
    }, () => { /* erreur ponctuelle ignorée : le minuteur ou une meilleure lecture suivante tranchera */ },
      { enableHighAccuracy: true, timeout: dureeMaxMs, maximumAge: 0 });
  });
}

// Scanner QR générique (caméra), réutilisé par Chasse au trésor et Participation citoyenne.
// Utilise l'API native BarcodeDetector quand disponible (Chrome/Android), sinon bascule sur
// jsQR (frontend/js/vendor/jsQR.min.js, vendoré en local — voir CLAUDE.md) : Safari/iOS
// n'a jamais implémenté BarcodeDetector, et taper un code à la main n'est pas une option
// acceptable pour un scan en public. Message de repli seulement si aucune des deux méthodes
// n'est disponible (prévoir une saisie manuelle côté appelant dans ce cas).
async function demarrerScannerQr(zoneElementId, onCodeDetecte) {
  if ('BarcodeDetector' in window) return demarrerScannerNatif(zoneElementId, onCodeDetecte);
  if (typeof jsQR === 'function') return demarrerScannerJsQr(zoneElementId, onCodeDetecte);
  afficherToastMessage('Scanner non supporté sur ce navigateur, utilise la saisie manuelle ci-dessous.', 'erreur');
}

async function demarrerScannerNatif(zoneElementId, onCodeDetecte) {
  const flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  const video = document.createElement('video');
  video.srcObject = flux;
  video.autoplay = true;
  document.getElementById(zoneElementId).replaceChildren(video);

  const detecteur = new BarcodeDetector({ formats: ['qr_code'] });
  const intervalle = setInterval(async () => {
    try {
      const codes = await detecteur.detect(video);
      if (codes.length) {
        clearInterval(intervalle);
        flux.getTracks().forEach((t) => t.stop());
        await onCodeDetecte(codes[0].rawValue);
      }
    } catch { /* frame illisible, on continue */ }
  }, 500);
}

async function demarrerScannerJsQr(zoneElementId, onCodeDetecte) {
  const flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  const video = document.createElement('video');
  video.srcObject = flux;
  video.autoplay = true;
  video.muted = true;
  video.setAttribute('playsinline', ''); // indispensable sur iOS, sinon la vidéo passe en plein écran natif
  document.getElementById(zoneElementId).replaceChildren(video);
  await video.play().catch(() => {});

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const intervalle = setInterval(() => {
    if (video.readyState !== video.HAVE_ENOUGH_DATA) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const resultat = jsQR(image.data, image.width, image.height);
    if (resultat) {
      clearInterval(intervalle);
      flux.getTracks().forEach((t) => t.stop());
      onCodeDetecte(resultat.data);
    }
  }, 300);
}

// ── Modal réutilisable pour tous les formulaires de création/édition ──
// Remonte en feuille depuis le bas sur mobile, centrée sur desktop.
// Pile des modales ouvertes, couplée à l'historique du navigateur : chaque ouverture pousse
// une entrée d'historique, pour que le bouton retour physique (Android) ferme la modale au
// lieu de quitter la PWA installée — sans ça, une app installée n'a rien à "consommer" et le
// retour sort direct de l'app. fermetureModaleProgrammatique évite que le history.back()
// qu'on déclenche nous-mêmes (fermeture via ✕/clic à côté/succès) ne redéclenche à tort la
// redirection vers l'onglet Accueil dans le popstate ci-dessous.
let pileModalesHistorique = [];

// Tant qu'une fenêtre est ouverte, la page derrière ne défile plus (2026-11-26) : quand le
// formulaire tient dans l'écran, le geste du doigt était transmis à la page du dessous.
function majVerrouDefilementModale() {
  document.documentElement.classList.toggle('modale-ouverte', pileModalesHistorique.length > 0);
}
// Un compteur, pas un oui/non (2026-12-15) : deux fenêtres fermées d'un coup par le code (fiche +
// fenêtre « trouver ») déclenchent deux history.back() ; avec un simple drapeau, le 2e retour
// fermait la fenêtre suivante ou renvoyait vers l'Accueil.
let fermetureModaleProgrammatique = 0;

// Petits textes citoyen éditables depuis le backoffice sans déploiement (popup module verrouillé
// dans navigation.js, checklist de démarrage dans dashboard.js — voir worker/src/backoffice/
// contenu-texte.ts). Requête lancée une seule fois (mémoïsée) dès le chargement du script, en
// fetch() simple plutôt qu'appelApi() : endpoint public sans cookie/refresh, et api.js n'est pas
// encore chargé à ce stade (voir l'ordre des <script> dans index.html). Échec réseau => objet
// vide, chaque appelant garde son propre texte de repli.
let promesseContenuTexteCitoyen = null;
function chargerContenuTexteCitoyen() {
  if (!promesseContenuTexteCitoyen) {
    promesseContenuTexteCitoyen = fetch(`${window.API_BASE}/backoffice/contenu-texte`)
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return promesseContenuTexteCitoyen;
}
chargerContenuTexteCitoyen();

let compteurTitresModale = 0;
function ouvrirModaleFormulaire(titre, contenuHtml) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay-modale-formulaire';
  const idTitre = `titre-modale-${++compteurTitresModale}`;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', idTitre);
  overlay.innerHTML = `
    <div class="carte-modale-formulaire">
      <div class="entete-modale-formulaire">
        <h3 id="${idTitre}" tabindex="-1">${titre}</h3>
        <button type="button" class="btn-fermer-modale" aria-label="Fermer">✕</button>
      </div>
      <div class="corps-modale-formulaire">${contenuHtml}</div>
    </div>
  `;
  // Le focus va sur le titre (pas sur le 1er champ : le clavier du téléphone s'ouvrirait tout
  // seul) et revient au bouton d'origine à la fermeture. Échap ferme (voir « Accessibilité »).
  overlay.ouvreur = document.activeElement;
  overlay.fermerDialogue = () => demanderFermetureModale(overlay);
  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('visible'));
  overlay.querySelector(`#${idTitre}`).focus({ preventScroll: true });
  history.pushState({ agoraModale: true }, '');
  pileModalesHistorique.push(overlay);
  majVerrouDefilementModale();

  // Seule la croix ✕ ferme la fenêtre (demande de Léandre, 2026-11-05) : un clic sur le fond ne
  // fait rien. Avant, il demandait « Abandonner les informations saisies ? », y compris quand on
  // sélectionnait du texte et relâchait la souris hors de la fenêtre (compté comme un clic sur le
  // fond). Si des champs ont été saisis, la croix confirme avant de fermer ; la fermeture après un
  // envoi réussi passe par fermerModaleFormulaire() directement, donc sans confirmation.
  overlay.querySelector('.btn-fermer-modale').addEventListener('click', () => demanderFermetureModale(overlay));

  return overlay;
}

// Vrai si au moins un champ texte/zone de texte/fichier a été rempli (on ignore les <select>
// qui ont toujours une valeur par défaut, et les cases/radios, pour éviter les confirmations
// inutiles).
function modaleContientSaisie(overlay) {
  const champs = overlay.querySelectorAll(
    '.corps-modale-formulaire input:not([type=checkbox]):not([type=radio]):not([type=hidden]), .corps-modale-formulaire textarea',
  );
  return [...champs].some((c) => (c.type === 'file' ? c.files && c.files.length > 0 : c.value && c.value.trim() !== ''));
}

function demanderFermetureModale(overlay) {
  if (modaleContientSaisie(overlay) && !confirm('Abandonner les informations saisies ?')) return;
  fermerModaleFormulaire(overlay);
}

function fermerModaleFormulaire(overlay) {
  overlay.classList.remove('visible');
  setTimeout(() => overlay.remove(), 250);
  rendreFocus(overlay.ouvreur);
  const i = pileModalesHistorique.indexOf(overlay);
  if (i !== -1) {
    pileModalesHistorique.splice(i, 1);
    majVerrouDefilementModale();
    // Fermeture "depuis l'app" (✕ ou succès du formulaire) : on consomme
    // nous-mêmes l'entrée d'historique posée à l'ouverture (sauf si popstate l'a déjà fait).
    if (history.state?.agoraModale) {
      fermetureModaleProgrammatique += 1;
      history.back();
    }
  }
}

// Bouton retour du téléphone : ferme la modale la plus récente s'il y en a une ; sinon,
// s'il on n'est pas sur l'onglet Accueil, y revenir plutôt que quitter l'app. Si on est déjà
// sur Accueil sans rien d'ouvert, on ne fait rien : le comportement par défaut (quitter l'app)
// s'applique, comme sur une app native.
window.addEventListener('popstate', () => {
  if (fermetureModaleProgrammatique > 0) { fermetureModaleProgrammatique -= 1; return; }
  if (pileModalesHistorique.length) {
    const overlay = pileModalesHistorique[pileModalesHistorique.length - 1];
    // Fenêtre déjà remplie : le retour du téléphone ne doit pas effacer le travail en silence.
    // Si la personne annule, on repose l'entrée d'historique consommée et la fenêtre reste ouverte.
    if (overlay.classList.contains('overlay-modale-formulaire') && modaleContientSaisie(overlay)
        && !confirm('Abandonner les informations saisies ?')) {
      history.pushState({ agoraModale: true }, '');
      return;
    }
    pileModalesHistorique.pop();
    majVerrouDefilementModale();
    overlay.classList.remove('visible');
    setTimeout(() => overlay.remove(), 250);
    rendreFocus(overlay.ouvreur);
    return;
  }
  const ongletActif = document.querySelector('.barre-onglets button.active, .sidebar-nav button.active')?.dataset.onglet;
  if (ongletActif && ongletActif !== 'accueil' && typeof activerOnglet === 'function') {
    activerOnglet('accueil');
  }
});

// Suppression (audit RGAA lot 6, critère 7.5) : le succès est annoncé au lecteur d'écran et montré
// à l'écran, un échec est expliqué. Avant, la plupart des suppressions rechargeaient la liste en
// silence : rien n'était lu, et un refus du serveur passait inaperçu. Renvoie true si c'est fait.
async function supprimerAvecMessage(url, messageSucces, messageEchec = 'Suppression impossible. Réessayez.') {
  const res = await appelApi(url, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    afficherToastMessage(texteErreur(data, messageEchec), 'erreur');
    return false;
  }
  afficherToastMessage(messageSucces, 'succes');
  return true;
}

// Toast de message générique (succès/erreur/info) — plus élégant qu'un alert() natif du navigateur.
function afficherToastMessage(texte, type = 'info') {
  // Une erreur du Worker passée telle quelle (objet de validation) s'affichait « [object Object] ».
  if (typeof texte !== 'string') texte = texteErreur(texte);
  const toast = document.createElement('div');
  toast.className = `toast-message toast-${type}`;
  toast.textContent = texte;
  annoncer(texte, type === 'erreur');
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('visible'));
  // Une erreur reste plus longtemps : il faut le temps de la lire (RGAA 13.1).
  setTimeout(() => {
    toast.classList.remove('visible');
    setTimeout(() => toast.remove(), 400);
  }, type === 'erreur' ? 7000 : 2600);
}

// ── QR à afficher sur place / à imprimer (présences citoyennes, étapes de chasse) ──
// Ouvert DANS l'appli via appelApi, jamais par un lien direct dans un nouvel onglet : un lien
// direct n'a pas le rafraîchissement automatique de session (jeton de 15 min) et répondait
// « Non authentifié » si l'appli était restée inactive ; sur iPhone en appli installée, le nouvel
// onglet s'ouvrait en plus dans Safari, sans la session de l'appli (bug vécu le 2026-11-21).
// Tout bouton portant data-qr-page="/<slug>/.../qr-page" l'ouvre (délégation globale).
document.addEventListener('click', (e) => {
  const bouton = e.target.closest('[data-qr-page]');
  if (bouton) ouvrirQrPleinEcran(bouton.dataset.qrPage, bouton);
});

async function ouvrirQrPleinEcran(chemin, bouton) {
  if (bouton) bouton.disabled = true;
  let html;
  try {
    const res = await appelApi(chemin);
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      afficherToastMessage(d.erreur || 'Impossible d’afficher le QR code.', 'erreur');
      return;
    }
    html = await res.text();
  } catch {
    afficherToastMessage('Impossible d’afficher le QR code (connexion ?).', 'erreur');
    return;
  } finally {
    if (bouton) bouton.disabled = false;
  }

  // Page générée par notre propre Worker (titre déjà échappé côté serveur, SVG du générateur maison).
  const page = new DOMParser().parseFromString(html, 'text/html');
  const overlay = document.createElement('div');
  overlay.className = 'overlay-qr-plein-ecran';
  overlay.innerHTML = `<div class="contenu-qr-plein-ecran">${page.body.innerHTML}</div>
    <div class="actions-qr-plein-ecran">
      <button type="button" data-action="imprimer">🖨️ Imprimer</button>
      <button type="button" data-action="fermer">Fermer</button>
    </div>`;
  document.body.appendChild(overlay);

  // Écran allumé tant que le QR est affiché (Wake Lock : absent sur certains navigateurs, sans gravité).
  let verrouEcran = null;
  if (typeof navigator.wakeLock?.request === 'function') {
    navigator.wakeLock.request('screen').then((v) => { verrouEcran = v; }).catch(() => {});
  }
  const fermer = () => { verrouEcran?.release().catch(() => {}); overlay.remove(); };
  overlay.querySelector('[data-action="fermer"]').addEventListener('click', fermer);
  declarerDialogue(overlay, 'QR code en plein écran', fermer);
  overlay.querySelector('[data-action="imprimer"]').addEventListener('click', () => {
    // Impression de la page seule (sans l'appli autour) via une iframe invisible.
    const cadre = document.createElement('iframe');
    cadre.style.cssText = 'position:fixed;width:0;height:0;border:0;';
    cadre.srcdoc = html;
    cadre.onload = () => { cadre.contentWindow.print(); setTimeout(() => cadre.remove(), 60000); };
    document.body.appendChild(cadre);
  });
}

// ── Accessibilité (lot 1, 2026-12-15, maquette validée par Léandre) ──
// Règles du RGAA appliquées à toute l'appli d'un coup, plutôt qu'écran par écran. La page
// /<commune>/accessibilite (accessibilite.html) liste ce qui reste à corriger.

// Messages lus à voix haute par le lecteur d'écran (VoiceOver, TalkBack, NVDA) : une zone invisible
// qui existe AVANT d'être remplie (une zone créée en même temps que son texte n'est pas toujours
// annoncée). « assertive » coupe la parole pour une erreur ; « polite » attend la fin de la phrase.
function zoneAnnonce(urgent) {
  const id = urgent ? 'annonce-urgente' : 'annonce-polie';
  let zone = document.getElementById(id);
  if (!zone) {
    zone = document.createElement('div');
    zone.id = id;
    zone.className = 'visuellement-cache';
    zone.setAttribute('aria-live', urgent ? 'assertive' : 'polite');
    zone.setAttribute('aria-atomic', 'true');
    document.body.appendChild(zone);
  }
  return zone;
}
zoneAnnonce(false);
zoneAnnonce(true);
function annoncer(texte, urgent = false) {
  const zone = zoneAnnonce(urgent);
  zone.textContent = '';
  // Petit délai : deux fois le même message de suite serait sinon ignoré.
  setTimeout(() => { zone.textContent = texte; }, 120);
}

function rendreFocus(element) {
  if (element && element.isConnected && typeof element.focus === 'function') element.focus({ preventScroll: true });
}

// Fenêtre construite à la main (célébration, quiz, QR, diplôme…) : la déclare comme fenêtre au lecteur
// d'écran (role=dialog + aria-modal + nom), y met le focus et le rend à l'ouvreur dès qu'elle quitte la
// page, quel que soit le chemin de fermeture. Échap et la boucle de Tab passent par le gestionnaire
// ci-dessous (dialogueAuPremierPlan). Sans « fermer » : fenêtre qu'on ne quitte qu'en répondant (accord
// CGU de la mairie), Échap n'y fait rien. À appeler APRÈS document.body.appendChild(overlay).
// (RGAA 7.1 et 12.8, 2026-12-16 : ces fenêtres n'étaient ni annoncées ni fermables au clavier.)
function declarerDialogue(overlay, nom, fermer) {
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', nom);
  overlay.tabIndex = -1;
  const ouvreur = document.activeElement;
  if (fermer) overlay.fermerDialogue = fermer;
  const observateur = new MutationObserver(() => {
    if (overlay.isConnected) return;
    observateur.disconnect();
    rendreFocus(ouvreur);
  });
  observateur.observe(overlay.parentNode || document.body, { childList: true });
  overlay.focus({ preventScroll: true });
}

// Fenêtres (tout élément aria-modal="true" visible) : Échap ferme celle du dessus ; Tab reste dedans
// au lieu de partir dans la page cachée derrière. Une fenêtre se ferme par sa fonction
// fermerDialogue() si elle en a une, sinon par son bouton « Fermer ».
function dialogueAuPremierPlan() {
  const ouverts = [...document.querySelectorAll('[aria-modal="true"]')]
    .filter((el) => !el.closest('[hidden]') && el.getClientRects().length > 0);
  return ouverts[ouverts.length - 1] || null;
}
const SELECTEUR_FOCALISABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' && e.key !== 'Tab') return;
  const dialogue = dialogueAuPremierPlan();
  if (!dialogue) return;
  if (e.key === 'Escape') {
    if (typeof dialogue.fermerDialogue === 'function') dialogue.fermerDialogue();
    else dialogue.querySelector('[aria-label="Fermer"], [data-action="fermer"]')?.click();
    return;
  }
  const elements = [...dialogue.querySelectorAll(SELECTEUR_FOCALISABLE)].filter((el) => el.getClientRects().length > 0);
  if (!elements.length) { e.preventDefault(); return; }
  const premier = elements[0];
  const dernier = elements[elements.length - 1];
  const actif = document.activeElement;
  if (!dialogue.contains(actif)) { e.preventDefault(); premier.focus(); }
  else if (e.shiftKey && (actif === premier || !elements.includes(actif))) { e.preventDefault(); dernier.focus(); }
  else if (!e.shiftKey && actif === dernier) { e.preventDefault(); premier.focus(); }
});

// Emojis décoratifs : « 🗄️ Archives » était lu « classeur, Archives », « 🚨 ALERTES » lu « gyrophare,
// ALERTES ». Dans les éléments d'interface (boutons, liens, titres, onglets, étiquettes…), un emoji
// placé avant ou après un libellé est rendu muet : seul compte le mot. Un emoji qui est le SEUL nom
// d'un bouton n'est jamais touché (il lui faut alors un aria-label). Le texte libre des habitants
// (messages, articles) n'est pas concerné : il n'est pas dans ces éléments.
const ELEMENTS_INTERFACE = 'button, a, summary, h1, h2, h3, h4, label, legend, th, .ic, [class*="titre"], [class*="label"], [class*="entete"]';
const PORTEURS_DE_NOM = 'button, a, summary, label, legend, h1, h2, h3, h4, th, li';
const REGEX_LETTRE = /[0-9A-Za-zÀ-ÿ]/;
let REGEX_EMOJI_SEUL = null, REGEX_EMOJI_DEBUT = null, REGEX_EMOJI_FIN = null;
try {
  // Construit à l'exécution (jamais en littéral) : un navigateur trop ancien pour \p{…} lèverait
  // sinon une erreur de syntaxe qui empêcherait tout ce fichier de se charger.
  const emoji = '(?:\\p{Extended_Pictographic}|\\p{Regional_Indicator})(?:\\uFE0F|\\u200D|\\p{Extended_Pictographic}|\\p{Emoji_Modifier}|\\p{Regional_Indicator})*';
  const suite = `${emoji}(?:\\s*${emoji})*`;
  REGEX_EMOJI_SEUL = new RegExp(`^\\s*(${suite})\\s*$`, 'u');
  REGEX_EMOJI_DEBUT = new RegExp(`^(\\s*)(${suite})(\\s+)`, 'u');
  REGEX_EMOJI_FIN = new RegExp(`(\\S)(\\s+)(${suite})\\s*$`, 'u');
} catch { REGEX_EMOJI_SEUL = null; /* les emojis restent lus, rien ne casse */ }

// Isole noeud[index, index + longueur] dans un <span aria-hidden="true"> ; renvoie le texte qui suit.
function envelopperMuet(noeud, index, longueur) {
  const emoji = noeud.splitText(index);
  const suite = emoji.splitText(longueur);
  const span = document.createElement('span');
  span.setAttribute('aria-hidden', 'true');
  emoji.parentNode.replaceChild(span, emoji);
  span.appendChild(emoji);
  return suite;
}
function masquerEmojiNoeud(noeud) {
  const parent = noeud.parentElement;
  if (!parent || parent.closest('[aria-hidden="true"], input, textarea, select, option, script, style, [contenteditable="true"], .zone-edition')) return;
  if (!parent.closest(ELEMENTS_INTERFACE)) return;
  const texte = noeud.nodeValue || '';
  let m = texte.match(REGEX_EMOJI_SEUL);
  if (m) {
    // <span class="ic">🏠</span><span>Accueil</span> : muet seulement si un autre nom existe à côté.
    const porteur = parent.closest(PORTEURS_DE_NOM) || parent.parentElement;
    if (porteur && REGEX_LETTRE.test(porteur.textContent)) envelopperMuet(noeud, texte.indexOf(m[1]), m[1].length);
    return;
  }
  m = texte.match(REGEX_EMOJI_DEBUT);
  if (m && REGEX_LETTRE.test(texte.slice(m[0].length))) {
    masquerEmojiNoeud(envelopperMuet(noeud, m[1].length, m[2].length));
    return;
  }
  m = texte.match(REGEX_EMOJI_FIN);
  if (m && REGEX_LETTRE.test(texte.slice(0, m.index + 1))) {
    envelopperMuet(noeud, m.index + m[1].length + m[2].length, m[3].length);
  }
}
function masquerEmojisDecoratifs(racine) {
  if (!REGEX_EMOJI_SEUL || !racine || !racine.isConnected) return;
  if (racine.nodeType === Node.TEXT_NODE) { masquerEmojiNoeud(racine); return; }
  if (racine.nodeType !== Node.ELEMENT_NODE) return;
  const parcours = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
  const noeuds = [];
  while (parcours.nextNode()) noeuds.push(parcours.currentNode);
  noeuds.forEach((n) => { if (n.isConnected) masquerEmojiNoeud(n); });
}
// ── Accessibilité (lot 2, 2026-12-15) : formulaires ──
// Chaque champ doit avoir un nom lu par le lecteur d'écran (RGAA 11.1). Dans l'appli, l'étiquette
// est presque toujours un <label> placé juste avant le champ, sans lien avec lui : on fait le lien
// (for/id, un clic sur l'étiquette place aussi le curseur dans le champ). Un champ sans étiquette
// prend pour nom son texte d'indication (placeholder), répété en infobulle (title) puisqu'il
// disparaît dès qu'on tape (RGAA 11.1.3) — sauf un exemple (« Ex. : … ») qui n'est pas un nom :
// ces champs-là sont nommés à la main dans le code.
const CHAMPS_SAISIE = 'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]), select, textarea';
let compteurChampsAuto = 0;
function idPourChamp(champ) {
  if (!champ.id) champ.id = `champ-auto-${++compteurChampsAuto}`;
  return champ.id;
}
function aUnNomAccessible(champ) {
  return (champ.labels && champ.labels.length > 0) || champ.hasAttribute('aria-label')
    || champ.hasAttribute('aria-labelledby') || !!champ.title;
}
function sansEmojiDebut(texte) {
  return REGEX_EMOJI_DEBUT ? texte.replace(REGEX_EMOJI_DEBUT, '') : texte;
}
function etiqueterChamp(champ) {
  if (aUnNomAccessible(champ) || champ.closest('[aria-hidden="true"]')) return;
  // L'étiquette la plus proche avant le champ, même séparée par un aperçu (image, document déjà
  // joint), tant qu'aucun autre champ ne s'intercale : elle ne peut alors décrire que celui-ci.
  for (let precedent = champ.previousElementSibling; precedent; precedent = precedent.previousElementSibling) {
    if (precedent.tagName === 'LABEL') {
      if (!precedent.htmlFor && !precedent.control) {
        precedent.htmlFor = idPourChamp(champ);
        return;
      }
      break;
    }
    if (precedent.matches(CHAMPS_SAISIE) || precedent.querySelector(CHAMPS_SAISIE)) break;
  }
  const indication = (champ.getAttribute('placeholder') || '').trim();
  if (indication && !/^ex(\.|emple)?\s*:/i.test(indication)) {
    const nom = sansEmojiDebut(indication);
    champ.setAttribute('aria-label', nom);
    champ.title = nom;
  }
}
function etiqueterChamps(racine) {
  if (!racine || racine.nodeType !== Node.ELEMENT_NODE || !racine.isConnected) return;
  if (racine.matches(CHAMPS_SAISIE)) etiqueterChamp(racine);
  racine.querySelectorAll(CHAMPS_SAISIE).forEach(etiqueterChamp);
}

// Nom d'un champ tel qu'on le lit à l'écran, pour un message d'erreur : « Titre », pas « titre_article ».
function nomDuChamp(champ) {
  const brut = champ.labels?.[0]?.textContent || champ.getAttribute('aria-label') || champ.getAttribute('placeholder') || '';
  return sansEmojiDebut(brut).replace(/\s*\((optionnel|facultatif)[^)]*\)/gi, '').replace(/\s*[:*]\s*$/, '').trim();
}
function libelleDepuisCle(cle) {
  const texte = String(cle).replace(/_/g, ' ').trim();
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}
// Le champ d'une clé renvoyée par le Worker (« titre », « date_debut ») dans la fenêtre ouverte :
// même nom, même id, ou id qui commence par la clé (« titre-article-modale »).
function champPourCle(cle, racine) {
  const tiret = String(cle).replace(/_/g, '-');
  const champs = [...racine.querySelectorAll(CHAMPS_SAISIE)].filter((c) => c.getClientRects().length > 0);
  return champs.find((c) => c.name === cle || c.id === cle || c.id === tiret)
    || champs.find((c) => c.id.startsWith(`${tiret}-`))
    || null;
}

// Erreur rattachée au champ (RGAA 11.10 et 11.11) : bordure rouge, message juste sous le champ,
// lu avec lui par le lecteur d'écran (aria-invalid + aria-describedby). S'efface dès qu'on corrige.
function effacerErreurChamp(champ) {
  const idMessage = `erreur-${champ.id}`;
  document.getElementById(idMessage)?.remove();
  champ.removeAttribute('aria-invalid');
  const reste = (champ.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== idMessage);
  if (reste.length) champ.setAttribute('aria-describedby', reste.join(' '));
  else champ.removeAttribute('aria-describedby');
}
function marquerChampEnErreur(champ, message) {
  const idMessage = `erreur-${idPourChamp(champ)}`;
  let zone = document.getElementById(idMessage);
  if (!zone) {
    zone = document.createElement('p');
    zone.id = idMessage;
    zone.className = 'erreur-champ';
    // Après l'étiquette englobante s'il y en a une (case à cocher), sinon juste après le champ.
    const ancre = champ.closest('label') || champ;
    ancre.insertAdjacentElement('afterend', zone);
  }
  zone.textContent = message.charAt(0).toUpperCase() + message.slice(1);
  champ.setAttribute('aria-invalid', 'true');
  const decrit = (champ.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  if (!decrit.includes(idMessage)) champ.setAttribute('aria-describedby', [...decrit, idMessage].join(' '));
  if (!champ.dataset.ecouteErreur) {
    champ.dataset.ecouteErreur = '1';
    const effacer = () => effacerErreurChamp(champ);
    champ.addEventListener('input', effacer);
    champ.addEventListener('change', effacer);
  }
}
// Pour une vérification faite dans l'appli avant l'envoi (« Le titre est obligatoire ») : marque le
// champ, y place le curseur et annonce le message.
function signalerChampInvalide(champ, message) {
  if (!champ) { afficherToastMessage(message, 'erreur'); return; }
  marquerChampEnErreur(champ, message);
  champ.focus();
  annoncer(message, true);
}

// Le Worker renvoie une erreur sous forme de texte, ou (validation Zod) d'un objet
// { formErrors: [...], fieldErrors: { titre: ['String must contain at least 3 character(s)'] } }
// que l'appli affichait tel quel en JSON. texteErreur() en fait une phrase en français
// (« Titre : au moins 3 caractères ») et marque les champs concernés de la fenêtre ouverte.
// Accepte la réponse entière ({ erreur: … }) ou l'erreur seule.
const TRADUCTIONS_ZOD = [
  [/^Required$/i, () => 'obligatoire'],
  [/^String must contain at least (\d+) character/i, (n) => (n === '1' ? 'obligatoire' : `au moins ${n} caractères`)],
  [/^String must contain at most (\d+) character/i, (n) => `${n} caractères au maximum`],
  [/^String must contain exactly (\d+) character/i, (n) => `exactement ${n} caractères`],
  [/^Invalid email/i, () => 'adresse email invalide'],
  [/^Invalid url/i, () => 'adresse web invalide (elle doit commencer par https://)'],
  [/^Invalid uuid/i, () => 'identifiant invalide'],
  [/^Invalid (datetime|date)/i, () => 'date invalide'],
  [/^Number must be greater than or equal to (\S+)/i, (n) => `au moins ${n}`],
  [/^Number must be less than or equal to (\S+)/i, (n) => `au plus ${n}`],
  [/^Number must be greater than (\S+)/i, (n) => `supérieur à ${n}`],
  [/^Number must be less than (\S+)/i, (n) => `inférieur à ${n}`],
  [/^Expected integer/i, () => 'nombre entier attendu'],
  [/^Expected .*, received (null|undefined)/i, () => 'obligatoire'],
  [/^Expected /i, () => 'valeur invalide'],
  [/^Invalid enum value/i, () => 'choix invalide'],
  [/^Array must contain at least (\d+) element/i, (n) => `au moins ${n} élément${Number(n) > 1 ? 's' : ''}`],
  [/^Array must contain at most (\d+) element/i, (n) => `${n} éléments au maximum`],
  [/^Invalid input/i, () => 'valeur invalide'],
];
function traduireMessageZod(message) {
  const texte = String(message || '').trim();
  for (const [motif, traduire] of TRADUCTIONS_ZOD) {
    const m = texte.match(motif);
    if (m) return traduire(m[1]);
  }
  return texte || 'valeur invalide';
}
function texteErreur(data, defaut = 'Une erreur est survenue. Réessayez.') {
  const erreur = data && typeof data === 'object' && 'erreur' in data ? data.erreur : data;
  if (typeof erreur === 'string') return erreur.trim() || defaut;
  if (!erreur || typeof erreur !== 'object') return defaut;
  const racine = dialogueAuPremierPlan() || document;
  const phrases = (Array.isArray(erreur.formErrors) ? erreur.formErrors : []).map(traduireMessageZod);
  let premierChamp = null;
  Object.entries(erreur.fieldErrors || {}).forEach(([cle, messages]) => {
    const message = traduireMessageZod(Array.isArray(messages) ? messages[0] : messages);
    const champ = champPourCle(cle, racine);
    phrases.push(`${(champ && nomDuChamp(champ)) || libelleDepuisCle(cle)} : ${message}`);
    if (champ) {
      marquerChampEnErreur(champ, message);
      premierChamp = premierChamp || champ;
    }
  });
  if (premierChamp) premierChamp.focus();
  return phrases.length ? phrases.join('\n') : defaut;
}

// ── Tuiles « Ajouter des photos » / « Joindre un PDF » (2026-12-15) ──
// Le bouton natif « Choisir un fichier — Aucun fichier choisi » est remplacé partout par une
// tuile : icône, libellé clair, puis le nom du fichier (ou le nombre de photos) une fois choisi,
// avec un ✕ pour retirer le choix. Le vrai champ reste dans la tuile (visuellement caché mais
// focalisable : clavier, lecteur d'écran et validation « required » fonctionnent comme avant) ;
// il garde son id et ses écouteurs, aucun module n'a donc à changer. Personnalisation facultative
// sur le champ : data-libelle (« Ajouter des photos »), data-aide (« 10 au maximum ») ;
// data-sans-tuile pour s'en passer. Les champs déjà cachés ou placés dans une étiquette maison
// (couverture de chasse, photo de profil) ne sont pas touchés.
function descriptionTuileFichier(champ) {
  const types = (champ.accept || '').toLowerCase();
  const images = /image/.test(types);
  const pdf = /pdf/.test(types);
  const plusieurs = champ.multiple;
  if (images && !pdf) {
    return {
      icone: '📷',
      libelle: champ.hasAttribute('capture') ? 'Prendre ou choisir une photo' : (plusieurs ? 'Ajouter des photos' : 'Ajouter une photo'),
      aide: 'Appareil photo ou galerie',
    };
  }
  if (pdf && !images) return { icone: '📄', libelle: 'Joindre un PDF', aide: 'Document PDF' };
  if (pdf) return { icone: '📎', libelle: plusieurs ? 'Joindre des documents' : 'Joindre un document', aide: 'PDF ou photo' };
  return { icone: '📎', libelle: 'Choisir un fichier', aide: '' };
}
function texteSelectionFichiers(champ) {
  const fichiers = [...(champ.files || [])];
  if (!fichiers.length) return '';
  if (fichiers.length === 1) return fichiers[0].name;
  const toutesImages = fichiers.every((f) => f.type.startsWith('image/'));
  return `${fichiers.length} ${toutesImages ? 'photos choisies' : 'fichiers choisis'}`;
}
function majTuileFichier(champ) {
  const bloc = champ.closest('.bloc-tuile-fichier');
  if (!bloc) return;
  const selection = texteSelectionFichiers(champ);
  bloc.classList.toggle('rempli', !!selection);
  bloc.querySelector('.tuile-fichier-etat').textContent = selection ? `✓ ${selection}` : bloc.dataset.aide;
  bloc.querySelector('.tuile-fichier-retirer').hidden = !selection;
}
function ameliorerChampFichier(champ) {
  if (champ.closest('.bloc-tuile-fichier, label') || champ.hidden || champ.dataset.sansTuile != null
    || champ.style.display === 'none' || champ.style.opacity === '0' || !champ.parentElement) return;
  const defaut = descriptionTuileFichier(champ);
  const bloc = document.createElement('div');
  bloc.className = 'bloc-tuile-fichier';
  bloc.dataset.aide = champ.dataset.aide || defaut.aide;
  bloc.innerHTML = `
    <label class="tuile-fichier">
      <span class="tuile-fichier-icone" aria-hidden="true">${defaut.icone}</span>
      <span class="tuile-fichier-textes">
        <span class="tuile-fichier-titre"></span>
        <span class="tuile-fichier-etat"></span>
      </span>
    </label>
    <button type="button" class="tuile-fichier-retirer" hidden>✕</button>`;
  const titre = champ.dataset.libelle || defaut.libelle;
  bloc.querySelector('.tuile-fichier-titre').textContent = titre;
  const retirer = bloc.querySelector('.tuile-fichier-retirer');
  retirer.setAttribute('aria-label', champ.multiple ? 'Retirer les fichiers choisis' : 'Retirer le fichier choisi');
  retirer.title = retirer.getAttribute('aria-label');
  champ.parentElement.insertBefore(bloc, champ);
  bloc.querySelector('.tuile-fichier').prepend(champ);
  champ.classList.add('champ-fichier-tuile');
  // Nom lu : celui que le champ avait déjà, sinon l'étiquette de section juste au-dessus
  // (« Logo (optionnel) ») suivie du libellé de la tuile. L'état (fichier choisi) est lu après.
  const idTuile = idPourChamp(champ);
  const titreTuile = bloc.querySelector('.tuile-fichier-titre');
  const etatTuile = bloc.querySelector('.tuile-fichier-etat');
  titreTuile.id = `${idTuile}-tuile-titre`;
  etatTuile.id = `${idTuile}-tuile-etat`;
  if (!champ.getAttribute('aria-label') && !champ.getAttribute('aria-labelledby')) {
    let section = null;
    for (let precedent = bloc.previousElementSibling; precedent; precedent = precedent.previousElementSibling) {
      if (precedent.matches(CHAMPS_SAISIE) || precedent.querySelector(CHAMPS_SAISIE)) break;
      if ((precedent.tagName === 'LABEL' && !precedent.htmlFor) || precedent.classList.contains('label-champ-edition')) { section = precedent; break; }
    }
    if (section && !section.id) section.id = `${idTuile}-section`;
    champ.setAttribute('aria-labelledby', [section?.id, titreTuile.id].filter(Boolean).join(' '));
  }
  champ.setAttribute('aria-describedby', [champ.getAttribute('aria-describedby'), etatTuile.id].filter(Boolean).join(' '));
  champ.addEventListener('change', () => {
    majTuileFichier(champ);
    const selection = texteSelectionFichiers(champ);
    if (selection) annoncer(selection.endsWith('choisies') || selection.endsWith('choisis') ? selection : `Fichier choisi : ${selection}`);
  });
  champ.form?.addEventListener('reset', () => setTimeout(() => majTuileFichier(champ)));
  retirer.addEventListener('click', () => {
    champ.value = '';
    // Les modules réagissent comme à un nouveau choix (aperçus vidés, descriptions retirées).
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    champ.focus();
    annoncer('Choix retiré.');
  });
  majTuileFichier(champ);
}
function ameliorerChampsFichier(racine) {
  if (!racine || racine.nodeType !== Node.ELEMENT_NODE || !racine.isConnected) return;
  if (racine.matches('input[type="file"]')) ameliorerChampFichier(racine);
  racine.querySelectorAll('input[type="file"]').forEach(ameliorerChampFichier);
}

// Tout contenu ajouté plus tard (onglets chargés, listes, fenêtres) est traité au fil de l'eau,
// par lots, une fois par image affichée : emojis décoratifs rendus muets, champs nommés,
// champs « fichier » présentés en tuile.
(() => {
  let enAttente = new Set();
  let planifie = false;
  const traiter = () => {
    planifie = false;
    const lot = enAttente;
    enAttente = new Set();
    lot.forEach((n) => {
      ameliorerChampsFichier(n);
      if (REGEX_EMOJI_SEUL) masquerEmojisDecoratifs(n);
      etiqueterChamps(n);
    });
  };
  new MutationObserver((mutations) => {
    mutations.forEach((mu) => {
      if (mu.type === 'characterData') { if (REGEX_EMOJI_SEUL) enAttente.add(mu.target); }
      else mu.addedNodes.forEach((n) => enAttente.add(n));
    });
    if (!planifie && enAttente.size) { planifie = true; requestAnimationFrame(traiter); }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  ameliorerChampsFichier(document.body);
  if (REGEX_EMOJI_SEUL) masquerEmojisDecoratifs(document.body);
  etiqueterChamps(document.body);
})();

// Couleur choisie par la mairie (Ma commune › Couleurs) : si elle est trop claire pour du texte
// (la loi exige 4,5:1 ; on vise 4,6 sur le fond #FAFAF8 de l'appli), l'appli en prend une version
// plus foncée, de la même teinte. La mairie garde son choix ; seul le rendu du texte change.
function luminanceRelative(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrasteCouleurs(a, b) {
  const x = luminanceRelative(a), y = luminanceRelative(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
function couleurLisible(hex, fond = '#FAFAF8', cible = 4.6) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return hex;
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let sortie = hex.toUpperCase();
  for (let k = 1; contrasteCouleurs(sortie, fond) < cible && k < 100; k++) {
    sortie = `#${rgb.map((v) => Math.round(v * (1 - k / 100)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  }
  return sortie;
}

// Couleur d'accent de la mairie (--aube) : elle sert de FOND sous du texte foncé (boutons, pastilles)
// et de TEXTE sur les fonds sombres (en-tête, célébrations). Trop foncée (vert, bleu…), elle est
// éclaircie à l'affichage jusqu'à 4,6:1 face à l'encre --boue, sans jamais être refusée ni modifiée
// en base (RGAA 3.2, 2026-12-16 ; pendant de couleurLisible pour la couleur principale).
function couleurClaire(hex, encre = '#3D3530', cible = 4.6) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return hex;
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let sortie = hex.toUpperCase();
  for (let k = 1; contrasteCouleurs(sortie, encre) < cible && k < 100; k++) {
    sortie = `#${rgb.map((v) => Math.round(v + (255 - v) * (k / 100)).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  }
  return sortie;
}

// ── Accessibilité (lot 3, 2026-12-15) : photos, animations ──
// Photos décrites (RGAA 1.1 et 1.2) : la personne qui publie une photo peut dire ce qu'elle montre,
// en une phrase. Le lecteur d'écran la lit, la photo agrandie l'affiche. Facultatif : sans
// description, la photo est annoncée « Photo jointe à : <titre> » (jamais un nom de fichier).
const LONGUEUR_MAX_DESCRIPTION_PHOTO = 200;
const AIDE_DESCRIPTION_PHOTO = 'Décrivez chaque photo en une phrase : elle sera lue aux personnes qui ne voient pas l’image.';

// Texte alternatif d'une photo publiée : sa description, sinon le titre du contenu qui la porte.
function textePhoto(description, titre) {
  const texte = String(description || '').trim();
  if (texte) return texte;
  return titre ? `Photo jointe à : ${titre}` : 'Photo jointe';
}

// Champ « Que montre la photo ? » (une photo déjà publiée ou tout juste choisie).
function htmlChampDescriptionPhoto(valeur = '', attributs = '') {
  return `<label class="champ-description-photo">
      <span>Que montre la photo ? (facultatif)</span>
      <input type="text" class="saisie-description-photo" maxlength="${LONGUEUR_MAX_DESCRIPTION_PHOTO}"
        placeholder="Ex. : le lavoir sous la neige" value="${escapeAttr(valeur || '')}" ${attributs}>
    </label>`;
}

// Aperçu des photos choisies dans un formulaire, chacune avec son champ de description.
function afficherApercuPhotosDecrites(conteneur, fichiers, max = 10) {
  if (!conteneur) return;
  conteneur.innerHTML = '';
  const liste = [...(fichiers || [])].slice(0, max);
  conteneur.classList.toggle('apercu-photos-decrites', liste.length > 0);
  if (!liste.length) return;
  const aide = document.createElement('p');
  aide.className = 'aide-description-photo';
  aide.textContent = AIDE_DESCRIPTION_PHOTO;
  conteneur.appendChild(aide);
  liste.forEach((fichier, i) => {
    const bloc = document.createElement('div');
    bloc.className = 'photo-decrite';
    const img = document.createElement('img');
    img.className = 'apercu-image-modale';
    img.alt = liste.length > 1 ? `Aperçu de la photo ${i + 1}` : 'Aperçu de la photo';
    img.src = URL.createObjectURL(fichier);
    img.onload = () => URL.revokeObjectURL(img.src);
    bloc.appendChild(img);
    bloc.insertAdjacentHTML('beforeend', htmlChampDescriptionPhoto(''));
    conteneur.appendChild(bloc);
  });
}

// Photo publiée qu'on touche pour l'agrandir : utilisable au clavier (Entrée, Espace) et nommée
// pour le lecteur d'écran. La photo agrandie affiche la description si l'auteur en a écrit une.
function rendrePhotoAgrandissable(img, url, description, titre) {
  const texte = textePhoto(description, titre);
  const ouvrir = () => ouvrirLightbox(url, '', String(description || '').trim(), texte);
  img.alt = texte;
  img.tabIndex = 0;
  img.setAttribute('role', 'button');
  img.setAttribute('aria-label', `Agrandir la photo : ${texte}`);
  img.addEventListener('click', ouvrir);
  img.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvrir(); }
  });
  return img;
}

// Descriptions saisies dans un aperçu, dans l'ordre des photos (vide → null).
function lireDescriptionsPhotos(conteneur) {
  if (!conteneur) return [];
  return [...conteneur.querySelectorAll('.photo-decrite .saisie-description-photo')]
    .map((champ) => champ.value.replace(/\s+/g, ' ').trim().slice(0, LONGUEUR_MAX_DESCRIPTION_PHOTO) || null);
}

// Envoie des photos une à une et garde chaque description avec SA photo : une photo dont l'envoi
// échoue est sautée avec sa description, pour ne jamais décaler les suivantes.
async function envoyerPhotosDecrites(fichiers, descriptions, cheminUpload) {
  const cles = [];
  const textes = [];
  for (const [i, fichier] of [...fichiers].entries()) {
    try {
      const compresse = await compresserImage(fichier);
      const res = await appelApi(cheminUpload, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse });
      if (res.ok) {
        const { key } = await res.json();
        cles.push(key);
        textes.push(descriptions[i] ?? null);
      }
    } catch { console.warn('Envoi d’une photo échoué.'); }
  }
  return { cles, textes };
}

// Réduire les animations (RGAA 13.8) : suit le réglage du téléphone, sauf choix contraire dans
// Mon profil, gardé sur cet appareil. Les classes sont lues par base.css.
const CLE_ANIMATIONS = 'agora-animations';
function animationsReduitesParTelephone() {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
function animationsReduites() {
  const choix = localStorage.getItem(CLE_ANIMATIONS);
  return choix ? choix === 'reduites' : animationsReduitesParTelephone();
}
function appliquerPreferenceAnimations() {
  const choix = localStorage.getItem(CLE_ANIMATIONS);
  document.documentElement.classList.toggle('animations-reduites', choix === 'reduites');
  document.documentElement.classList.toggle('animations-permises', choix === 'permises');
}
function choisirAnimationsReduites(reduire) {
  // Même choix que le téléphone : on n'enregistre rien, l'appli continuera de suivre le téléphone.
  if (reduire === animationsReduitesParTelephone()) localStorage.removeItem(CLE_ANIMATIONS);
  else localStorage.setItem(CLE_ANIMATIONS, reduire ? 'reduites' : 'permises');
  appliquerPreferenceAnimations();
}
try { appliquerPreferenceAnimations(); } catch { /* stockage local bloqué : on suit le téléphone */ }

// Documents PDF (RGAA 10.x et 13.3, lot 3) : le lien dit le format et qu'il s'ouvre dans un nouvel
// onglet ; un PDF de la mairie (compte-rendu scanné…) peut ne pas être lisible par un lecteur
// d'écran, d'où « Demander une version texte à la mairie » (un email tout prêt à son adresse).
function htmlLienPdf(url, libelle, titreDocument, avecVersionTexte = true) {
  return `<span class="bloc-lien-pdf">
      <a href="${escapeAttr(url)}" target="_blank" rel="noopener" class="lien-fichier-pv-pdf">📄 ${escapeAttr(libelle)}
        <span class="format-lien-pdf">(PDF, s’ouvre dans un nouvel onglet)</span></a>
      ${avecVersionTexte ? `<button type="button" class="lien-version-texte" data-titre="${escapeAttr(titreDocument || libelle)}">Demander une version texte à la mairie</button>` : ''}
    </span>`;
}

let promesseEmailMairie = null;
function emailDeLaMairie() {
  promesseEmailMairie ||= appelApi(`/${window.COMMUNE_SLUG}/commune`)
    .then((res) => (res.ok ? res.json() : {}))
    .then((d) => d.commune?.email_mairie || d.commune?.contact_email || '')
    .catch(() => '');
  return promesseEmailMairie;
}
document.addEventListener('click', async (e) => {
  const bouton = e.target.closest?.('.lien-version-texte');
  if (!bouton) return;
  const email = await emailDeLaMairie();
  if (!email) {
    promesseEmailMairie = null;
    afficherToastMessage('La mairie n’a pas encore indiqué d’adresse email : contactez-la par téléphone ou à l’accueil.', 'erreur');
    return;
  }
  const sujet = `Demande de version texte : ${bouton.dataset.titre}`;
  const corps = `Bonjour,\n\nJe n’arrive pas à lire le document « ${bouton.dataset.titre} » publié dans l’application. Pourriez-vous m’en transmettre une version texte (ou Word) ?\n\nMerci,\n`;
  window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(corps)}`;
});

// Case « Réduire les animations » de Mon profil (index.html) : cochée selon le choix en vigueur.
document.addEventListener('DOMContentLoaded', () => {
  const caseAnimations = document.getElementById('case-reduire-animations');
  if (!caseAnimations) return;
  caseAnimations.checked = animationsReduites();
  caseAnimations.addEventListener('change', () => {
    try { choisirAnimationsReduites(caseAnimations.checked); } catch { /* stockage local bloqué */ }
    annoncer(caseAnimations.checked ? 'Animations réduites.' : 'Animations rétablies.');
  });
});
