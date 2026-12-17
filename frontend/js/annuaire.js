// frontend/js/annuaire.js
const LABELS_CATEGORIE_ANNUAIRE = {
  commerce: 'Commerce', artisan: 'Artisan', association: 'Association',
  service_public: 'Service public', professionnel: 'Professionnel', autre: 'Autre',
};

let maFicheAnnuaireActuelle = null;

// Pastilles de catégorie (au pluriel) et vignette quand la fiche n'a pas de logo.
const CATEGORIES_ANNUAIRE = {
  association: { pluriel: 'Associations', icone: '🤝' },
  commerce: { pluriel: 'Commerces', icone: '🛍️' },
  artisan: { pluriel: 'Artisans', icone: '🔨' },
  professionnel: { pluriel: 'Professionnels', icone: '💼' },
  service_public: { pluriel: 'Services publics', icone: '🏛️' },
  autre: { pluriel: 'Autres', icone: '📌' },
};
let fichesAnnuaire = [];
let demandesAnnuaire = [];
let categorieAnnuaire = '';
let rechercheAnnuaire = '';

// Fiches qui publient par leurs responsables validés (associations, puis commerces et artisans
// depuis la migration 122). Textes adaptés à chaque type.
const TEXTES_FICHE_PUBLIANTE = {
  association: { tenue: '✔ Tenue par l\'association', demander: '🙋 Je fais partie du bureau', gere: 'cette association' },
  commerce: { tenue: '✔ Tenue par le commerce', demander: '🙋 Je gère ce commerce', gere: 'ce commerce' },
  artisan: { tenue: '✔ Tenue par l\'artisan', demander: '🙋 C\'est mon entreprise', gere: 'cette entreprise' },
};
const textesFiche = (fiche) => TEXTES_FICHE_PUBLIANTE[fiche.categorie] || TEXTES_FICHE_PUBLIANTE.association;
const dateCourteFr = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

// ── Publier au nom d'une association (lot 2, migration 102) ──
// Associations au nom desquelles l'utilisateur peut publier : toutes pour la mairie, ses fiches
// gérées pour un responsable, aucune si l'annuaire n'est pas actif (offre payante). Chargé une
// fois au démarrage (navigation.js) ; un responsable voit alors le bouton « + Publier un article ».
window.ASSOS_PUBLICATION = [];

