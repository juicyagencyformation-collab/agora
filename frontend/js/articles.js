// frontend/js/articles.js
let editeurArticleActuel;
let choixSondageCompteur = 0;
let filtreCategorieActuel = null;
let filtreSourceActu = '';
let modeArchivesActu = false;

const LABELS_CATEGORIE_ARTICLE = {
  vie_village: 'Vie du village',
  projets_travaux: 'Projets & travaux',
  environnement: 'Environnement',
  agenda: 'Agenda',
  info_pratique: 'Info pratique',
};

async function chargerArticles(section = 'actualites', curseur = null) {
  if (filtreSourceActu === 'autour') return chargerActusAutour();
  const url = new URL(`${window.API_BASE}/${window.COMMUNE_SLUG}/actus`, window.location.origin);
  url.searchParams.set('section', section);
  if (filtreCategorieActuel) url.searchParams.set('categorie', filtreCategorieActuel);
  if (filtreSourceActu) url.searchParams.set('source', filtreSourceActu);
  if (modeArchivesActu) url.searchParams.set('archives', 'true');
  if (curseur) url.searchParams.set('curseur', curseur);
  const res = await appelApi(url);
  if (!res.ok) return;
  const { articles } = await res.json();
  // Menu « Tout / Mairie / Associations » : seulement là où l'annuaire (offre payante) est actif.
  const selectSource = document.getElementById('filtre-source-articles');
  if (selectSource) selectSource.hidden = typeof ongletsVerrouilles !== 'undefined' && ongletsVerrouilles.has('annuaire');
  const conteneur = document.getElementById('liste-articles');
  conteneur.innerHTML = '';
  ajouterBoutonHistoriqueActus();
  if (!articles.length) {
    conteneur.innerHTML = modeArchivesActu
      ? `<p class="dechets-vide">Aucune actualité archivée.</p>`
      : `<p class="dechets-vide">Aucun article dans cette catégorie pour l'instant.</p>`;
  }
  articles.forEach((a, i) => renderArticle(a, i === 0 && !modeArchivesActu));
}

function initToggleArchivesActu() {
  const btn = document.getElementById('btn-toggle-archives-actu');
  if (!btn) return;
  btn.addEventListener('click', () => {
    modeArchivesActu = !modeArchivesActu;
    btn.textContent = modeArchivesActu ? '← Actualités' : '🗄️ Archives';
    chargerArticles();
  });
}

// Ouvre un article précis (venant d'un lien de notification) : le trouve dans la liste
// déjà rendue, le déplie, et fait défiler la page jusqu'à lui.
function ouvrirArticleParId(id) {
  const carte = document.querySelector(`[data-article-id="${id}"]`);
  if (!carte) return;
  carte.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const zoneDepliee = carte.querySelector('.contenu-article-deplie');
  if (zoneDepliee?.hidden) carte.querySelector('.entete-article-compact').click();
}

function initFiltresCategorieArticle() {
  const zone = document.getElementById('filtres-categorie-articles');
  if (!zone) return;
  zone.innerHTML = `<button class="filtre-categorie-btn active" data-cat="">Tout</button>` +
    Object.entries(LABELS_CATEGORIE_ARTICLE).map(([cle, label]) =>
      `<button class="filtre-categorie-btn" data-cat="${cle}">${label}</button>`
    ).join('');

  zone.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      zone.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      filtreCategorieActuel = btn.dataset.cat || null;
      chargerArticles();
    });
  });

  // Menu déroulant (sobriété) plutôt qu'une rangée de boutons de plus.
  const selectSource = document.createElement('select');
  selectSource.id = 'filtre-source-articles';
  selectSource.className = 'filtre-source-articles';
  selectSource.setAttribute('aria-label', 'Filtrer par source');
  selectSource.title = 'Filtrer par source';
  selectSource.innerHTML = `<option value="">Toutes sources</option>
    <option value="mairie">🏛️ La mairie</option>
    <option value="associations">🤝 Associations et commerces</option>
    <option value="autour">🗺️ Autour de nous (communes voisines)</option>`;
  selectSource.addEventListener('change', () => { filtreSourceActu = selectSource.value; chargerArticles(); });
  // Rangé dans la ligne d'outils, sous les catégories (2026-11-30).
  const outils = document.getElementById('outils-actus');
  if (outils) outils.prepend(selectSource); else zone.before(selectSource);
}

