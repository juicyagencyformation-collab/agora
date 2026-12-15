// frontend/js/geocachettes-souvenir.js
// Géocachettes, lot 2 (2026-12-15, maquette « Photo » validée par Léandre) : la photo souvenir après
// une trouvaille. Composée ENTIÈREMENT sur le téléphone (canvas), jamais envoyée au serveur : aucune
// image de personne stockée, rien à modérer. Sur l'image : la photo, le badge de la cachette (dessin
// + village), son nom, la date et le logo Plateforme-Agora dans un coin, sans adresse. Jamais le QR,
// l'indice ni la position. Le texte de partage porte l'adresse pour rejoindre (choix de Léandre).
// Entrées : écran Bravo, fiche d'une cachette déjà trouvée, badges de « Ma collection »
// (geocachettes.js).

const CADRES_SOUVENIR_GEO = { postale: 'Carte postale', polaroid: 'Polaroïd', timbre: 'Timbre', sans: 'Sans cadre' };
const EFFETS_SOUVENIR_GEO = { naturel: 'Naturel', sepia: 'Sépia', nb: 'Noir et blanc', ete: 'Été' };
const ADRESSE_REJOINDRE_GEO = 'https://plateforme-agora.fr/rejoindre';
const LOGO_SOUVENIR_GEO = '/icons/agora-icone-1024-fond-transparent.png';
const OR_SOUVENIR_GEO = '#D4AF37';
const ENCRE_SOUVENIR_GEO = '#3D3530';
const PAPIER_SOUVENIR_GEO = '#FAFAF8';

function texteSouvenirGeo(s) {
  // Espaces insécables (\u00A0) avant « ! » et « : » et dans les guillemets : jamais de « ! » seul en début de ligne.
  return `J’ai trouvé la géocachette «\u00A0${s.nom}\u00A0» à ${s.commune_nom}\u00A0! Jouez vous aussi\u00A0: cherchez votre commune et créez votre compte sur ${ADRESSE_REJOINDRE_GEO} #PlateformeAgora #Géocachette`;
}

// Mot court du tampon de la carte postale : le dernier mot du nom (« Le vieux lavoir » → LAVOIR).
function motTamponGeo(nom) {
  const mots = String(nom).split(/\s+/).map((m) => m.replace(/^[ldLD][’']/, '')).filter((m) => m.length > 1);
  return (mots[mots.length - 1] || nom).toUpperCase().slice(0, 9);
}

function chargerImageGeo(src) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = ko;
    img.src = src;
  });
}

// Effets calculés pixel par pixel (et non ctx.filter, absent de Safari avant la version 18 : l'iPhone
// de test est en iOS 15). Uint8ClampedArray arrondit et borne tout seul entre 0 et 255.
function appliquerEffetGeo(ctx, w, h, effet) {
  if (effet === 'naturel') return;
  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (effet === 'nb') {
      const v = (lum - 128) * 1.1 + 128;
      d[i] = v; d[i + 1] = v; d[i + 2] = v;
    } else if (effet === 'sepia') {
      const sr = 0.393 * r + 0.769 * g + 0.189 * b, sg = 0.349 * r + 0.686 * g + 0.168 * b, sb = 0.272 * r + 0.534 * g + 0.131 * b;
      d[i] = ((r + (sr - r) * 0.75) - 128) * 1.05 + 128;
      d[i + 1] = ((g + (sg - g) * 0.75) - 128) * 1.05 + 128;
      d[i + 2] = ((b + (sb - b) * 0.75) - 128) * 1.05 + 128;
    } else if (effet === 'ete') {
      d[i] = (lum + (r - lum) * 1.35) * 1.06 + 10;
      d[i + 1] = (lum + (g - lum) * 1.35) * 1.06 + 2;
      d[i + 2] = (lum + (b - lum) * 1.35) * 1.06 - 8;
    }
  }
  ctx.putImageData(image, 0, 0);
}