async function chargerAssociationsPublication() {
  try {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/publier-pour`);
    window.ASSOS_PUBLICATION = res.ok ? ((await res.json()).associations ?? []) : [];
  } catch { window.ASSOS_PUBLICATION = []; }
  const estGestionnaire = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  document.body.classList.toggle('peut-publier-asso', !estGestionnaire && window.ASSOS_PUBLICATION.length > 0);
}

// Menu « Publier pour ». libelleSansAsso = première option (« La mairie », « Moi ») ; null quand
// l'utilisateur ne peut publier qu'au nom d'une association (responsable dans Actualités).
function htmlChampPublierPour(prefixe, libelleSansAsso, ficheIdPreselection = '') {
  const assos = window.ASSOS_PUBLICATION || [];
  if (!assos.length) return '';
  return `
    <label class="label-champ-edition">Publier pour</label>
    <select id="publier-pour-${prefixe}">
      ${libelleSansAsso ? `<option value="">${libelleSansAsso}</option>` : ''}
      ${assos.map((a) => `<option value="${a.id}" ${a.id === ficheIdPreselection ? 'selected' : ''}>${iconeFiche(a.categorie)} ${escapeAttr(a.nom)}</option>`).join('')}
    </select>`;
}
function lireChampPublierPour(corps, prefixe) {
  return corps.querySelector(`#publier-pour-${prefixe}`)?.value || undefined;
}

// Lien « 📜 Charte de publication » sous le titre de l'onglet (index.html).
document.getElementById('lien-charte-annuaire')?.addEventListener('click', async (e) => {
  e.preventDefault();
  ouvrirCharte(await charteALireMaintenant());
});

async function chargerAnnuaire(filtreCategorie = null) {
  // Mairie et responsables : la charte s'ouvre d'office tant qu'elle n'a pas été lue.
  proposerCharteSiNecessaire();
  const url = new URL(`${window.API_BASE}/${window.COMMUNE_SLUG}/annuaire`, window.location.origin);
  if (filtreCategorie) url.searchParams.set('categorie', filtreCategorie);

  const res = await appelApi(url);
  if (!res.ok) return;
  const { fiches, demandes_en_attente: demandes = [] } = await res.json();
  fichesAnnuaire = fiches;
  demandesAnnuaire = demandes;
  afficherFichesAnnuaire();

  maFicheAnnuaireActuelle = fiches.find((f) => f.user_id === window.USER_ID) ?? null;
  const btn = document.getElementById('btn-ouvrir-creation-annuaire');
  if (btn) btn.textContent = maFicheAnnuaireActuelle ? '✏️ Ma fiche' : '+ Ma fiche';
}

// Filtre par catégorie (pastilles des seules catégories présentes, avec leur nombre) et
// recherche (affichée au-delà de 8 fiches), sans nouvel appel au serveur — 2026-11-30.
function afficherFichesAnnuaire() {
  const conteneur = document.getElementById('liste-annuaire');
  const filtres = document.getElementById('filtres-annuaire');
  const recherche = document.getElementById('recherche-annuaire');
  if (!conteneur) return;

  const presentes = Object.keys(CATEGORIES_ANNUAIRE).filter((c) => fichesAnnuaire.some((f) => f.categorie === c));
  if (categorieAnnuaire && !presentes.includes(categorieAnnuaire)) categorieAnnuaire = '';
  if (filtres) {
    filtres.hidden = presentes.length < 2;
    filtres.innerHTML = [['', 'Tout', fichesAnnuaire.length], ...presentes.map((c) => [c, `${CATEGORIES_ANNUAIRE[c].icone} ${CATEGORIES_ANNUAIRE[c].pluriel}`, fichesAnnuaire.filter((f) => f.categorie === c).length])]
      .map(([c, libelle, n]) => `<button type="button" class="filtre-categorie-btn ${c === categorieAnnuaire ? 'active' : ''}" data-categorie="${c}">${libelle} <i>${n}</i></button>`).join('');
    filtres.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { categorieAnnuaire = b.dataset.categorie; afficherFichesAnnuaire(); }));
  }
  if (recherche) {
    recherche.hidden = fichesAnnuaire.length <= 8;
    if (!recherche.dataset.pret) {
      recherche.dataset.pret = '1';
      recherche.addEventListener('input', () => { rechercheAnnuaire = recherche.value; afficherFichesAnnuaire(); });
    }
  }

  const normaliser = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const mots = normaliser(rechercheAnnuaire).split(/\s+/).filter(Boolean);
  const visibles = fichesAnnuaire.filter((f) => (!categorieAnnuaire || f.categorie === categorieAnnuaire)
    && mots.every((m) => normaliser(`${f.nom} ${f.description} ${LABELS_CATEGORIE_ANNUAIRE[f.categorie] || ''}`).includes(m)));

  conteneur.innerHTML = '';
  if (demandesAnnuaire.length) conteneur.appendChild(renderDemandesAssociations(demandesAnnuaire));
  if (!fichesAnnuaire.length) conteneur.insertAdjacentHTML('beforeend', '<p class="dechets-vide">Aucune fiche pour l\'instant.</p>');
  else if (!visibles.length) conteneur.insertAdjacentHTML('beforeend', '<p class="dechets-vide">Aucune fiche ne correspond.</p>');
  visibles.forEach((f) => conteneur.appendChild(renderFicheAnnuaire(f)));
}

// Premier numéro de téléphone du champ (il peut en contenir plusieurs, avec du texte) → tel:.
function premierNumeroAnnuaire(texte) {
  const m = String(texte || '').match(/(?:\+33|0)\s*[1-9](?:[\s.-]*\d{2}){4}/);
  return m ? m[0].replace(/[^\d+]/g, '') : '';
}