// enGrand : la première actualité (bannière photo) ; les suivantes avec photo en bandeau pleine
// largeur moins haut, titre dessous (2026-12-16, choix de Léandre : « j'aime bien en photo pleine »,
// remplace la vignette de la maquette du 2026-11-30) ; sans photo, et dans les archives (outil de
// gestion), en lignes compactes.
function renderArticle(article, enGrand = false) {
  const conteneur = document.getElementById('liste-articles');
  const el = document.createElement('article');
  el.className = 'carte-article-compacte';
  el.dataset.articleId = article.id;

  const miniature = article.images?.[0]?.url;
  const dateAffichee = new Date(article.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

  const libelleCategorie = LABELS_CATEGORIE_ARTICLE[article.categorie] ?? article.categorie;
  // Publié au nom d'une association / d'un commerce : son nom remplace la catégorie (jamais le nom de la personne).
  const libelleBadge = article.association ? `${iconeFiche(article.association.categorie)} ${escapeAttr(article.association.nom)}` : libelleCategorie;
  const badgeMasque = article.statut !== 'masquee' ? ''
    : article.motif_retrait
      ? `<span class="badge-categorie-article badge-retire">🚫 Retiré : ${escapeAttr(article.motif_retrait)}</span>`
      : '<span class="badge-categorie-article badge-masque">⚠️ Masqué (signalé)</span>';

  const enBandeau = miniature && !enGrand && !modeArchivesActu;
  el.innerHTML = miniature && enGrand ? `
    <button type="button" class="entete-article-compact entete-article-banniere">
      <img src="${miniature}" class="banniere-article-img" loading="lazy" alt="">
      <span class="badge-categorie-article badge-categorie-banniere">${libelleBadge}</span>
      <div class="banniere-article-degrade"></div>
      <div class="banniere-article-texte">
        ${badgeMasque}
        <h3 class="titre-article-banniere">${escapeAttr(article.titre)}</h3>
        <span class="date-article-banniere">${dateAffichee}${article.deja_lu ? ' · lu ✓' : ''}</span>
      </div>
    </button>
    <div class="contenu-article-deplie" hidden></div>
  ` : enBandeau ? `
    <button type="button" class="entete-article-compact ligne-actu-photo">
      <img src="${escapeAttr(miniature)}" class="bandeau-ligne-actu" loading="lazy" alt="">
      <div class="texte-entete-article">
        <span class="badge-categorie-article ${article.association ? 'badge-association' : ''}">${libelleBadge}</span>${badgeMasque}
        <h3 class="titre-article-compact">${escapeAttr(article.titre)}</h3>
        <span class="date-article-compact">${dateAffichee}${article.deja_lu ? ' · lu ✓' : ''}</span>
      </div>
    </button>
    <div class="contenu-article-deplie" hidden></div>
  ` : `
    <button type="button" class="entete-article-compact ligne-actu">
      ${miniature ? `<img src="${escapeAttr(miniature)}" class="vignette-ligne-actu" loading="lazy" alt="">` : ''}
      <div class="texte-entete-article">
        <span class="badge-categorie-article ${article.association ? 'badge-association' : ''}">${libelleBadge}</span>${badgeMasque}
        <h3 class="titre-article-compact">${escapeAttr(article.titre)}</h3>
        <span class="date-article-compact">${dateAffichee}${article.deja_lu ? ' · lu ✓' : ''}</span>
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
      remplirContenuDeplie(zoneDepliee, article);
      zoneDepliee.dataset.rempli = 'true';
      if (!article.deja_lu) {
        appelApi(`/${window.COMMUNE_SLUG}/actus/${article.id}/lu`, { method: 'POST' })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => data && traiterRecompense(data));
      }
    }
  });

  conteneur.appendChild(el);
}

function remplirContenuDeplie(zone, article) {
  zone.innerHTML = `
    <div class="contenu-article">${linkifierHtmlRiche(article.contenu_html)}</div>
    <div class="images-article"></div>
    <div class="sondage-article"></div>
  `;

  const zoneImages = zone.querySelector('.images-article');
  article.images.forEach((img) => {
    const imgEl = document.createElement('img');
    imgEl.src = img.url;
    imgEl.loading = 'lazy';
    imgEl.className = 'miniature-article';
    rendrePhotoAgrandissable(imgEl, img.url, img.texte_alternatif, article.titre);
    zoneImages.appendChild(imgEl);
  });

  if (article.fichier_pv_url && article.fichier_pv_type === 'pdf') {
    zone.insertAdjacentHTML('beforeend', htmlLienPdf(article.fichier_pv_url, 'Ouvrir le document', article.titre, !article.association));
  }

  if (article.sondage) {
    zone.querySelector('.sondage-article').appendChild(renderSondageArticle(article.sondage, article.id));
  }

  const estGestionnaireActu = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);

  // Commune éditoriale uniquement : lien public /lire/<id> à coller sur Facebook/Instagram
  // (lisible sans compte, renvoie vers /rejoindre — jamais vers l'appli d'une commune précise).
  if (window.COMMUNE_SLUG === 'plateforme-agora' && estGestionnaireActu && article.statut !== 'masquee') {
    const btnLienPublic = document.createElement('button');
    btnLienPublic.type = 'button';
    btnLienPublic.className = 'lien-discret';
    btnLienPublic.textContent = '🔗 Copier le lien public (Facebook, Instagram)';
    btnLienPublic.addEventListener('click', async () => {
      const lien = `${window.location.origin}/lire/${article.id}`;
      try { await navigator.clipboard.writeText(lien); afficherToastMessage('Lien public copié.', 'succes'); }
      catch { afficherToastMessage(lien, 'info'); }
    });
    zone.appendChild(btnLienPublic);
  }

  // Règle n°4 : une actualité d'association se signale (masquée aussitôt, revue par la mairie).
  if (article.signalable && !article.peut_gerer && article.statut !== 'masquee') {
    const btnSignaler = document.createElement('button');
    btnSignaler.type = 'button';
    btnSignaler.className = 'lien-discret';
    btnSignaler.textContent = '🚩 Signaler cette publication';
    btnSignaler.addEventListener('click', async () => {
      if (!confirm('Signaler cette publication ? Elle sera masquée le temps que la mairie la vérifie.')) return;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/actus/${article.id}/signaler`, { method: 'POST' });
      if (res.ok) { afficherToastMessage('Merci, la mairie va vérifier cette publication.'); chargerArticles(); }
    });
    zone.appendChild(btnSignaler);
  }

  // Revue de la mairie (règle n°4) : rétablir, ou confirmer le retrait d'un contenu signalé en
  // donnant le motif (envoyé à l'auteur). Une publication visible se retire aussi en 2 clics.
  if (article.statut === 'masquee' && estGestionnaireActu) {
    const barRevue = document.createElement('div');
    barRevue.className = 'actions-admin';
    barRevue.innerHTML = `<button data-action="retablir">✓ Rétablir${article.motif_retrait ? '' : ' (signalement non fondé)'}</button>
      ${article.motif_retrait ? '' : '<button data-action="retirer">🚫 Confirmer le retrait…</button>'}`;
    barRevue.querySelector('[data-action="retablir"]').addEventListener('click', async () => {
      await appelApi(`/${window.COMMUNE_SLUG}/actus/${article.id}/restaurer`, { method: 'PATCH' });
      chargerArticles();
    });
    barRevue.querySelector('[data-action="retirer"]')?.addEventListener('click', () => ouvrirModaleRetrait('actus', article, chargerArticles));
    zone.appendChild(barRevue);
  } else if (article.signalable && estGestionnaireActu) {
    const btnRetirer = document.createElement('button');
    btnRetirer.type = 'button';
    btnRetirer.className = 'lien-discret';
    btnRetirer.textContent = '🚫 Retirer cette publication…';
    btnRetirer.addEventListener('click', () => ouvrirModaleRetrait('actus', article, chargerArticles));
    zone.appendChild(btnRetirer);
  }

  if (estGestionnaireActu || article.peut_gerer) {
    const bar = document.createElement('div');
    bar.className = 'actions-admin';
    const labelArchive = article.archive ? 'Restaurer' : 'Archiver';
    bar.innerHTML = `<button data-action="modifier">Modifier</button><button data-action="archive-toggle">${labelArchive}</button><button data-action="supprimer">Supprimer</button>`;
    bar.querySelector('[data-action="supprimer"]').addEventListener('click', async () => {
      if (!confirm('Supprimer cet article et ses images ?')) return;
      if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/actus/${article.id}`, 'Article supprimé.')) return;
      chargerArticles();
    });
    bar.querySelector('[data-action="archive-toggle"]').addEventListener('click', async () => {
      await appelApi(`/${window.COMMUNE_SLUG}/actus/${article.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archive: !article.archive }),
      });
      chargerArticles();
    });
    bar.querySelector('[data-action="modifier"]').addEventListener('click', () => ouvrirModaleEditionArticle(article));
    zone.appendChild(bar);
  }
}

