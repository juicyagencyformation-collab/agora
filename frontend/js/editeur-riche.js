// frontend/js/editeur-riche.js
// Éditeur riche minimal basé sur document.execCommand (API native, zéro dépendance).
// execCommand gère nativement la bascule (re-cliquer retire le format) et le curseur vide
// (activer puis taper). Sortie normalisée vers les seules balises autorisées par le
// sanitizer serveur (worker/src/lib/sanitize.ts) : b, i, u, h3, ul, li, p, br, span[style=color], a.
// Refonte du 2026-12-15 : barre et zone de texte dans un même cadre, sous-titre (h3) et liste à
// puces ajoutés, barré et MAJUSCULE retirés (les anciens articles qui en contiennent s'affichent
// toujours : le sanitizer garde s et text-transform), lien saisi dans une petite barre intégrée
// plutôt qu'une fenêtre système, chaque bouton utilisable au clavier et annoncé (aria-pressed).
const BOUTONS_FORMAT = [
  { label: 'G', title: 'Gras', commande: 'bold', style: 'font-weight:700' },
  { label: 'I', title: 'Italique', commande: 'italic', style: 'font-style:italic;font-family:Georgia,serif' },
  { label: 'S', title: 'Souligné', commande: 'underline', style: 'text-decoration:underline' },
];