function renderFicheAnnuaire(fiche) {
  const el = document.createElement('article');
  el.className = 'carte-article-compacte carte-fiche-annuaire';
  const cat = CATEGORIES_ANNUAIRE[fiche.categorie] || CATEGORIES_ANNUAIRE.autre;
  const numero = premierNumeroAnnuaire(fiche.telephone);

  // Ligne compacte : logo (ou icône de la catégorie), nom, catégorie, une ligne de description ;
  // bouton d'appel direct quand la fiche a un numéro (2026-11-30).
  el.innerHTML = `
    <button type="button" class="entete-article-compact ligne-fiche-annuaire">
      <span class="vignette-fiche-annuaire categorie-${escapeAttr(fiche.categorie)}">${fiche.logo_url ? `<img src="${escapeAttr(fiche.logo_url)}" alt="${escapeAttr(`Logo de ${fiche.nom}`)}" loading="lazy">` : cat.icone}</span>
      <div class="texte-entete-article">
        <h3 class="nom-fiche-annuaire">${escapeAttr(fiche.nom)}</h3>
        <span class="meta-fiche-annuaire">${LABELS_CATEGORIE_ANNUAIRE[fiche.categorie] ?? escapeAttr(fiche.categorie)}${fiche.tenue_par_association ? ` · <b>${textesFiche(fiche).tenue}</b>` : ''}</span>
        ${fiche.description ? `<p class="extrait-fiche-annuaire">${escapeAttr(fiche.description)}</p>` : ''}
      </div>
    </button>
    ${numero ? `<a class="appel-fiche-annuaire" href="tel:${escapeAttr(numero)}" aria-label="Appeler ${escapeAttr(fiche.nom)}">📞</a>` : ''}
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
    // Fiche ouverte : la description complète est en dessous, l'extrait de l'en-tête ferait doublon.
    el.classList.toggle('fiche-ouverte', deploye);
    if (deploye && zoneDepliee.dataset.rempli !== 'true') {
      remplirContenuFicheAnnuaire(zoneDepliee, fiche);
      zoneDepliee.dataset.rempli = 'true';
    }
  });

  return el;
}

function remplirContenuFicheAnnuaire(zone, fiche) {
  const documents = fiche.documents ?? [];
  zone.innerHTML = `
    ${fiche.description ? `<p class="description-fiche-annuaire">${texteAvecLiensCliquables(fiche.description)}</p>` : ''}
    ${fiche.telephone || fiche.email || fiche.site_web ? `<div class="contacts-fiche-annuaire">
      ${fiche.telephone ? `<span class="contact-fiche-annuaire telephone">📞 ${texteAvecLiensCliquables(fiche.telephone)}</span>` : ''}
      ${fiche.email ? `<a class="contact-fiche-annuaire" href="mailto:${escapeAttr(fiche.email)}">✉️ ${escapeAttr(fiche.email)}</a>` : ''}
      ${fiche.site_web ? `<a class="contact-fiche-annuaire" href="${escapeAttr(normaliserSiteWeb(fiche.site_web))}" target="_blank" rel="noopener">🌐 Site web ↗</a>` : ''}
    </div>` : ''}
    ${documents.length ? `<div class="liste-documents-annuaire">${documents.map(htmlDocumentAnnuaire).join('')}</div>` : ''}
  `;

  const estProprietaire = fiche.user_id === window.USER_ID;
  const estGestionnaireAnnuaire = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  const estResponsable = fiche.mon_statut_responsable === 'actif';
  if (estProprietaire || estResponsable || estGestionnaireAnnuaire) {
    // « ✏️ Modifier » visible ; le reste (supprimer, responsables, suspension) dans « ··· ».
    const bar = document.createElement('div');
    bar.className = 'gestion-fiche-annuaire';
    const autres = (estProprietaire || estGestionnaireAnnuaire ? '<button type="button" data-action="supprimer">🗑️ Supprimer la fiche</button>' : '')
      + (estGestionnaireAnnuaire && fiche.publiante ? '<button type="button" data-action="responsables">👥 Responsables de la fiche</button>' : '')
      + (estGestionnaireAnnuaire && fiche.publiante
        ? (fiche.suspendue_jusqu ? '<button type="button" data-action="lever">▶️ Lever la suspension</button>' : '<button type="button" data-action="suspendre">⏸️ Suspendre les publications…</button>')
        : '');
    bar.innerHTML = '<button type="button" class="filtre-categorie-btn pastille-outil" data-action="modifier">✏️ Modifier la fiche</button>'
      + (autres ? `<details class="menu-photo-jour"><summary aria-label="Autres actions">···</summary><div class="liste-menu-photo">${autres}</div></details>` : '');
    bar.querySelector('[data-action="modifier"]').addEventListener('click', () => ouvrirModaleAnnuaire(fiche));
    bar.querySelector('[data-action="supprimer"]')?.addEventListener('click', async () => {
      // Garde-fou contre les fausses manipulations : ce qui disparaît avec la fiche est écrit en toutes lettres.
      if (!confirm(`Supprimer définitivement la fiche « ${fiche.nom} » ?\n\nSon logo, ses documents, et les actualités et événements publiés en son nom seront aussi supprimés. Impossible de revenir en arrière.`)) return;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/${fiche.id}`, { method: 'DELETE' });
      if (!res.ok) { afficherToastMessage((await res.json()).erreur || 'Suppression impossible.', 'erreur'); return; }
      afficherToastMessage('Fiche supprimée.', 'succes');
      chargerAnnuaire();
    });
    bar.querySelector('[data-action="responsables"]')?.addEventListener('click', () => ouvrirModaleResponsables(fiche));
    bar.querySelector('[data-action="suspendre"]')?.addEventListener('click', () => ouvrirModaleSuspension(fiche, chargerAnnuaire));
    bar.querySelector('[data-action="lever"]')?.addEventListener('click', () => leverSuspensionFiche(fiche, chargerAnnuaire));
    zone.appendChild(bar);
  }

  // Suspension en cours : connue de la mairie et des responsables seulement (le serveur ne
  // l'envoie qu'à eux).
  if (fiche.suspendue_jusqu) {
    zone.insertAdjacentHTML('beforeend', `<p class="bloc-suspension-fiche">⏸️ Publications suspendues par la mairie jusqu'au ${dateCourteFr(fiche.suspendue_jusqu)} inclus.</p>`);
  }

  if (fiche.publiante) {
    zone.appendChild(renderVitrineAssociation(fiche));
    if (!estGestionnaireAnnuaire) zone.appendChild(renderBlocBureauAssociation(fiche));
  }
}