// Vote : le sondage est remplacé SUR PLACE par les résultats renvoyés (2026-12-03). Avant, toute la
// liste était rechargée et la carte de l'actu se refermait à chaque choix.
function renderSondageArticle(sondage, articleId) {
  const bloc = renderSondageJoli({
    id: `article-${sondage.id}`,
    question: sondage.question,
    choix: sondage.choix || [],
    totalVotes: sondage.total_votes || 0,
    mesVotes: sondage.mes_votes || [],
    multiChoix: sondage.multi_choix,
    onVoter: async (choix_ids) => {
      const res = await appelApi(`/${window.COMMUNE_SLUG}/actus/${articleId}/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choix_ids }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.sondage) {
        afficherToastMessage(typeof data?.erreur === 'string' ? data.erreur : 'Vote non enregistré, réessayez.', 'erreur');
        return;
      }
      Object.assign(sondage, data.sondage); // l'actu garde les bons résultats si on la replie/déplie
      bloc.replaceWith(renderSondageArticle(sondage, articleId));
    },
  });
  return bloc;
}

// ── Modal de création ──

function initFormulaireArticle() {
  const btn = document.getElementById('btn-ouvrir-creation-article');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleCreationArticle());
  initFiltresCategorieArticle();
  initToggleArchivesActu();
}

// Bloc "sondage" réutilisé par la création ET l'édition d'article — mêmes id, sans risque
// de collision puisqu'une seule modale est ouverte à la fois (querySelector scopé à `corps`).
function htmlBlocSondageArticle() {
  return `
    <button type="button" id="btn-ajouter-sondage-modale" style="background:transparent;color:var(--eau);border:1.5px solid var(--eauL);">+ Ajouter un sondage</button>
    <div id="zone-sondage-article-modale" style="display:none;margin-top:10px;">
      <input type="text" id="question-sondage-article-modale" placeholder="Question du sondage" maxlength="200">
      <label style="font-size:13px;color:var(--roseau);"><input type="checkbox" id="multi-choix-sondage-modale"> Plusieurs réponses possibles</label>
      <div id="liste-choix-sondage-modale"></div>
      <button type="button" id="btn-ajouter-choix-modale" style="background:transparent;color:var(--eau);border:1.5px solid var(--eauL);font-size:12px;padding:6px 10px;">+ Ajouter un choix</button>
      <label class="label-champ-edition">Date de clôture (optionnel)</label>
      <input type="datetime-local" id="closes-at-sondage-article-modale">
      <button type="button" id="btn-retirer-sondage-modale" style="display:none;background:transparent;color:var(--rouge);border:1.5px solid var(--eauL);font-size:12px;padding:6px 10px;margin-top:8px;">🗑️ Retirer ce sondage</button>
    </div>
  `;
}

// Titre et catégorie, avec leur titre de section (même présentation en création et en modification).
function htmlChampsTitreCategorieArticle(prefixe, article = null) {
  return `
      <label class="label-champ-edition" for="titre-${prefixe}">Titre</label>
      <input type="text" id="titre-${prefixe}" placeholder="Ex. : Mairie fermée le 24 décembre" maxlength="200" required value="${article ? escapeAttr(article.titre) : ''}">
      <label class="label-champ-edition" for="categorie-${prefixe}">Catégorie</label>
      <select id="categorie-${prefixe}">
        ${Object.entries(LABELS_CATEGORIE_ARTICLE).map(([cle, label]) =>
          `<option value="${cle}" ${article?.categorie === cle ? 'selected' : ''}>${label}</option>`).join('')}
      </select>`;
}

// Photos et PDF : deux tuiles côte à côte (rendues par ameliorerChampsFichier, utils.js), les
// photos choisies s'affichent dessous, chacune avec sa description.
function htmlPiecesJointesArticle(prefixe, avecPdfExistant = false) {
  return `
      <span class="label-champ-edition">Photos et document <span class="mention-optionnel">(facultatif)</span></span>
      <div class="rangee-tuiles-fichier">
        <input type="file" id="image-${prefixe}" accept="image/*" multiple data-libelle="Ajouter des photos" data-aide="10 au maximum">
        <input type="file" id="pdf-${prefixe}" accept="application/pdf" data-libelle="${avecPdfExistant ? 'Remplacer le PDF' : 'Joindre un PDF'}" data-aide="15 Mo maximum">
      </div>
      <div id="apercu-images-${prefixe}" class="apercu-images-modale"></div>`;
}

function htmlFormulaireArticle(ficheIdPreselection = '') {
  // La mairie publie en son nom ou pour une association ; un responsable, seulement pour la sienne.
  const estGestionnaireActu = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  return `
    <form id="form-modale-article" class="formulaire-article">
      ${htmlChampPublierPour('article-modale', estGestionnaireActu ? '🏛️ La mairie' : null, ficheIdPreselection)}
      ${htmlChampsTitreCategorieArticle('article-modale')}
      <div class="entete-champ-texte">
        <span class="label-champ-edition" id="libelle-texte-article-modale">Texte</span>
        ${htmlVoletAideRedaction()}
      </div>
      <div id="editeur-article-modale"></div>
      ${htmlPiecesJointesArticle('article-modale')}
      ${htmlBlocSondageArticle()}
      <button type="submit" class="btn-publier-article">Publier</button>
      ${htmlLienCharte()}
    </form>
  `;
}

// options.ficheId : ouverte depuis la vitrine d'une association (annuaire.js), présélectionnée.
async function ouvrirModaleCreationArticle(options = {}) {
  // Responsable d'une fiche : charte de publication lue avant la première publication (migration 123).
  if (!(await exigerCharteAvantPublication(() => ouvrirModaleCreationArticle(options)))) return;
  const overlay = ouvrirModaleFormulaire('Publier un article', htmlFormulaireArticle(options.ficheId || ''));
  const corps = overlay.querySelector('.corps-modale-formulaire');
  editeurArticleActuel = creerEditeurRiche('editeur-article-modale', { idLibelle: 'libelle-texte-article-modale', indication: 'Écrivez votre article…' });
  choixSondageCompteur = 0;
  initVoletAideRedaction(corps, {
    editeur: editeurArticleActuel,
    zoneEditeur: editeurArticleActuel.zone,
    inputTitre: corps.querySelector('#titre-article-modale'),
    selectCategorie: corps.querySelector('#categorie-article-modale'),
    selectPublierPour: corps.querySelector('#publier-pour-article-modale'),
  });

  const inputImages = corps.querySelector('#image-article-modale');
  const apercu = corps.querySelector('#apercu-images-article-modale');
  // Chaque photo choisie avec son champ « Que montre la photo ? » (accessibilité, lot 3).
  inputImages.addEventListener('change', () => afficherApercuPhotosDecrites(apercu, inputImages.files, 10));

  initBlocSondageArticle(corps);

  corps.querySelector('#form-modale-article').addEventListener('submit', async (e) => {
    e.preventDefault();
    await soumettreArticleModale(corps, overlay);
  });
}

// sondageExistant fourni = édition d'un article qui a déjà un sondage : la zone s'ouvre
// pré-remplie, et "+ Ajouter un sondage" cède la place à "Retirer ce sondage". Sinon
// (création, ou édition d'un article sans sondage) : zone repliée, bouton "+" classique.
// Distinct du simple repli visuel : seul le clic sur "Retirer" marque le sondage pour
// suppression à l'enregistrement (voir lireSondageDuFormulaire) — replier puis rouvrir la
// zone ne doit jamais effacer un sondage existant par erreur.
function initBlocSondageArticle(corps, sondageExistant = null) {
  const zone = corps.querySelector('#zone-sondage-article-modale');
  const btnAjouterSondage = corps.querySelector('#btn-ajouter-sondage-modale');
  const btnRetirer = corps.querySelector('#btn-retirer-sondage-modale');

  const afficherZone = () => {
    zone.style.display = 'block';
    btnAjouterSondage.style.display = 'none';
    btnRetirer.style.display = 'inline-block';
  };
  const masquerZone = () => {
    zone.style.display = 'none';
    btnAjouterSondage.style.display = 'inline-block';
  };

  btnAjouterSondage.addEventListener('click', () => {
    afficherZone();
    if (corps.querySelectorAll('.ligne-choix-sondage-modale').length === 0) {
      ajouterChoixSondageModale(corps);
      ajouterChoixSondageModale(corps);
    }
  });
  corps.querySelector('#btn-ajouter-choix-modale').addEventListener('click', () => ajouterChoixSondageModale(corps));
  btnRetirer.addEventListener('click', () => {
    if (!confirm('Retirer ce sondage de l\'article ? Les votes déjà exprimés seront perdus à l\'enregistrement.')) return;
    masquerZone();
  });

  if (sondageExistant) {
    afficherZone();
    corps.querySelector('#question-sondage-article-modale').value = sondageExistant.question;
    corps.querySelector('#multi-choix-sondage-modale').checked = !!sondageExistant.multi_choix;
    corps.querySelector('#closes-at-sondage-article-modale').value = isoVersDatetimeLocal(sondageExistant.closes_at);
    sondageExistant.choix.forEach((ch) => ajouterChoixSondageModale(corps, ch.label, ch.id));
  }
}

// texte/id fournis = choix existant (édition, préserve ses votes) ; sinon ligne vide (création).
function ajouterChoixSondageModale(corps, texte = '', id = '') {
  choixSondageCompteur++;
  const conteneur = corps.querySelector('#liste-choix-sondage-modale');
  const ligne = document.createElement('div');
  ligne.className = 'ligne-choix-sondage-modale';
  ligne.dataset.choixId = id;
  ligne.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:6px;';
  ligne.innerHTML = `
    <input type="text" class="choix-sondage-modale-input" placeholder="Choix ${choixSondageCompteur}" maxlength="120" value="${escapeAttr(texte)}" style="flex:1;margin:0;">
    <button type="button" class="btn-retirer-choix-sondage" title="Retirer ce choix" style="background:transparent;color:var(--rouge);border:1.5px solid var(--eauL);font-size:12px;padding:6px 9px;flex-shrink:0;">✕</button>
  `;
  ligne.querySelector('.btn-retirer-choix-sondage').addEventListener('click', () => {
    if (conteneur.children.length <= 2) { alert('Un sondage doit avoir au moins 2 choix.'); return; }
    ligne.remove();
  });
  conteneur.appendChild(ligne);
}

// Lit l'état du bloc sondage d'une modale (création ou édition) : null si la zone est fermée
// ou incomplète (moins de 2 choix), sinon l'objet prêt à envoyer au serveur.
function lireSondageDuFormulaire(corps) {
  const zoneSondage = corps.querySelector('#zone-sondage-article-modale');
  if (zoneSondage.style.display === 'none') return null;

  const question = corps.querySelector('#question-sondage-article-modale').value.trim();
  const multi_choix = corps.querySelector('#multi-choix-sondage-modale').checked;
  const closesAtSaisi = corps.querySelector('#closes-at-sondage-article-modale').value;
  const choix = [...corps.querySelectorAll('.ligne-choix-sondage-modale')]
    .map((ligne) => ({
      id: ligne.dataset.choixId || undefined,
      label: ligne.querySelector('.choix-sondage-modale-input').value.trim(),
    }))
    .filter((ch) => ch.label);

  if (!question || choix.length < 2) return null;
  return { question, multi_choix, choix, closes_at: closesAtSaisi ? new Date(closesAtSaisi).toISOString() : null };
}

// Réutilise la route déjà en place pour le compte-rendu de conseil (worker/src/routes/actus.ts,
// /actus/pv-upload — PDF/JPEG/PNG jusqu'à 15 Mo), étendue ici au formulaire d'article classique.
// undefined (pas null) si aucun fichier choisi, pour ne jamais écraser un PDF déjà joint lors
// d'une édition où l'utilisateur n'a rien changé sur ce champ.
async function uploaderPdfArticle(fichier) {
  if (!fichier) return undefined;
  if (fichier.size > 15 * 1024 * 1024) {
    afficherToastMessage('PDF trop volumineux (15 Mo maximum) — article publié sans.', 'erreur');
    return undefined;
  }
  try {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/actus/pv-upload`, {
      method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
    });
    if (!res.ok) throw new Error();
    return await res.json();
  } catch {
    afficherToastMessage('Échec de l\'envoi du PDF — article publié sans.', 'erreur');
    return undefined;
  }
}

async function soumettreArticleModale(corps, overlay) {
  const titre = corps.querySelector('#titre-article-modale').value.trim();
  const categorie = corps.querySelector('#categorie-article-modale').value;
  const contenuHtml = nettoyerHtmlAideRedaction(editeurArticleActuel.getHtml());
  if (!titre) return;
  if (!contenuHtml) {
    signalerChampInvalide(editeurArticleActuel.zone, 'Le texte est vide : écrivez l’article avant de le publier.');
    return;
  }
  if (articleContientACompleter(titre, contenuHtml)) {
    const alerte = corps.querySelector('#alerte-a-completer');
    alerte.hidden = false;
    alerte.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }

  // Partage avec les communes voisines : demandé au moment de publier (2026-12-15), plutôt
  // qu'une case qu'on oublie. « Chez nous seulement » est le premier choix ; fermer = annuler.
  const partageAutour = await demanderPartageVoisins();
  if (partageAutour === null) return;

  const boutonSubmit = corps.querySelector('button[type="submit"]');
  boutonSubmit.disabled = true;
  boutonSubmit.textContent = 'Publication…';

  const fichiers = [...corps.querySelector('#image-article-modale').files].slice(0, 10);
  const photos = await envoyerPhotosDecrites(fichiers,
    lireDescriptionsPhotos(corps.querySelector('#apercu-images-article-modale')), `/${window.COMMUNE_SLUG}/actus/upload`);

  const sondage = lireSondageDuFormulaire(corps);
  const fichierPv = await uploaderPdfArticle(corps.querySelector('#pdf-article-modale').files[0]);

  // Réseau coupé (fetch rejette) : le bouton ne doit pas rester bloqué sur « Publication… ».
  const res = await appelApi(`/${window.COMMUNE_SLUG}/actus`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      section: 'actualites', categorie, titre, contenu_html: contenuHtml, sondage,
      image_r2_keys: photos.cles, images_textes_alternatifs: photos.textes,
      fichier_pv_url: fichierPv?.url, fichier_pv_type: fichierPv?.type,
      fiche_id: lireChampPublierPour(corps, 'article-modale'),
      partage_autour: partageAutour,
    }),
  }).catch(() => null);
  boutonSubmit.disabled = false;
  boutonSubmit.textContent = 'Publier';

  if (!res) {
    afficherToastMessage('Connexion impossible : l’article n’a pas été publié. Vérifiez le réseau et réessayez.', 'erreur');
  } else if (res.ok) {
    effacerBrouillonAideRedaction();
    fermerModaleFormulaire(overlay);
    afficherToastMessage(partageAutour ? 'Article publié et partagé avec les communes voisines.' : 'Article publié.', 'succes');
    chargerArticles();
  } else {
    const data = await res.json().catch(() => ({}));
    alert(texteErreur(data, 'Erreur de publication'));
  }
}

