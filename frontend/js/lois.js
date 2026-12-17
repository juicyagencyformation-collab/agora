// frontend/js/lois.js

const LABELS_SOURCE = {
  assemblee_nationale: '🏛️ Assemblée nationale',
  senat: '🏛️ Sénat',
  parlement_europeen: '🇪🇺 Parlement européen',
  jorf: '📰 Journal officiel',
  autre: '📄 Autre',
};
const LABELS_STATUT = {
  depose: 'Déposé', commission: 'En commission', discussion: 'En discussion',
  adopte: 'Adopté', promulguee: 'Promulguée', rejete: 'Rejeté',
};

// Liste par pages de 30, filtrable par source (2026-11-30) : la synchro ajoute des textes chaque
// jour, tout afficher d'un coup laissait l'onglet vide plusieurs secondes.
let pageLois = 0;
let chargementLoisEnCours = false;

async function chargerLois(options = {}) {
  const conteneur = document.getElementById('liste-lois');
  if (!conteneur || chargementLoisEnCours) return;
  initOutilsLois();
  const btnPlus = document.getElementById('btn-plus-lois');
  const source = document.getElementById('filtre-source-lois')?.value || '';
  pageLois = options.suite ? pageLois + 1 : 0;
  if (!options.suite && !conteneur.children.length) conteneur.innerHTML = '<p class="dechets-vide">Chargement des textes…</p>';
  chargementLoisEnCours = true;
  if (btnPlus) btnPlus.disabled = true;
  try {
    const params = new URLSearchParams({ page: String(pageLois) });
    if (source) params.set('source', source);
    const res = await appelApi(`/${window.COMMUNE_SLUG}/lois?${params}`);
    if (!res.ok) return;
    const { lois, suite } = await res.json();
    if (!options.suite) conteneur.innerHTML = '';
    if (!options.suite && !lois.length) conteneur.innerHTML = '<p class="dechets-vide">Aucun texte pour l\'instant.</p>';
    lois.forEach((l) => conteneur.appendChild(renderLoi(l)));
    if (btnPlus) btnPlus.hidden = !suite;
  } finally {
    chargementLoisEnCours = false;
    if (btnPlus) btnPlus.disabled = false;
  }
}

function initOutilsLois() {
  const select = document.getElementById('filtre-source-lois');
  if (!select || select.dataset.pret) return;
  select.dataset.pret = '1';
  select.addEventListener('change', () => { document.getElementById('liste-lois').innerHTML = ''; chargerLois(); });
  document.getElementById('btn-plus-lois')?.addEventListener('click', () => chargerLois({ suite: true }));
}

// Pictogramme de chaque source (2026-12-13), dessiné dans l'identité Plateforme-Agora
// (frontend/img/lois) : une forme et une couleur par source, jamais le logo officiel (protégé).
// Remplace les emoji : 🏛️ servait à la fois à l'Assemblée et au Sénat, 🇪🇺 s'affichait « EU ».
const SOURCES_AVEC_PICTO = ['assemblee_nationale', 'senat', 'parlement_europeen', 'jorf', 'autre'];
const pictoSourceLoi = (source) => `/img/lois/${SOURCES_AVEC_PICTO.includes(source) ? source : 'autre'}.svg?v=20261213-1`;
const LIBELLES_AVIS = { pour: '✅ Pour', contre: '❌ Contre', mitige: '🤷 Mitigé' };

function totalAvisLoi(l) {
  return l.opinion_commune.pour + l.opinion_commune.contre + l.opinion_commune.mitige;
}