// Vitrine : prochains événements et dernières actualités de l'association, chargés à
// l'ouverture de la fiche ; boutons de publication pour qui peut publier en son nom.
function renderVitrineAssociation(fiche) {
  const bloc = document.createElement('div');
  bloc.className = 'vitrine-association';
  const peutPublier = (window.ASSOS_PUBLICATION || []).some((a) => a.id === fiche.id);
  bloc.innerHTML = `
    ${peutPublier ? `<div class="actions-vitrine-association">
      <button type="button" data-publier="article">📰 Publier une actualité</button>
      <button type="button" data-publier="event">📅 Publier un événement</button>
    </div>` : ''}
    <h4>📅 Prochains événements</h4><div class="liste-vitrine" data-liste="events">Chargement…</div>
    <h4>📰 Dernières actualités</h4><div class="liste-vitrine" data-liste="articles">Chargement…</div>`;

  bloc.querySelector('[data-publier="article"]')?.addEventListener('click', () => ouvrirModaleCreationArticle({ ficheId: fiche.id }));
  bloc.querySelector('[data-publier="event"]')?.addEventListener('click', () => ouvrirModaleCreationAgenda({ ficheId: fiche.id }));

  const base = `${window.API_BASE}/${window.COMMUNE_SLUG}`;
  const listeEvents = bloc.querySelector('[data-liste="events"]');
  const listeArticles = bloc.querySelector('[data-liste="articles"]');

  appelApi(new URL(`${base}/agenda?fiche=${fiche.id}`, window.location.origin))
    .then((res) => (res.ok ? res.json() : { events: [] }))
    .then(({ events = [] }) => {
      listeEvents.innerHTML = events.length ? '' : '<p class="dechets-vide">Aucun événement à venir.</p>';
      events.slice(0, 5).forEach((ev) => listeEvents.appendChild(ligneVitrine(
        ev.titre, `${formatDateAffichageEvent(ev)}${ev.lieu ? ' · ' + ev.lieu : ''}`, () => ouvrirApercuEvenementVitrine(ev),
      )));
    })
    .catch(() => { listeEvents.textContent = ''; });

  appelApi(new URL(`${base}/actus?fiche=${fiche.id}`, window.location.origin))
    .then((res) => (res.ok ? res.json() : { articles: [] }))
    .then(({ articles = [] }) => {
      listeArticles.innerHTML = articles.length ? '' : '<p class="dechets-vide">Aucune actualité pour l\'instant.</p>';
      articles.slice(0, 5).forEach((a) => listeArticles.appendChild(ligneVitrine(
        a.titre, new Date(a.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }), () => ouvrirApercuArticleVitrine(a),
      )));
    })
    .catch(() => { listeArticles.textContent = ''; });

  return bloc;
}