// ── Modal d'édition ──

function ouvrirModaleEditionArticle(article) {
  const html = `
    <form id="form-modale-edition-article" class="formulaire-article">
      ${htmlChampsTitreCategorieArticle('edition-article-modale', article)}
      <span class="label-champ-edition" id="libelle-texte-edition-article-modale">Texte</span>
      <div id="editeur-edition-article-modale"></div>
      ${(article.images || []).length || article.fichier_pv_url ? `
      <span class="label-champ-edition">Déjà joints</span>
      <div id="images-existantes-edition" class="apercu-images-modale"></div>
      <div id="pdf-existant-edition"></div>` : ''}
      ${htmlPiecesJointesArticle('edition-article-modale', !!article.fichier_pv_url)}
      ${htmlBlocSondageArticle()}
      ${htmlChampPartageActu('edition-article', article.partage_autour)}
      <button type="submit" class="btn-publier-article">Enregistrer</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('Modifier l\'article', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const editeur = creerEditeurRiche('editeur-edition-article-modale', { idLibelle: 'libelle-texte-edition-article-modale', indication: 'Écrivez votre article…' });
  editeur.setHtml(article.contenu_html);
  choixSondageCompteur = 0;
  initBlocSondageArticle(corps, article.sondage);

  // Photos existantes : chacune avec un bouton × qui la marque à supprimer (retrait
  // effectif à l'enregistrement seulement) et sa description, modifiable (accessibilité, lot 3).
  const idsSupprimees = new Set();
  const descriptionsModifiees = new Map();
  const zoneExistantes = corps.querySelector('#images-existantes-edition');
  const rendreImagesExistantes = () => {
    if (!zoneExistantes) return;
    zoneExistantes.innerHTML = '';
    (article.images || []).forEach((img) => {
      if (idsSupprimees.has(img.id)) return;
      const bloc = document.createElement('div');
      bloc.className = 'photo-decrite';
      const valeur = descriptionsModifiees.has(img.id) ? descriptionsModifiees.get(img.id) : (img.texte_alternatif || '');
      bloc.innerHTML = `<div class="vignette-image-editable">
          <img src="${img.url}" class="apercu-image-modale" alt="${escapeAttr(textePhoto(valeur, article.titre))}">
          <button type="button" class="btn-retirer-image" title="Retirer cette photo" aria-label="Retirer cette photo">×</button>
        </div>
        ${htmlChampDescriptionPhoto(valeur)}`;
      bloc.querySelector('.btn-retirer-image').addEventListener('click', () => {
        idsSupprimees.add(img.id);
        rendreImagesExistantes();
        annoncer('Photo retirée.');
      });
      bloc.querySelector('.saisie-description-photo').addEventListener('input', (ev) => {
        descriptionsModifiees.set(img.id, ev.target.value);
      });
      zoneExistantes.appendChild(bloc);
    });
    zoneExistantes.classList.toggle('apercu-photos-decrites', zoneExistantes.children.length > 0);
    if (!zoneExistantes.children.length && !article.fichier_pv_url) {
      zoneExistantes.innerHTML = '<p style="font-size:12.5px;color:var(--roseau);margin:0;">Plus aucune pièce jointe.</p>';
    }
  };
  rendreImagesExistantes();

  const inputImages = corps.querySelector('#image-edition-article-modale');
  const apercu = corps.querySelector('#apercu-images-edition-article-modale');
  inputImages.addEventListener('change', () => afficherApercuPhotosDecrites(apercu, inputImages.files, 10));

  // PDF existant : un bouton "retirer" le marque pour suppression à l'enregistrement (comme
  // les photos ci-dessus) — pas de suppression effective avant la validation du formulaire.
  let pvRetire = false;
  const zonePvExistant = corps.querySelector('#pdf-existant-edition');
  const rendrePvExistant = () => {
    if (!zonePvExistant) return;
    if (!article.fichier_pv_url || pvRetire) { zonePvExistant.innerHTML = ''; return; }
    zonePvExistant.innerHTML = `
      <div class="piece-jointe-existante">
        <a href="${article.fichier_pv_url}" target="_blank" rel="noopener">📄 Document PDF actuel <span class="visuellement-cache">(ouvre un nouvel onglet)</span></a>
        <button type="button" class="btn-retirer-piece" title="Retirer ce document" aria-label="Retirer ce document">✕</button>
      </div>
    `;
    zonePvExistant.querySelector('.btn-retirer-piece').addEventListener('click', () => {
      pvRetire = true;
      rendrePvExistant();
      annoncer('Document retiré.');
    });
  };
  rendrePvExistant();

  const inputPdf = corps.querySelector('#pdf-edition-article-modale');

  corps.querySelector('#form-modale-edition-article').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titre = corps.querySelector('#titre-edition-article-modale').value.trim();
    const categorie = corps.querySelector('#categorie-edition-article-modale').value;
    const contenu_html = editeur.getHtml();
    if (!titre) return;
    if (!contenu_html) {
      signalerChampInvalide(editeur.zone, 'Le texte est vide : écrivez l’article avant d’enregistrer.');
      return;
    }
    if (articleContientACompleter(titre, contenu_html)) {
      afficherToastMessage('Complétez les passages [À COMPLÉTER] avant d\'enregistrer.', 'erreur');
      return;
    }

    const boutonSubmit = corps.querySelector('button[type="submit"]');
    boutonSubmit.disabled = true;

    const photos = await envoyerPhotosDecrites([...inputImages.files].slice(0, 10),
      lireDescriptionsPhotos(apercu), `/${window.COMMUNE_SLUG}/actus/upload`);
    // Descriptions changées des photos gardées (une photo retirée n'a plus besoin de la sienne).
    const descriptionsPhotos = [...descriptionsModifiees]
      .filter(([id, texte]) => !idsSupprimees.has(id)
        && (texte.trim() || null) !== ((article.images || []).find((i) => i.id === id)?.texte_alternatif || null))
      .map(([id, texte]) => ({ id, texte_alternatif: texte.replace(/\s+/g, ' ').trim().slice(0, 200) || null }));

    const nouveauPv = await uploaderPdfArticle(inputPdf.files[0]);
    // nouveauPv prime sur un retrait explicite si les deux sont vrais (remplacer = garder) ;
    // undefined (pas touché) sinon, pour ne pas écraser le PDF existant sans raison.
    const fichierPvPatch = nouveauPv
      ? { fichier_pv_url: nouveauPv.url, fichier_pv_type: nouveauPv.type }
      : (pvRetire ? { fichier_pv_url: null, fichier_pv_type: null } : {});

    const res = await appelApi(`/${window.COMMUNE_SLUG}/actus/${article.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titre, categorie, contenu_html,
        image_r2_keys: photos.cles,
        images_textes_alternatifs: photos.textes,
        image_ids_supprimees: [...idsSupprimees],
        descriptions_photos: descriptionsPhotos,
        sondage: lireSondageDuFormulaire(corps),
        partage_autour: !!corps.querySelector('#partage-actu-edition-article')?.checked,
        ...fichierPvPatch,
      }),
    }).catch(() => null);
    boutonSubmit.disabled = false;
    if (!res) {
      afficherToastMessage('Connexion impossible : les modifications n’ont pas été enregistrées. Réessayez.', 'erreur');
    } else if (res.ok) {
      fermerModaleFormulaire(overlay);
      chargerArticles();
    } else {
      const data = await res.json().catch(() => ({}));
      alert(texteErreur(data, 'Erreur de modification'));
    }
  });
}