// En-tête compact : pastille de la source, « Nouveau · source » puis « statut · date » en dessous
// (2026-12-13 : sur une seule ligne, la date se coupait en « 12 » / « déc. »), titre sur 3 lignes au plus,
// puis votre avis et le nombre d'avis de la commune.
function htmlEnteteLoi(l) {
  const dateAffichee = new Date(l.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const estNouveau = (Date.now() - new Date(l.created_at).getTime()) < 48 * 3600 * 1000;
  const total = totalAvisLoi(l);
  const libelleSource = (LABELS_SOURCE[l.source] || '').replace(/^\S+\s/, '');
  return `
    <img class="pastille-source-loi" src="${pictoSourceLoi(l.source)}" alt="" aria-hidden="true">

    <div class="texte-entete-article">
      <span class="meta-loi">${estNouveau ? '<b class="nouveau-loi">Nouveau</b>' : ''}${escapeAttr(libelleSource)}</span>
      <span class="meta-loi">${LABELS_STATUT[l.statut] ? `${LABELS_STATUT[l.statut]} · ` : ''}<span class="date-loi">${dateAffichee}</span></span>
      <h3 class="titre-loi">${escapeAttr(decoderEntitesLoi(l.titre))}</h3>
      ${l.mon_vote || total ? `<span class="resume-avis-loi">${l.mon_vote ? `<b>✓ Votre avis : ${LIBELLES_AVIS[l.mon_vote].replace(/^\S+\s/, '')}</b>` : ''}${l.mon_vote && total ? ' · ' : ''}${total ? `${total} avis ici` : ''}</span>` : ''}
    </div>`;
}

function renderLoi(l) {
  const el = document.createElement('article');
  el.className = 'carte-article-compacte carte-loi';
  el.innerHTML = `
    <button type="button" class="entete-article-compact entete-loi">${htmlEnteteLoi(l)}</button>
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
    el.classList.toggle('ouverte', deploye);
    if (deploye && zoneDepliee.dataset.rempli !== 'true') {
      remplirDetailLoi(el, l);
      zoneDepliee.dataset.rempli = 'true';
      appelApi(`/${window.COMMUNE_SLUG}/lois/${l.id}/lu`, { method: 'POST' })
        .then((res) => res.ok && res.json())
        .then((data) => { if (data && !data.deja_lu) traiterRecompense?.(data); })
        .catch(() => {});
    }
  });

  return el;
}

// Avis de la commune : une seule barre partagée en trois couleurs + légende chiffrée.
function htmlAvisLoi(l) {
  const total = totalAvisLoi(l);
  const pct = (n) => (total > 0 ? (n / total) * 100 : 0);
  const { pour, contre, mitige } = l.opinion_commune;
  return `
    <p class="question-avis-loi">Et vous, qu'en pensez-vous ? <small>Avis symbolique, pas un vote officiel.</small></p>
    <div class="boutons-vote-loi">
      ${['pour', 'contre', 'mitige'].map((p) => `<button type="button" class="btn-vote-loi ${l.mon_vote === p ? 'vote-actif' : ''}" data-position="${p}">${LIBELLES_AVIS[p]}</button>`).join('')}
    </div>
    ${total ? `
      <div class="barre-avis-loi" role="img" aria-label="${pour} pour, ${contre} contre, ${mitige} mitigé">
        <i class="pour" style="width:${pct(pour)}%"></i><i class="contre" style="width:${pct(contre)}%"></i><i class="mitige" style="width:${pct(mitige)}%"></i>
      </div>
      <p class="legende-avis-loi"><span class="pour">Pour ${pour}</span><span class="contre">Contre ${contre}</span><span class="mitige">Mitigé ${mitige}</span><span class="total">${total} habitant${total > 1 ? 's' : ''} d'ici</span></p>`
    : '<p class="legende-avis-loi vide">Personne n\'a encore donné son avis dans la commune.</p>'}`;
}

function remplirDetailLoi(carte, l) {
  const zoneDepliee = carte.querySelector('.contenu-article-deplie');
  const titre = decoderEntitesLoi(l.titre).trim();
  const description = decoderEntitesLoi(l.description || '').trim();
  // La synchro recopie souvent le titre comme description : on ne l'affiche pas deux fois.
  const descriptionUtile = description && !description.startsWith(titre.slice(0, 60));
  zoneDepliee.innerHTML = `
    ${descriptionUtile ? `<p class="description-loi">${texteAvecLiensCliquables(description)}</p>` : ''}
    <a href="${escapeAttr(l.url_source)}" target="_blank" rel="noopener" class="lien-texte-officiel">📄 Lire le texte officiel ↗</a>
    <div class="zone-avis-loi">${htmlAvisLoi(l)}</div>
    <p class="titre-commentaires-loi">💬 Commentaires</p>
    <div class="liste-commentaires-loi"></div>
    <form class="form-commentaire form-commentaire-loi">
      <input type="text" maxlength="1000" placeholder="Votre avis en quelques mots…" aria-label="Écrire un commentaire" required>
      <button type="submit" aria-label="Publier">➤</button>
    </form>
  `;

  const brancherVotes = () => zoneDepliee.querySelectorAll('.btn-vote-loi').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const position = btn.dataset.position;
      if (position === l.mon_vote) return;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/lois/${l.id}/voter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ position }),
      });
      if (!res.ok) { afficherToastMessage('Avis non enregistré, réessayez.', 'erreur'); return; }
      // Mise à jour sur place : la carte reste ouverte, sans recharger toute la liste.
      if (l.mon_vote) l.opinion_commune[l.mon_vote] -= 1;
      l.opinion_commune[position] += 1;
      l.mon_vote = position;
      zoneDepliee.querySelector('.zone-avis-loi').innerHTML = htmlAvisLoi(l);
      carte.querySelector('.entete-loi').innerHTML = htmlEnteteLoi(l);
      brancherVotes();
    });
  });
  brancherVotes();

  chargerCommentairesLoi(zoneDepliee, l.id);

  zoneDepliee.querySelector('.form-commentaire-loi').addEventListener('submit', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const champ = e.target.querySelector('input');
    const contenu = champ.value.trim();
    if (!contenu) return;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/lois/${l.id}/commentaires`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contenu }),
    });
    if (res.ok) { champ.value = ''; chargerCommentairesLoi(zoneDepliee, l.id); }
    else afficherToastMessage('Commentaire non publié, réessayez.', 'erreur');
  });

  zoneDepliee.addEventListener('click', (e) => e.stopPropagation());
}