function ligneVitrine(titre, sousTitre, onClic) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ligne-vitrine';
  btn.innerHTML = `<strong>${escapeAttr(titre)}</strong><span>${escapeAttr(sousTitre)}</span>`;
  btn.addEventListener('click', onClic);
  return btn;
}

function ouvrirApercuArticleVitrine(article) {
  ouvrirModaleFormulaire(escapeAttr(article.titre), `
    <div class="contenu-article">${linkifierHtmlRiche(article.contenu_html)}</div>
    <div class="images-article">${(article.images || []).map((img) => `<img src="${escapeAttr(img.url)}" class="miniature-article" loading="lazy" alt="${escapeAttr(textePhoto(img.texte_alternatif, article.titre))}">`).join('')}</div>
    <p class="texte-aide-responsables">Retrouvez aussi cette actualité dans l'onglet Actualités (sondage, réactions).</p>`);
}

function ouvrirApercuEvenementVitrine(ev) {
  ouvrirModaleFormulaire(escapeAttr(ev.titre), `
    ${ev.photo_url ? `<img src="${escapeAttr(ev.photo_url)}" class="affiche-vitrine" alt="${escapeAttr(textePhoto(ev.photo_texte_alternatif, ev.titre))}">` : ''}
    <p><strong>${escapeAttr(formatDateAffichageEvent(ev))}</strong>${ev.lieu ? ' · ' + escapeAttr(ev.lieu) : ''}</p>
    ${ev.description ? `<p>${texteAvecLiensCliquables(ev.description)}</p>` : ''}
    <p class="texte-aide-responsables">Pour vous inscrire, ouvrez cet événement dans l'onglet Agenda.</p>`);
}

// Habitant face à une fiche d'association : demander à la gérer, suivre sa demande, ou se retirer.
function renderBlocBureauAssociation(fiche) {
  const bloc = document.createElement('div');
  bloc.className = 'bloc-bureau-association';
  const statut = fiche.mon_statut_responsable;
  const textes = textesFiche(fiche);
  if (statut === 'actif') {
    bloc.innerHTML = `<p>✔ Vous gérez ${textes.gere} : vous pouvez tenir sa fiche à jour et publier en son nom
      (<a href="/charte-publication.html" target="_blank" rel="noopener">charte de publication</a>).</p>
      <button type="button" class="lien-discret">Ne plus gérer ${textes.gere}</button>`;
  } else if (statut === 'demande') {
    bloc.innerHTML = `<p>⏳ Votre demande est en attente de validation par la mairie.</p>
      <button type="button" class="lien-discret">Annuler ma demande</button>`;
  } else {
    bloc.innerHTML = `<button type="button" class="bouton-bureau-association">${textes.demander}</button>`;
  }

  bloc.querySelector('button').addEventListener('click', async () => {
    if (statut) {
      const question = statut === 'actif' ? `Ne plus gérer ${textes.gere} ?` : 'Annuler votre demande ?';
      if (!confirm(question)) return;
      await appelApi(`/${window.COMMUNE_SLUG}/annuaire/${fiche.id}/responsables/quitter`, { method: 'POST' });
    } else {
      if (!confirm(`Demander à gérer la fiche « ${fiche.nom} » ?\n\nLa mairie validera votre demande. Vous pourrez ensuite tenir la fiche à jour et publier en son nom, dans le respect de la charte de publication.`)) return;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/${fiche.id}/responsables/demande`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { afficherToastMessage(data.erreur || 'Demande impossible pour le moment.', 'erreur'); return; }
      afficherToastMessage('Demande envoyée à la mairie.');
    }
    chargerAnnuaire();
  });
  return bloc;
}

// Gestionnaires : demandes « Je fais partie du bureau » en attente, en tête de l'annuaire.
function renderDemandesAssociations(demandes) {
  const bloc = document.createElement('details');
  bloc.className = 'demandes-associations';
  bloc.open = true;
  bloc.innerHTML = `<summary>🤝 ${demandes.length} demande${demandes.length > 1 ? 's' : ''} de responsable à valider</summary>`
    + demandes.map((d) => `
      <div class="ligne-responsable-association">
        <span><strong>${escapeAttr(`${d.prenom} ${d.nom}`.trim())}</strong> souhaite gérer « ${escapeAttr(d.fiche_nom || '')} »</span>
        <span class="actions-ligne-responsable">
          <button type="button" data-valider="${d.id}" data-fiche="${d.fiche_id}">Valider</button>
          <button type="button" data-refuser="${d.id}" data-fiche="${d.fiche_id}">Refuser</button>
        </span>
      </div>`).join('');

  bloc.querySelectorAll('[data-valider]').forEach((btn) => btn.addEventListener('click', async () => {
    await appelApi(`/${window.COMMUNE_SLUG}/annuaire/${btn.dataset.fiche}/responsables/${btn.dataset.valider}`, { method: 'PATCH' });
    chargerAnnuaire();
  }));
  bloc.querySelectorAll('[data-refuser]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!confirm('Refuser cette demande ?')) return;
    if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/annuaire/${btn.dataset.fiche}/responsables/${btn.dataset.refuser}`, 'Demande refusée.')) return;
    chargerAnnuaire();
  }));
  return bloc;
}