// ── Partage avec les communes voisines (migration 122) ──
// À la création, la question est posée au moment de publier (demanderPartageVoisins) ; en
// modification, la case reste (décochée par défaut : une actualité reste dans la commune sauf
// choix explicite). Renvoie true (partager), false (chez nous seulement) ou null (fenêtre fermée :
// rien n'est publié).
function demanderPartageVoisins() {
  return new Promise((resoudre) => {
    const overlay = ouvrirModaleFormulaire('Partager aussi avec les communes voisines ?', `
      <p class="texte-choix-partage">Votre article peut aussi paraître dans «&nbsp;Autour de nous&nbsp;» chez les communes partenaires proches. Leur mairie peut le masquer chez elle.</p>
      <div class="boutons-choix-partage">
        <button type="button" class="btn-choix-partage" data-partage="non">
          <span aria-hidden="true">🏠</span><span><strong>Publier chez nous seulement</strong><small>Visible par les habitants de la commune</small></span>
        </button>
        <button type="button" class="btn-choix-partage" data-partage="oui">
          <span aria-hidden="true">🗺️</span><span><strong>Publier et partager</strong><small>Aussi dans «&nbsp;Autour de nous&nbsp;» des communes voisines</small></span>
        </button>
      </div>`);
    overlay.classList.add('fenetre-choix-partage');
    let repondu = false;
    const repondre = (valeur) => {
      if (repondu) return;
      repondu = true;
      surveillance.disconnect();
      resoudre(valeur);
    };
    overlay.querySelectorAll('[data-partage]').forEach((btn) => btn.addEventListener('click', () => {
      repondre(btn.dataset.partage === 'oui');
      fermerModaleFormulaire(overlay);
    }));
    // Fermée autrement (✕, Échap, retour du téléphone) : on n'a pas de réponse, rien n'est publié.
    const surveillance = new MutationObserver(() => { if (!overlay.isConnected) repondre(null); });
    surveillance.observe(document.body, { childList: true });
  });
}
function htmlChampPartageActu(prefixe, valeurActuelle) {
  return `
    <label class="bloc-partage-autour">
      <input type="checkbox" id="partage-actu-${prefixe}" ${valeurActuelle ? 'checked' : ''}>
      <span>
        <strong>🗺️ Partager avec les communes voisines</strong>
        <small>Visible dans « Autour de nous » des communes partenaires proches. Leur mairie peut la masquer chez elle.</small>
      </span>
    </label>`;
}