// options : { libelle (nom lu par le lecteur d'écran), idLibelle (id d'une étiquette visible,
//             prioritaire), indication (texte gris affiché tant que la zone est vide) }
function creerEditeurRiche(conteneurId, options = {}) {
  const conteneur = document.getElementById(conteneurId);
  conteneur.classList.add('editeur-riche');
  conteneur.innerHTML = `
    <div class="toolbar-editeur" role="group" aria-label="Mise en forme du texte"></div>
    <div class="barre-lien-editeur" hidden>
      <input type="url" inputmode="url" autocomplete="off" placeholder="https://…" aria-label="Adresse du lien (https://…)">
      <button type="button" class="btn-valider-lien">Ajouter le lien</button>
      <button type="button" class="btn-retirer-lien" hidden>Retirer le lien</button>
      <button type="button" class="btn-annuler-lien" aria-label="Annuler" title="Annuler">✕</button>
    </div>
    <div class="zone-edition" contenteditable="true" role="textbox" aria-multiline="true"></div>
  `;
  const toolbar = conteneur.querySelector('.toolbar-editeur');
  const zone = conteneur.querySelector('.zone-edition');
  if (options.idLibelle) zone.setAttribute('aria-labelledby', options.idLibelle);
  else zone.setAttribute('aria-label', options.libelle || 'Texte');
  zone.dataset.indication = options.indication || 'Écrivez votre texte…';

  // Sélection sauvegardée avant qu'un contrôle (couleur, barre de lien, bouton au clavier) ne
  // prenne le focus et n'efface la sélection — indispensable pour que ça marche sur mobile.
  let rangeSauvegardee = null;
  const sauverSelection = () => {
    const sel = window.getSelection();
    if (sel.rangeCount && zone.contains(sel.anchorNode)) rangeSauvegardee = sel.getRangeAt(0).cloneRange();
  };
  const restaurerSelection = () => {
    if (!rangeSauvegardee) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(rangeSauvegardee);
  };
  // Élément (dans la zone) qui contient le curseur : sert aux boutons Sous-titre, Liste et Lien.
  const elementAuCurseur = (selecteur) => {
    const sel = window.getSelection();
    if (!sel.rangeCount || !zone.contains(sel.anchorNode)) return null;
    const noeud = sel.anchorNode.nodeType === Node.ELEMENT_NODE ? sel.anchorNode : sel.anchorNode.parentElement;
    const trouve = noeud?.closest(selecteur);
    return trouve && zone.contains(trouve) && trouve !== zone ? trouve : null;
  };
  const majZoneVide = () => {
    zone.classList.toggle('vide', !zone.textContent.trim() && !zone.querySelector('li'));
  };
  // Avant toute commande : le curseur revient là où l'élu l'avait laissé.
  const reprendreLaMain = () => {
    zone.focus();
    restaurerSelection();
  };

  const creerBouton = (texte, titre, action, style) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = texte;
    btn.title = titre;
    btn.setAttribute('aria-label', titre);
    if (style) btn.setAttribute('style', style);
    // mousedown + preventDefault : le tap ne retire pas le focus de la zone (sinon la sélection
    // disparaît sur mobile avant le clic). L'action elle-même est sur « click », pour marcher
    // aussi au clavier (Entrée ou Espace sur le bouton).
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      reprendreLaMain();
      action();
      sauverSelection();
      majEtatsBoutons();
      majZoneVide();
      zone.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return btn;
  };
  const groupe = (...elements) => {
    const g = document.createElement('span');
    g.className = 'groupe-outils-editeur';
    elements.forEach((el) => g.appendChild(el));
    toolbar.appendChild(g);
  };

  const boutonsFormat = BOUTONS_FORMAT.map(({ label, title, commande, style }) => {
    const btn = creerBouton(label, title, () => {
      document.execCommand('styleWithCSS', false, false);
      document.execCommand(commande, false);
    }, style);
    btn.dataset.commande = commande;
    btn.setAttribute('aria-pressed', 'false');
    return btn;
  });
  groupe(...boutonsFormat);

  // Sous-titre : la ligne du curseur devient un petit titre (h3) ; re-cliquer la rend normale.
  const btnSousTitre = creerBouton('Sous-titre', 'Sous-titre (petit titre dans le texte)', () => {
    document.execCommand('formatBlock', false, elementAuCurseur('h3') ? '<p>' : '<h3>');
  });
  btnSousTitre.classList.add('btn-texte-editeur');
  btnSousTitre.setAttribute('aria-pressed', 'false');
  const btnListe = creerBouton('• Liste', 'Liste à puces', () => {
    document.execCommand('insertUnorderedList', false);
  });
  btnListe.classList.add('btn-texte-editeur');
  btnListe.setAttribute('aria-pressed', 'false');
  groupe(btnSousTitre, btnListe);

  // Couleur : styleWithCSS(true) pour produire <span style="color:…"> (autorisé) plutôt
  // que <font color> (que execCommand génère par défaut et que le sanitizer supprime).
  const etiquetteCouleur = document.createElement('label');
  etiquetteCouleur.className = 'choix-couleur-editeur';
  etiquetteCouleur.title = 'Couleur du texte';
  etiquetteCouleur.innerHTML = '<span class="visuellement-cache">Couleur du texte</span><input type="color" value="#2C5F6E">';
  const inputCouleur = etiquetteCouleur.querySelector('input');
  inputCouleur.addEventListener('mousedown', sauverSelection);
  inputCouleur.addEventListener('change', () => {
    reprendreLaMain();
    document.execCommand('styleWithCSS', false, true);
    document.execCommand('foreColor', false, inputCouleur.value);
    document.execCommand('styleWithCSS', false, false);
    sauverSelection();
  });

  // Lien : petite barre sous les boutons. Sans texte sélectionné, l'adresse elle-même est insérée.
  const barreLien = conteneur.querySelector('.barre-lien-editeur');
  const champLien = barreLien.querySelector('input');
  const btnRetirerLien = barreLien.querySelector('.btn-retirer-lien');
  let lienEnCours = null;
  const fermerBarreLien = (rendreFocus = true) => {
    barreLien.hidden = true;
    champLien.removeAttribute('aria-invalid');
    btnLien.setAttribute('aria-expanded', 'false');
    if (rendreFocus) reprendreLaMain();
  };
  const btnLien = document.createElement('button');
  btnLien.type = 'button';
  btnLien.textContent = '🔗';
  btnLien.title = 'Ajouter un lien';
  btnLien.setAttribute('aria-label', 'Ajouter un lien');
  btnLien.setAttribute('aria-expanded', 'false');
  btnLien.addEventListener('mousedown', (e) => { e.preventDefault(); sauverSelection(); });
  btnLien.addEventListener('click', () => {
    if (!barreLien.hidden) { fermerBarreLien(); return; }
    lienEnCours = elementAuCurseur('a');
    champLien.value = lienEnCours?.getAttribute('href') || '';
    btnRetirerLien.hidden = !lienEnCours;
    barreLien.hidden = false;
    btnLien.setAttribute('aria-expanded', 'true');
    champLien.focus();
  });
  const validerLien = () => {
    let url = champLien.value.trim();
    if (!url) { fermerBarreLien(); return; }
    if (!/^https?:\/\//i.test(url)) url = `https://${url.replace(/^\/+/, '')}`;
    let valide = false;
    try { valide = new URL(url).hostname.includes('.'); } catch { /* adresse illisible */ }
    if (!valide) {
      champLien.setAttribute('aria-invalid', 'true');
      annoncer('Adresse invalide. Exemple : https://www.service-public.fr', true);
      champLien.focus();
      return;
    }
    fermerBarreLien();
    if (lienEnCours) {
      lienEnCours.setAttribute('href', url);
    } else if (window.getSelection().isCollapsed) {
      document.execCommand('insertHTML', false, `<a href="${escapeAttr(url).replace(/"/g, '&quot;')}">${echapperTexte(url)}</a>&nbsp;`);
    } else {
      document.execCommand('createLink', false, url);
    }
    sauverSelection();
    majEtatsBoutons();
    zone.dispatchEvent(new Event('input', { bubbles: true }));
  };
  barreLien.querySelector('.btn-valider-lien').addEventListener('click', validerLien);
  barreLien.querySelector('.btn-annuler-lien').addEventListener('click', () => fermerBarreLien());
  btnRetirerLien.addEventListener('click', () => {
    if (lienEnCours) {
      const contenu = document.createDocumentFragment();
      while (lienEnCours.firstChild) contenu.appendChild(lienEnCours.firstChild);
      lienEnCours.replaceWith(contenu);
    }
    fermerBarreLien();
    majEtatsBoutons();
    zone.dispatchEvent(new Event('input', { bubbles: true }));
  });
  champLien.addEventListener('input', () => champLien.removeAttribute('aria-invalid'));
  champLien.addEventListener('keydown', (e) => {
    // Entrée ne doit pas envoyer le formulaire ; Échap ferme la barre, pas toute la fenêtre.
    if (e.key === 'Enter') { e.preventDefault(); validerLien(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermerBarreLien(); }
  });
  groupe(etiquetteCouleur, btnLien);

  function majEtatsBoutons() {
    const etat = (btn, actif) => {
      btn.classList.toggle('actif', actif);
      btn.setAttribute('aria-pressed', String(actif));
    };
    boutonsFormat.forEach((btn) => {
      let actif = false;
      try { actif = document.queryCommandState(btn.dataset.commande); } catch { /* non supporté */ }
      etat(btn, actif && zone.contains(window.getSelection().anchorNode));
    });
    etat(btnSousTitre, !!elementAuCurseur('h3'));
    etat(btnListe, !!elementAuCurseur('li'));
    btnLien.classList.toggle('actif', !!elementAuCurseur('a'));
  }

  // Suivi du curseur seulement pendant la saisie (un écouteur global par éditeur ouvert serait
  // laissé derrière à chaque fermeture de fenêtre).
  const surSelection = () => { sauverSelection(); majEtatsBoutons(); };
  zone.addEventListener('focus', () => {
    // Entrée dans un sous-titre ou à la fin d'une liste : le navigateur crée un paragraphe <p>
    // (gardé par le sanitizer) plutôt qu'un <div> (qu'il supprimerait).
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* ancien navigateur */ }
    document.addEventListener('selectionchange', surSelection);
  });
  zone.addEventListener('blur', () => document.removeEventListener('selectionchange', surSelection));
  zone.addEventListener('input', majZoneVide);

  // Entrée = saut de ligne simple (<br>) : évite les <div>/<p> que les navigateurs insèrent par
  // défaut. Exceptions : dans une liste (nouvelle puce ; Entrée sur une puce vide sort de la
  // liste) et dans un sous-titre (on repasse en texte normal), le comportement natif est le bon.
  zone.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    if (!e.shiftKey && elementAuCurseur('li, h3')) return;
    e.preventDefault();
    document.execCommand('insertLineBreak');
  });

  // Collage : sans ce traitement, le navigateur insère le HTML brut du presse-papier
  // (souvent très verbeux depuis Word/Google Docs) tel quel, que le sanitizer serveur
  // dépouille ensuite à l'aveugle. On nettoie donc nous-mêmes vers les seules balises que
  // l'éditeur sait représenter (listes et titres compris).
  zone.addEventListener('paste', (e) => {
    e.preventDefault();
    const html = e.clipboardData?.getData('text/html');
    const texte = e.clipboardData?.getData('text/plain') ?? '';
    const htmlPropre = html ? nettoyerHtmlColle(html) : echapperTexte(texte).replace(/\r?\n/g, '<br>');
    document.execCommand('insertHTML', false, htmlPropre);
    sauverSelection();
    majZoneVide();
  });

  majZoneVide();
  return {
    zone,
    // Normalise les balises que certains navigateurs génèrent (<strong>/<em>/<strike>/<div>)
    // vers celles autorisées par le sanitizer serveur (<b>/<i>/<s>/<p>). Texte vide → ''.
    // Le passage par un élément détaché remet d'aplomb les imbrications que l'édition peut
    // créer (une liste dans un paragraphe) : le HTML enregistré est celui qu'on affichera.
    getHtml: () => {
      if (!zone.textContent.trim()) return '';
      const remis = document.createElement('div');
      remis.innerHTML = zone.innerHTML.replace(/<div\b[^>]*>/gi, '<p>').replace(/<\/div>/gi, '</p>');
      return remis.innerHTML
        .replace(/<(\/?)strong\b[^>]*>/gi, '<$1b>')
        .replace(/<(\/?)em\b[^>]*>/gi, '<$1i>')
        .replace(/<(\/?)strike\b[^>]*>/gi, '<$1s>')
        .replace(/<p\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/p>/gi, '<br>')
        .replace(/<br\s*\/?>\s*(<\/(?:p|li|h3)>)/gi, '$1')
        .replace(/(?:<br\s*\/?>\s*)+(<(?:ul|h3)>)/gi, '$1')
        .replace(/(?:<br\s*\/?>\s*)+$/i, '');
    },
    setHtml: (html) => { zone.innerHTML = html; majZoneVide(); },
    clear: () => { zone.innerHTML = ''; majZoneVide(); },
  };
}