// Gestionnaires : responsables d'une association (valider, retirer, désigner par email).
async function ouvrirModaleResponsables(fiche) {
  const overlay = ouvrirModaleFormulaire(`Responsables — ${escapeAttr(fiche.nom)}`, '<div id="contenu-modale-responsables">Chargement…</div>');
  const zone = overlay.querySelector('#contenu-modale-responsables');
  const base = `/${window.COMMUNE_SLUG}/annuaire/${fiche.id}/responsables`;

  // Après chaque changement, la liste de l'annuaire derrière la fenêtre suit aussi (badge
  // « Tenue par l'association », demandes en attente).
  async function rafraichir(apresChangement = true) {
    if (apresChangement) chargerAnnuaire();
    const res = await appelApi(base);
    if (!res.ok) { zone.textContent = 'Impossible de charger les responsables.'; return; }
    const { responsables } = await res.json();
    zone.innerHTML = `
      <p class="texte-aide-responsables">Les responsables tiennent la fiche à jour et publient en son nom (actualités, événements). Vous gardez la main : catégorie, suppression, et liste des responsables.</p>
      ${responsables.length ? responsables.map((r) => `
        <div class="ligne-responsable-association">
          <span><strong>${escapeAttr(`${r.prenom} ${r.nom}`.trim())}</strong>${r.statut === 'demande' ? ' — <em>demande en attente</em>' : ''}
            ${r.statut === 'actif' ? `<br><small>${r.charte_lue_le ? `📜 Charte lue le ${new Date(r.charte_lue_le).toLocaleDateString('fr-FR')}` : '⚠️ Charte pas encore lue'}</small>` : ''}</span>
          <span class="actions-ligne-responsable">
            ${r.statut === 'demande' ? `<button type="button" data-valider="${r.id}">Valider</button>` : ''}
            <button type="button" data-retirer="${r.id}">${r.statut === 'demande' ? 'Refuser' : 'Retirer'}</button>
          </span>
        </div>`).join('') : '<p class="dechets-vide">Aucun responsable pour l\'instant.</p>'}
      <form id="form-ajout-responsable">
        <label class="label-champ-edition">Désigner un habitant déjà inscrit (son adresse email)</label>
        <input type="email" id="email-ajout-responsable" placeholder="president@exemple.fr" maxlength="200" required>
        <button type="submit">Ajouter comme responsable</button>
      </form>`;

    zone.querySelectorAll('[data-valider]').forEach((btn) => btn.addEventListener('click', async () => {
      await appelApi(`${base}/${btn.dataset.valider}`, { method: 'PATCH' });
      rafraichir();
    }));
    zone.querySelectorAll('[data-retirer]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm('Retirer ce responsable ?')) return;
      if (!await supprimerAvecMessage(`${base}/${btn.dataset.retirer}`, 'Responsable retiré.')) return;
      rafraichir();
    }));
    zone.querySelector('#form-ajout-responsable').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await appelApi(base, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: zone.querySelector('#email-ajout-responsable').value.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { afficherToastMessage(data.erreur || 'Ajout impossible.', 'erreur'); return; }
      afficherToastMessage('Responsable ajouté.');
      rafraichir();
    });
  }

  await rafraichir(false);
}