// « Autour de nous » : actualités partagées par les communes voisines (menu « Toutes les publications »).
async function chargerActusAutour() {
  const conteneur = document.getElementById('liste-articles');
  ajouterBoutonHistoriqueActus();
  if (window.COMMUNE_COORDS_MANQUANTES || !window.COMMUNE_LAT) {
    conteneur.innerHTML = '<p class="dechets-vide">La position de votre commune n\'est pas encore renseignée : impossible de chercher autour.</p>';
    return;
  }
  conteneur.innerHTML = '<p class="dechets-vide">Recherche en cours…</p>';
  try {
    const res = await fetch(`${window.API_BASE}/decouverte/actualites?lat=${window.COMMUNE_LAT}&lng=${window.COMMUNE_LNG}&rayon=20&exclure=${window.COMMUNE_SLUG}`);
    const data = await res.json();
    if (!res.ok) { conteneur.innerHTML = `<p class="dechets-vide">${escapeAttr(data.erreur || 'Erreur lors de la recherche.')}</p>`; return; }
    conteneur.innerHTML = '';
    if (!data.actualites.length) {
      conteneur.innerHTML = `<p class="dechets-vide">${data.communes_participantes
        ? 'Aucune actualité partagée par les communes voisines ce mois-ci.'
        : 'Aucune commune partenaire à moins de 20 km pour l\'instant.'}</p>`;
      return;
    }
    data.actualites.forEach((a) => conteneur.appendChild(renderActuAutour(a)));
  } catch {
    conteneur.innerHTML = '<p class="dechets-vide">Erreur lors de la recherche.</p>';
  }
}