function echapperTexte(texte) {
  return texte.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
}

// Balises inline qu'un texte collé peut porter et que l'éditeur sait représenter.
const BALISES_INLINE_COLLAGE = { b: 'b', strong: 'b', i: 'i', em: 'i', u: 'u', s: 's', strike: 's' };
// Éléments de bloc (paragraphe, cellule, citation...) : leur contenu devient une ligne à part.
// Les titres deviennent des sous-titres (h3) et les listes (même numérotées) des listes à puces.
const BALISES_BLOC_COLLAGE = new Set(['p', 'div', 'h5', 'h6', 'tr', 'blockquote']);
const BALISES_TITRE_COLLAGE = new Set(['h1', 'h2', 'h3', 'h4']);

function nettoyerNoeudColle(noeud) {
  if (noeud.nodeType === Node.TEXT_NODE) return echapperTexte(noeud.textContent);
  if (noeud.nodeType !== Node.ELEMENT_NODE) return '';

  const tag = noeud.tagName.toLowerCase();
  if (tag === 'style' || tag === 'script') return '';
  const enfants = Array.from(noeud.childNodes).map(nettoyerNoeudColle).join('');

  if (tag === 'br') return '<br>';

  if (tag === 'a') {
    const href = noeud.getAttribute('href') || '';
    return /^https?:\/\//i.test(href) ? `<a href="${href.replace(/"/g, '&quot;')}">${enfants}</a>` : enfants;
  }

  if (BALISES_TITRE_COLLAGE.has(tag)) {
    const texte = enfants.replace(/<(?!\/?(?:a|i|u)\b)[^>]*>/gi, '').trim(); // pas de gras dans un titre
    return texte ? `<h3>${texte}</h3>` : '';
  }
  if (tag === 'ul' || tag === 'ol') {
    const puces = Array.from(noeud.children).filter((el) => el.tagName === 'LI').map(nettoyerNoeudColle).join('');
    return puces ? `<ul>${puces}</ul>` : enfants;
  }

  let html = enfants;
  // Beaucoup d'éditeurs (Word, Google Docs) expriment gras/italique/souligné/couleur en
  // style inline plutôt qu'en balise sémantique — on les détecte dans les deux cas.
  if (tag in BALISES_INLINE_COLLAGE) html = `<${BALISES_INLINE_COLLAGE[tag]}>${html}</${BALISES_INLINE_COLLAGE[tag]}>`;
  if (/^(bold|[6-9]00)$/.test(noeud.style?.fontWeight || '')) html = `<b>${html}</b>`;
  if (noeud.style?.fontStyle === 'italic') html = `<i>${html}</i>`;
  const decoration = `${noeud.style?.textDecorationLine || ''} ${noeud.style?.textDecoration || ''}`;
  if (/underline/.test(decoration)) html = `<u>${html}</u>`;
  if (/line-through/.test(decoration)) html = `<s>${html}</s>`;
  if (noeud.style?.color) html = `<span style="color:${noeud.style.color}">${html}</span>`;

  if (tag === 'li') return `<li>${html.replace(/(?:<br>\s*)+$/i, '')}</li>`;
  if (BALISES_BLOC_COLLAGE.has(tag) && html) html += '<br>';
  return html;
}

// Convertit le HTML du presse-papier vers les seules balises que l'éditeur représente : listes
// et titres gardés, autres blocs (paragraphes, cellules...) remplacés par des retours à la ligne.
function nettoyerHtmlColle(html) {
  const conteneur = document.createElement('div');
  conteneur.innerHTML = html;
  const resultat = Array.from(conteneur.childNodes).map(nettoyerNoeudColle).join('');
  return resultat
    .replace(/(?:<br>\s*)+(<(?:h3|ul)>)/gi, '$1') // un bloc commence déjà à la ligne
    .replace(/(<\/(?:h3|ul)>)(?:\s*<br>)+/gi, '$1')
    .replace(/(?:<br>\s*){3,}/gi, '<br><br>')
    .replace(/^(?:<br>\s*)+/i, '')
    .replace(/(?:<br>\s*)+$/i, '');
}