function htmlDocumentAnnuaire(doc) {
  const icone = doc.type === 'pdf' ? '📄' : '🖼️';
  const nom = doc.nom_original || (doc.type === 'pdf' ? 'Document PDF' : 'Image');
  const precision = doc.type === 'pdf' ? 'PDF, s’ouvre dans un nouvel onglet' : 's’ouvre dans un nouvel onglet';
  return `<a href="${escapeAttr(doc.url)}" target="_blank" rel="noopener" class="lien-document-annuaire">${icone} ${escapeAttr(nom)} <span class="format-lien-pdf">(${precision})</span></a>`;
}

function initFormulaireAnnuaire() {
  const btn = document.getElementById('btn-ouvrir-creation-annuaire');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleAnnuaire());
}

// fiche: passée explicitement quand un gestionnaire modifie la fiche de quelqu'un d'autre
// (bouton "Modifier" de la vue détaillée) ; sinon la sienne, via le bouton "+ Créer ma fiche".
function ouvrirModaleAnnuaire(fiche = maFicheAnnuaireActuelle) {
  const documents = fiche?.documents ?? [];
  // Un responsable d'association (ni créateur, ni mairie) ne change pas la catégorie : le Worker
  // l'ignorerait de toute façon, autant ne pas laisser croire le contraire.
  const estGestionnaire = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);
  const categorieVerrouillee = !!fiche && fiche.user_id !== window.USER_ID && !estGestionnaire;
  // Un habitant ne crée que la fiche d'une association, d'un commerce ou d'un artisan (2026-11-29) ;
  // une fiche plus ancienne d'un autre type garde son type affiché tant qu'on ne le change pas.
  const typesProposes = Object.entries(LABELS_CATEGORIE_ANNUAIRE).filter(([cle]) =>
    estGestionnaire || categorieVerrouillee || ['association', 'commerce', 'artisan'].includes(cle) || fiche?.categorie === cle);
  const html = `
    <form id="form-modale-annuaire">
      <input type="text" id="nom-annuaire-modale" placeholder="Nom de l'association, du commerce ou de l'artisan" maxlength="150" required value="${fiche ? escapeAttr(fiche.nom) : ''}">
      <select id="categorie-annuaire-modale" aria-label="Catégorie" title="Catégorie" ${categorieVerrouillee ? 'disabled' : ''}>
        ${typesProposes.map(([cle, label]) =>
          `<option value="${cle}" ${fiche?.categorie === cle ? 'selected' : ''}>${label}</option>`
        ).join('')}
      </select>
      <textarea id="description-annuaire-modale" placeholder="Description">${fiche ? escapeAttr(fiche.description || '') : ''}</textarea>
      <textarea id="telephone-annuaire-modale" placeholder="Téléphone (optionnel) — un numéro par ligne, ex: Président : 06 12 34 56 78" rows="2">${fiche ? escapeAttr(fiche.telephone || '') : ''}</textarea>
      <input type="email" id="email-annuaire-modale" placeholder="Email (optionnel)" value="${fiche ? escapeAttr(fiche.email || '') : ''}">
      <input type="text" id="site-web-annuaire-modale" placeholder="Site web (optionnel)" value="${fiche ? escapeAttr(fiche.site_web || '') : ''}">

      <label class="label-champ-edition">Logo (optionnel)</label>
      ${fiche?.logo_url ? `<div class="apercu-logo-commune"><img src="${fiche.logo_url}" alt="Logo actuel"></div>` : ''}
      <input type="file" id="logo-annuaire-modale" accept="image/jpeg,image/png,image/webp">

      <label class="label-champ-edition">Documents (statuts, plaquette, photos... — PDF ou image, plusieurs possibles)</label>
      <div id="documents-existants-annuaire-modale">${documents.map((doc) => htmlLigneDocumentModale(doc)).join('')}</div>
      <input type="file" id="documents-annuaire-modale" accept="application/pdf,image/jpeg,image/png,image/webp" multiple>

      <button type="submit" style="margin-top:12px;">${fiche ? 'Mettre à jour' : 'Créer ma fiche'}</button>
    </form>
  `;
  const titreModale = fiche ? (fiche.user_id === window.USER_ID ? 'Modifier ma fiche' : 'Modifier la fiche') : 'Créer ma fiche';
  const overlay = ouvrirModaleFormulaire(titreModale, html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  corps.querySelectorAll('.btn-suppr-document-annuaire-modale').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Supprimer ce document ?')) return;
      if (await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/annuaire/${fiche.id}/documents/${btn.dataset.docId}`, 'Document supprimé.')) btn.closest('.ligne-document-annuaire-modale').remove();
    });
  });

  corps.querySelector('#form-modale-annuaire').addEventListener('submit', async (e) => {
    e.preventDefault();
    const siteWebSaisi = corps.querySelector('#site-web-annuaire-modale').value.trim();
    const donnees = {
      nom: corps.querySelector('#nom-annuaire-modale').value.trim(),
      ...(categorieVerrouillee ? {} : { categorie: corps.querySelector('#categorie-annuaire-modale').value }),
      description: corps.querySelector('#description-annuaire-modale').value.trim(),
      telephone: corps.querySelector('#telephone-annuaire-modale').value.trim(),
      email: corps.querySelector('#email-annuaire-modale').value.trim(),
      // Normalisé ici (pas seulement à l'affichage) : le backend valide avec z.string().url(),
      // qui exige un protocole — "monasso.fr" seul serait sinon rejeté.
      site_web: siteWebSaisi ? normaliserSiteWeb(siteWebSaisi) : '',
    };
    if (!donnees.nom) return;

    const boutonSubmit = corps.querySelector('button[type="submit"]');
    boutonSubmit.disabled = true;

    // Pas de compresserImage() ici : elle convertit systématiquement en JPEG, ce qui
    // détruirait la transparence d'un logo en PNG (même raison que le logo de la commune).
    const fichierLogo = corps.querySelector('#logo-annuaire-modale').files[0];
    if (fichierLogo) {
      const resLogo = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/logo-upload`, {
        method: 'POST', headers: { 'Content-Type': fichierLogo.type }, body: fichierLogo,
      });
      if (resLogo.ok) { const { key } = await resLogo.json(); donnees.logo_r2_key = key; }
      else { afficherToastMessage('Échec de l\'envoi du logo.', 'erreur'); }
    }

    const fichiersDocuments = [...corps.querySelector('#documents-annuaire-modale').files];
    if (fichiersDocuments.length) {
      donnees.documents = [];
      for (const fichier of fichiersDocuments) {
        const resDoc = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/document-upload`, {
          method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
        });
        if (resDoc.ok) {
          const { key, type } = await resDoc.json();
          donnees.documents.push({ r2_key: key, type, nom_original: fichier.name });
        } else {
          afficherToastMessage(`Échec de l'envoi de "${fichier.name}".`, 'erreur');
        }
      }
    }

    const res = fiche
      ? await appelApi(`/${window.COMMUNE_SLUG}/annuaire/${fiche.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(donnees),
        })
      : await appelApi(`/${window.COMMUNE_SLUG}/annuaire`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(donnees),
        });

    boutonSubmit.disabled = false;

    if (res.ok) {
      fermerModaleFormulaire(overlay);
      chargerAnnuaire();
    } else {
      const data = await res.json();
      // Message du serveur en clair (ex. « Vous avez déjà une fiche dans l'annuaire de … »), pas en JSON.
      alert(texteErreur(data));
    }
  });
}

function htmlLigneDocumentModale(doc) {
  const icone = doc.type === 'pdf' ? '📄' : '🖼️';
  const nom = doc.nom_original || (doc.type === 'pdf' ? 'Document PDF' : 'Image');
  return `
    <div class="ligne-document-annuaire-modale">
      <a href="${escapeAttr(doc.url)}" target="_blank" rel="noopener">${icone} ${escapeAttr(nom)}</a>
      <button type="button" class="btn-suppr-document-annuaire-modale" data-doc-id="${doc.id}">🗑️</button>
    </div>
  `;
}