function renderActuAutour(a) {
  const el = document.createElement('article');
  el.className = 'carte-article-compacte';
  const origine = (a.association_nom ? `${iconeFiche(a.association_categorie)} ${escapeAttr(a.association_nom)} · ` : '🏛️ Mairie · ')
    + `📍 ${escapeAttr(a.commune_nom)} · ${a.commune_distance_km} km`;
  el.innerHTML = `
    <div class="carte-actu-autour">
      <span class="badge-categorie-article">${origine}</span>
      <h3 class="titre-article-compact">${escapeAttr(a.titre)}</h3>
      <span class="date-article-compact">${new Date(a.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
      ${a.extrait ? `<p class="extrait-article-compact">${escapeAttr(a.extrait)}</p>` : ''}
      ${a.image_url ? `<img src="${escapeAttr(a.image_url)}" loading="lazy" alt="${escapeAttr(textePhoto(a.image_texte_alternatif, a.titre))}">` : ''}
      <div class="actions-moderation"></div>
    </div>`;
  if (estGestionnaireModeration()) {
    el.querySelector('.actions-moderation').appendChild(boutonMasquerChezNous({ article_id: a.id }, chargerArticles));
  }
  return el;
}

// « 🛡️ Décisions de modération » sous les actualités, pour la mairie seulement (une seule fois).
function ajouterBoutonHistoriqueActus() {
  if (!estGestionnaireModeration() || document.getElementById('btn-historique-moderation-actus')) return;
  const btn = boutonHistoriqueModeration();
  btn.id = 'btn-historique-moderation-actus';
  btn.className = 'filtre-categorie-btn pastille-outil';
  btn.textContent = '🛡️ Modération';
  document.getElementById('btn-toggle-archives-actu')?.after(btn);
}