// Commentaires en bulles (comme le mur) ; « Signaler » dans un petit « ··· ».
async function chargerCommentairesLoi(zoneDepliee, loi_id) {
  const zone = zoneDepliee.querySelector('.liste-commentaires-loi');
  const res = await appelApi(`/${window.COMMUNE_SLUG}/lois/${loi_id}/commentaires`);
  if (!res.ok) return;
  const { commentaires } = await res.json();
  zone.innerHTML = commentaires.length ? '' : '<p class="aucun-commentaire-loi">Aucun commentaire pour l\'instant.</p>';
  commentaires.forEach((cm) => {
    const div = document.createElement('div');
    div.className = 'commentaire';
    const signalable = cm.user_id !== window.USER_ID;
    div.innerHTML = `${avatarAuteurMur(cm.auteur_prenom, cm.auteur_nom, 'avatar-commentaire-mur')}
      <div class="bulle-commentaire"><strong>${escapeAttr(cm.auteur_prenom)} ${escapeAttr(cm.auteur_nom)}</strong> ${texteAvecLiensCliquables(cm.contenu)}</div>
      ${signalable ? '<details class="menu-photo-jour menu-commentaire"><summary aria-label="Actions sur ce commentaire">···</summary><div class="liste-menu-photo"><button type="button" class="btn-signaler-commentaire-loi">🚩 Signaler ce commentaire</button></div></details>' : ''}`;
    div.querySelector('.btn-signaler-commentaire-loi')?.addEventListener('click', async () => {
      if (!confirm('Signaler ce commentaire comme inapproprié ?')) return;
      const res2 = await appelApi(`/${window.COMMUNE_SLUG}/lois/commentaires/${cm.id}/signaler`, { method: 'POST' });
      if (res2.ok) { afficherToastMessage('Merci, la mairie va vérifier ce commentaire.'); chargerCommentairesLoi(zoneDepliee, loi_id); }
    });
    zone.appendChild(div);
  });
}

// ── Formulaire de création (admin/élu/superadmin) ──

function initFormulaireLoi() {
  const btn = document.getElementById('btn-ouvrir-creation-loi');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const html = `
      <form id="form-modale-loi">
        <input type="text" id="titre-loi-modale" placeholder="Titre du texte" maxlength="300" required>
        <textarea id="description-loi-modale" placeholder="Résumé / description" required></textarea>
        <label class="label-champ-edition">Source</label>
        <select id="source-loi-modale">
          <option value="assemblee_nationale">Assemblée nationale</option>
          <option value="senat">Sénat</option>
          <option value="parlement_europeen">Parlement européen</option>
          <option value="jorf">Journal officiel</option>
          <option value="autre">Autre</option>
        </select>
        <label class="label-champ-edition">Statut</label>
        <select id="statut-loi-modale">
          <option value="depose">Déposé</option>
          <option value="commission">En commission</option>
          <option value="discussion">En discussion</option>
          <option value="adopte">Adopté</option>
          <option value="promulguee">Promulguée</option>
          <option value="rejete">Rejeté</option>
        </select>
        <label class="label-champ-edition">Lien vers le texte officiel</label>
        <input type="url" id="url-loi-modale" placeholder="https://www.legifrance.gouv.fr/..." required>
        <button type="submit" style="margin-top:12px;">Publier</button>
      </form>
    `;
    const overlay = ouvrirModaleFormulaire('Ajouter un texte', html);
    const corps = overlay.querySelector('.corps-modale-formulaire');
    corps.querySelector('#form-modale-loi').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await appelApi(`/${window.COMMUNE_SLUG}/lois`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          titre: corps.querySelector('#titre-loi-modale').value.trim(),
          description: corps.querySelector('#description-loi-modale').value.trim(),
          source: corps.querySelector('#source-loi-modale').value,
          statut: corps.querySelector('#statut-loi-modale').value,
          url_source: corps.querySelector('#url-loi-modale').value.trim(),
        }),
      });
      if (res.ok) { fermerModaleFormulaire(overlay); chargerLois(); }
      else { const d = await res.json(); afficherToastMessage(texteErreur(d), 'erreur'); }
    });
  });
}

// Lois synchronisées avant le 2026-11-29 : titres stockés avec des codes (« n&#xB0; », « &#x2019; »).
// Décodés à l'affichage puis ré-échappés : un <textarea> hors page n'interprète aucune balise.
function decoderEntitesLoi(texte) {
  if (!texte || !texte.includes('&')) return texte;
  const t = document.createElement('textarea');
  t.innerHTML = texte;
  return t.value;
}