// Texte qui tient dans une largeur : la police rétrécit jusqu'à `min`, puis le texte est coupé « … ».
function texteAjusteGeo(ctx, texte, largeur, taille, min, police) {
  let t = taille;
  ctx.font = police(t);
  while (ctx.measureText(texte).width > largeur && t > min) { t -= 2; ctx.font = police(t); }
  let s = texte;
  while (ctx.measureText(s).width > largeur && s.length > 1) s = s.slice(0, -2) + '…';
  return s;
}

// Dimensions de l'image finale (1080 px de large) et place de la photo, selon le cadre.
function gabaritSouvenirGeo(cadre) {
  if (cadre === 'postale') return { W: 1080, H: 1230, photo: { x: 44, y: 44, w: 992, h: 992 } };
  if (cadre === 'polaroid') return { W: 1080, H: 1310, photo: { x: 44, y: 44, w: 992, h: 1066 } };
  if (cadre === 'timbre') return { W: 1080, H: 1380, photo: { x: 84, y: 84, w: 912, h: 1100 } };
  return { W: 1080, H: 1080, photo: { x: 0, y: 0, w: 1080, h: 1080 } };
}

// Dessine toute l'image dans `toile`. image = la photo choisie (HTMLImageElement).
function dessinerSouvenirGeo(toile, image, s, cadre, effet, logo) {
  const { W, H, photo: p } = gabaritSouvenirGeo(cadre);
  toile.width = W;
  toile.height = H;
  const ctx = toile.getContext('2d');
  const eau = getComputedStyle(document.documentElement).getPropertyValue('--eau').trim() || '#2C5F6E';
  const serif = (t) => `italic 700 ${t}px "Playfair Display", Georgia, serif`;
  const mono = (t) => `400 ${t}px "DM Mono", ui-monospace, monospace`;
  const sans = (t) => `600 ${t}px "DM Sans", system-ui, sans-serif`;
  const date = new Date(s.date || Date.now());

  // Fond et cadre
  if (cadre === 'timbre') {
    ctx.fillStyle = ENCRE_SOUVENIR_GEO;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = PAPIER_SOUVENIR_GEO;
    ctx.fillRect(40, 40, W - 80, H - 80);
    // Dentelure : des demi-cercles « mordus » le long des quatre bords du papier.
    ctx.fillStyle = ENCRE_SOUVENIR_GEO;
    const pas = 50, rayon = 15;
    for (let x = 40 + pas / 2; x < W - 40; x += pas) {
      ctx.beginPath(); ctx.arc(x, 40, rayon, 0, Math.PI * 2); ctx.arc(x, H - 40, rayon, 0, Math.PI * 2); ctx.fill();
    }
    for (let y = 40 + pas / 2; y < H - 40; y += pas) {
      ctx.beginPath(); ctx.arc(40, y, rayon, 0, Math.PI * 2); ctx.arc(W - 40, y, rayon, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    ctx.fillStyle = cadre === 'polaroid' ? '#FFFFFF' : PAPIER_SOUVENIR_GEO;
    ctx.fillRect(0, 0, W, H);
  }

  // La photo, recadrée pour remplir sa place, avec l'effet choisi.
  const morceau = document.createElement('canvas');
  morceau.width = p.w;
  morceau.height = p.h;
  const mctx = morceau.getContext('2d');
  const echelle = Math.max(p.w / image.naturalWidth, p.h / image.naturalHeight);
  const lw = image.naturalWidth * echelle, lh = image.naturalHeight * echelle;
  mctx.drawImage(image, (p.w - lw) / 2, (p.h - lh) / 2, lw, lh);
  appliquerEffetGeo(mctx, p.w, p.h, effet);
  ctx.drawImage(morceau, p.x, p.y);

  // Sans cadre : un dégradé sombre en bas pour lire le nom et la date posés sur la photo.
  if (cadre === 'sans') {
    const deg = ctx.createLinearGradient(0, H - 300, 0, H);
    deg.addColorStop(0, 'rgba(0,0,0,0)');
    deg.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = deg;
    ctx.fillRect(0, H - 300, W, 300);
  }

  // Badge (médaille aux couleurs de la commune), en bas à gauche de la photo.
  const r = Math.round(p.w * 0.1);
  const bx = p.x + 30 + r, by = p.y + p.h - 30 - r;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.35)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fillStyle = eau; ctx.fill();
  ctx.restore();
  ctx.lineWidth = Math.max(6, r * 0.09);
  ctx.strokeStyle = OR_SOUVENIR_GEO;
  ctx.beginPath(); ctx.arc(bx, by, r - ctx.lineWidth / 2, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round(r * 0.78)}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText(s.badge_emoji, bx, by - r * 0.14);
  ctx.fillStyle = '#fff';
  ctx.fillText(texteAjusteGeo(ctx, String(s.commune_nom || '').toUpperCase(), r * 1.5, Math.round(r * 0.2), 12, mono), bx, by + r * 0.52);

  // Logo Plateforme-Agora, petit, en bas à droite de la photo (sans adresse).
  if (logo) {
    const lr = Math.round(p.w * 0.042);
    const lx = p.x + p.w - 24 - lr, ly = p.y + p.h - 24 - lr;
    ctx.save();
    ctx.beginPath(); ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fill();
    ctx.clip();
    ctx.drawImage(logo, lx - lr * 0.86, ly - lr * 0.86, lr * 1.72, lr * 1.72);
    ctx.restore();
  }

  // Textes propres à chaque cadre : nom de la cachette et date.
  ctx.textBaseline = 'alphabetic';
  if (cadre === 'postale') {
    const bas = p.y + p.h;
    ctx.textAlign = 'left';
    ctx.fillStyle = eau;
    ctx.fillText(texteAjusteGeo(ctx, `Bons baisers de ${s.commune_nom}`, p.w - 250, 66, 34, serif), p.x, bas + 92);
    ctx.fillStyle = '#7D6750';
    ctx.fillText(texteAjusteGeo(ctx, `Géocachette « ${s.nom} »`, p.w - 250, 32, 20, sans), p.x, bas + 150);
    ctx.textAlign = 'right';
    ctx.font = mono(32);
    ctx.fillText(date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.'), p.x + p.w, bas + 150);
    // Tampon de la cachette, en haut à droite de la photo.
    ctx.save();
    ctx.translate(p.x + p.w - 120, p.y + 130);
    ctx.rotate(4 * Math.PI / 180);
    ctx.fillStyle = PAPIER_SOUVENIR_GEO;
    ctx.fillRect(-75, -88, 150, 176);
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#C0392B';
    ctx.strokeRect(-68, -81, 136, 162);
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '64px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.fillText(s.badge_emoji, 0, -18);
    ctx.fillStyle = '#C0392B';
    ctx.fillText(texteAjusteGeo(ctx, motTamponGeo(s.nom), 120, 24, 14, mono), 0, 50);
    ctx.restore();
  } else {
    const ligne = `${s.nom} · ${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    ctx.textAlign = 'center';
    if (cadre === 'polaroid') {
      ctx.fillStyle = ENCRE_SOUVENIR_GEO;
      ctx.fillText(texteAjusteGeo(ctx, ligne, p.w - 60, 60, 32, serif), W / 2, p.y + p.h + 122);
    } else if (cadre === 'timbre') {
      ctx.fillStyle = ENCRE_SOUVENIR_GEO;
      ctx.fillText(texteAjusteGeo(ctx, ligne, p.w - 60, 54, 30, serif), W / 2, p.y + p.h + 84);
    } else {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fff';
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.5)';
      ctx.shadowBlur = 8;
      const gauche = bx + r + 28;
      const largeur = W - gauche - 130;
      ctx.fillText(texteAjusteGeo(ctx, s.nom, largeur, 58, 30, serif), gauche, by - 4);
      ctx.fillText(texteAjusteGeo(ctx, `${s.commune_nom} · ${date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`, largeur, 30, 20, sans), gauche, by + 44);
      ctx.restore();
    }
  }
}

// s = { nom, badge_emoji, commune_nom, date? } (date de la trouvaille ; aujourd'hui sinon).
function ouvrirSouvenirGeo(s) {
  const puces = (liste, nom, actif) => Object.entries(liste).map(([cle, lib]) => `
    <button type="button" class="filtre-categorie-btn${cle === actif ? ' active' : ''}" aria-pressed="${cle === actif}" data-${nom}="${cle}">${lib}</button>`).join('');
  const overlay = ouvrirModaleFormulaire('📸 Photo souvenir', `
    <div class="souvenir-geo">
      <div class="scene-souvenir-geo">
        <div class="choix-photo-souvenir-geo">
          <p>Un selfie devant le lieu, ou une photo du paysage&nbsp;: le badge de « ${escapeAttr(s.nom)} » s’y ajoute.</p>
          <button type="button" class="btn-principal-explorer" data-source="selfie">🤳 Prendre un selfie</button>
          <button type="button" class="btn-secondaire-explorer" data-source="lieu">📷 Photographier le lieu</button>
          <button type="button" class="lien-discret-explorer" data-source="galerie">🖼️ Choisir dans mes photos</button>
        </div>
        <canvas class="toile-souvenir-geo" role="img" aria-label="Aperçu de la photo souvenir" hidden></canvas>
      </div>
      <input type="file" accept="image/*" capture="user" data-entree="selfie" hidden>
      <input type="file" accept="image/*" capture="environment" data-entree="lieu" hidden>
      <input type="file" accept="image/*" data-entree="galerie" hidden>
      <div class="reglages-souvenir-geo" hidden>
        <div class="reglage-souvenir-geo"><span id="lib-cadre-souvenir">Cadre</span><div role="group" aria-labelledby="lib-cadre-souvenir">${puces(CADRES_SOUVENIR_GEO, 'cadre', 'postale')}</div></div>
        <div class="reglage-souvenir-geo"><span id="lib-effet-souvenir">Effet</span><div role="group" aria-labelledby="lib-effet-souvenir">${puces(EFFETS_SOUVENIR_GEO, 'effet', 'naturel')}</div></div>
        <button type="button" class="lien-discret-explorer btn-changer-photo-geo">🔄 Changer de photo</button>
        <p class="texte-souvenir-geo">${escapeAttr(texteSouvenirGeo(s))}</p>
        <div class="actions-souvenir-geo">
          <button type="button" class="btn-secondaire-explorer btn-enregistrer-souvenir-geo">⬇️ Enregistrer</button>
          <button type="button" class="btn-principal-explorer btn-partager-souvenir-geo">📤 Partager</button>
        </div>
      </div>
      <p class="aide-champ-geo centre">La photo reste sur votre téléphone, elle n’est jamais envoyée à Plateforme-Agora. Le texte et le lien sont préremplis pour un SMS ou WhatsApp, et copiés pour Facebook et Instagram&nbsp;: collez-les sous la publication ou dans la story. Ne montrez pas la cachette, laissez la surprise aux suivants.</p>
    </div>`);
  overlay.classList.add('overlay-souvenir-geo');
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const toile = corps.querySelector('.toile-souvenir-geo');
  const choix = corps.querySelector('.choix-photo-souvenir-geo');
  const reglages = corps.querySelector('.reglages-souvenir-geo');
  let image = null;
  let urlImage = null;
  let cadre = 'postale';
  let effet = 'naturel';
  let fichier = null; // image finale prête à partager (préparée d'avance : le partage doit partir du clic)
  let logo = null;
  const nomFichier = `geocachette-${String(s.nom).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'souvenir'}.jpg`;

  // Polices de la marque et logo chargés avant le premier dessin (sinon police de secours).
  const pret = Promise.all([
    document.fonts?.load('italic 700 60px "Playfair Display"'),
    document.fonts?.load('400 30px "DM Mono"'),
    document.fonts?.load('600 30px "DM Sans"'),
    chargerImageGeo(LOGO_SOUVENIR_GEO).then((l) => { logo = l; }),
  ].map((p) => Promise.resolve(p).catch(() => null)));

  const dessiner = async () => {
    if (!image) return;
    await pret;
    dessinerSouvenirGeo(toile, image, s, cadre, effet, logo);
    toile.dataset.cadre = cadre;
    fichier = null;
    toile.toBlob((blob) => { if (blob) fichier = new File([blob], nomFichier, { type: 'image/jpeg' }); }, 'image/jpeg', 0.9);
  };

  corps.querySelectorAll('[data-source]').forEach((b) => b.addEventListener('click', () => corps.querySelector(`[data-entree="${b.dataset.source}"]`).click()));
  corps.querySelectorAll('[data-entree]').forEach((entree) => entree.addEventListener('change', async () => {
    const f = entree.files[0];
    entree.value = '';
    if (!f) return;
    try {
      const url = URL.createObjectURL(f);
      const nouvelle = await chargerImageGeo(url);
      if (urlImage) URL.revokeObjectURL(urlImage);
      urlImage = url;
      image = nouvelle;
    } catch {
      afficherToastMessage('Cette photo ne peut pas être ouverte. Essayez-en une autre.', 'erreur');
      return;
    }
    choix.hidden = true;
    toile.hidden = false;
    reglages.hidden = false;
    await dessiner();
    annoncer('Photo souvenir prête. Choisissez un cadre et un effet, puis enregistrez ou partagez.');
  }));
  corps.querySelector('.btn-changer-photo-geo').addEventListener('click', () => { choix.hidden = false; toile.hidden = true; reglages.hidden = true; });
  reglages.addEventListener('click', (e) => {
    const bouton = e.target.closest('[data-cadre], [data-effet]');
    if (!bouton) return;
    const groupe = bouton.dataset.cadre ? 'cadre' : 'effet';
    if (groupe === 'cadre') cadre = bouton.dataset.cadre; else effet = bouton.dataset.effet;
    reglages.querySelectorAll(`[data-${groupe}]`).forEach((x) => { const actif = x === bouton; x.classList.toggle('active', actif); x.setAttribute('aria-pressed', String(actif)); });
    dessiner();
  });

  const enregistrer = (f) => {
    const url = URL.createObjectURL(f);
    const lien = document.createElement('a');
    lien.href = url;
    lien.download = f.name;
    document.body.appendChild(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  const quandPret = (action) => {
    if (fichier) { action(fichier); return; }
    // L'image se termine à peine (gros téléphone lent) : on la finit, puis on agit.
    toile.toBlob((blob) => { if (blob) action(new File([blob], nomFichier, { type: 'image/jpeg' })); }, 'image/jpeg', 0.9);
  };
  corps.querySelector('.btn-enregistrer-souvenir-geo').addEventListener('click', () => quandPret((f) => {
    enregistrer(f);
    afficherToastMessage('Photo enregistrée sur votre téléphone.', 'succes');
  }));
  corps.querySelector('.btn-partager-souvenir-geo').addEventListener('click', () => {
    const texte = texteSouvenirGeo(s);
    // Tout part du clic, sans attendre : Safari refuse le partage et la copie hors d'un geste.
    const copie = navigator.clipboard?.writeText ? navigator.clipboard.writeText(texte).then(() => true, () => false) : Promise.resolve(false);
    const f = fichier;
    if (f && navigator.canShare?.({ files: [f] })) {
      navigator.share({ files: [f], text: texte, title: `Géocachette « ${s.nom} »` })
        .then(() => copie.then((ok) => ok && afficherToastMessage('Texte copié : pour Facebook ou Instagram, collez-le sous votre photo.', 'succes')))
        .catch((err) => { if (err?.name !== 'AbortError') afficherToastMessage('Partage impossible : enregistrez la photo, puis partagez-la depuis vos photos.', 'erreur'); });
      return;
    }
    // Téléphone qui ne sait pas partager un fichier (anciens iPhone) : on enregistre l'image et on
    // copie le texte, à coller dans la publication.
    quandPret((fin) => {
      enregistrer(fin);
      copie.then((ok) => afficherToastMessage(ok
        ? 'Photo enregistrée et texte copié : publiez la photo, puis collez le texte.'
        : 'Photo enregistrée : publiez-la depuis vos photos.', 'succes'));
    });
  });
  // Libère la photo quand la fenêtre se ferme (bouton ✕, retour du téléphone).
  const veille = setInterval(() => {
    if (!document.body.contains(overlay)) { if (urlImage) URL.revokeObjectURL(urlImage); clearInterval(veille); }
  }, 1000);
  return overlay;
}
