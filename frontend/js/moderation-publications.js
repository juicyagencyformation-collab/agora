// frontend/js/moderation-publications.js
// Outils de modération de la mairie (2026-11-26, migration 122), partagés par articles.js,
// agenda.js et annuaire.js : retrait MOTIVÉ en 2 clics (l'auteur reçoit le motif par email),
// suspension d'une fiche, « Masquer chez nous » d'un contenu partagé par une autre commune,
// historique des décisions. Motifs : liste fermée servie par le Worker, chacun renvoie à un
// article de /charte-publication.html.

const ICONES_FICHE = { association: '🤝', commerce: '🏪', artisan: '🔨' };
const iconeFiche = (categorie) => ICONES_FICHE[categorie] || '🤝';
const estGestionnaireModeration = () => ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);

let motifsModerationCache = null;
async function chargerMotifsModeration() {
  if (motifsModerationCache) return motifsModerationCache;
  const res = await appelApi(`/${window.COMMUNE_SLUG}/moderation/publications/motifs`);
  if (!res.ok) throw new Error('motifs');
  motifsModerationCache = await res.json();
  return motifsModerationCache;
}

function htmlLienCharte() {
  return '<p class="lien-charte-publication">En publiant, vous respectez la <a href="/charte-publication.html" target="_blank" rel="noopener">charte de publication</a>.</p>';
}

function htmlChoixMotif(motifs, prefixe) {
  return `
    <label class="label-champ-edition" for="motif-${prefixe}">Motif</label>
    <select id="motif-${prefixe}">
      ${motifs.map((m) => `<option value="${m.cle}">${escapeAttr(m.libelle)} (art. ${m.article})</option>`).join('')}
    </select>
    <label class="label-champ-edition" for="precision-${prefixe}">Précision (facultative, sauf « Autre »)</label>
    <textarea id="precision-${prefixe}" maxlength="500" rows="2" placeholder="Ex. : troisième promotion cette semaine"></textarea>
    <p class="aide-moderation">Le motif et la précision sont envoyés par email à l'auteur, avec le lien vers la
      <a href="/charte-publication.html" target="_blank" rel="noopener">charte</a> et la possibilité de contester.</p>`;
}

function lireMotif(corps, prefixe) {
  return {
    motif: corps.querySelector(`#motif-${prefixe}`).value,
    precision: corps.querySelector(`#precision-${prefixe}`).value.trim() || undefined,
  };
}

function messageErreurApi(data, defaut) {
  if (typeof data?.erreur === 'string') return data.erreur;
  if (data?.erreur?.fieldErrors?.precision) return 'Précisez le motif (obligatoire pour « Autre »).';
  return defaut;
}

// type : 'actus' ou 'agenda'. 1er clic = « 🚫 Retirer… », 2e clic = « Retirer et prévenir ».
async function ouvrirModaleRetrait(type, publication, onFait) {
  let donnees;
  try { donnees = await chargerMotifsModeration(); } catch { afficherToastMessage('Motifs indisponibles, réessayez.', 'erreur'); return; }
  const overlay = ouvrirModaleFormulaire('Retirer la publication', `
    <form id="form-retrait-publication">
      <p style="margin-top:0;">« ${escapeAttr(publication.titre || '')} » ne sera plus visible des habitants. Vous pourrez la rétablir.</p>
      ${htmlChoixMotif(donnees.motifs, 'retrait')}
      <button type="submit" class="bouton-danger">🚫 Retirer et prévenir l'auteur</button>
    </form>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  corps.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const bouton = corps.querySelector('button[type="submit"]');
    bouton.disabled = true;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/${type}/${publication.id}/retirer`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lireMotif(corps, 'retrait')),
    });
    const data = await res.json().catch(() => ({}));
    bouton.disabled = false;
    if (!res.ok) { afficherToastMessage(messageErreurApi(data, 'Retrait impossible.'), 'erreur'); return; }
    fermerModaleFormulaire(overlay);
    ouvrirPreparationEmail(data, 'Publication retirée.', onFait);
  });
}

async function ouvrirModaleSuspension(fiche, onFait) {
  let donnees;
  try { donnees = await chargerMotifsModeration(); } catch { afficherToastMessage('Motifs indisponibles, réessayez.', 'erreur'); return; }
  const overlay = ouvrirModaleFormulaire('Suspendre les publications', `
    <form id="form-suspension-fiche">
      <p style="margin-top:0;">« ${escapeAttr(fiche.nom)} » ne pourra plus publier d'actualité ni d'événement. Sa fiche reste dans l'annuaire.</p>
      <label class="label-champ-edition" for="duree-suspension">Durée</label>
      <select id="duree-suspension">
        ${donnees.durees_suspension.map((j) => `<option value="${j}">${j} jours</option>`).join('')}
      </select>
      ${htmlChoixMotif(donnees.motifs, 'suspension')}
      <button type="submit" class="bouton-danger">⏸️ Suspendre et prévenir les responsables</button>
    </form>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  corps.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/${fiche.id}/suspendre`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jours: parseInt(corps.querySelector('#duree-suspension').value, 10), ...lireMotif(corps, 'suspension') }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { afficherToastMessage(messageErreurApi(data, 'Suspension impossible.'), 'erreur'); return; }
    fermerModaleFormulaire(overlay);
    ouvrirPreparationEmail(data, 'Publications suspendues.', onFait);
  });
}

// Mur des voisins (migration 125) : suspendre un habitant du mur 7, 30 ou 90 jours, motif par email.
async function ouvrirModaleSuspensionHabitant(habitant, onFait) {
  let donnees;
  try { donnees = await chargerMotifsModeration(); } catch { afficherToastMessage('Motifs indisponibles, réessayez.', 'erreur'); return; }
  const overlay = ouvrirModaleFormulaire('Suspendre du Mur des voisins', `
    <form id="form-suspension-habitant">
      <p style="margin-top:0;">${escapeAttr(habitant.nom)} ne pourra plus publier ni commenter sur le mur. Le reste de l'application reste accessible.</p>
      <label class="label-champ-edition" for="duree-suspension-habitant">Durée</label>
      <select id="duree-suspension-habitant">
        ${donnees.durees_suspension.map((j) => `<option value="${j}">${j} jours</option>`).join('')}
      </select>
      ${htmlChoixMotif(donnees.motifs, 'suspension-habitant')}
      <button type="submit" class="bouton-danger">⏸️ Suspendre et prévenir l'habitant</button>
    </form>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  corps.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await appelApi(`/${window.COMMUNE_SLUG}/mur/habitants/${habitant.id}/suspendre`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jours: parseInt(corps.querySelector('#duree-suspension-habitant').value, 10), ...lireMotif(corps, 'suspension-habitant') }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { afficherToastMessage(messageErreurApi(data, 'Suspension impossible.'), 'erreur'); return; }
    fermerModaleFormulaire(overlay);
    ouvrirPreparationEmail(data, 'Habitant suspendu du mur.', onFait);
  });
}

// Après une décision : l'email part de la MESSAGERIE de la personne qui modère (Outlook, Gmail,
// Mail…), jamais de plateforme-agora.fr (décision de Léandre, 2026-11-29). Le serveur rédige le
// brouillon ; « Ouvrir ma messagerie » est un lien mailto prérempli, noté « email préparé ».
function ouvrirPreparationEmail(data, fait, onFait) {
  const brouillon = data?.email;
  if (!brouillon) {
    afficherToastMessage(`${fait} Aucune adresse email connue : prévenez la personne autrement (courrier, téléphone).`.trim(), 'info');
    onFait?.();
    return;
  }
  const overlay = ouvrirModaleFormulaire('Prévenir par email', `
    <div class="preparation-email">
      <p style="margin-top:0;">${escapeAttr(fait)} Prévenez maintenant <strong>${escapeAttr(brouillon.a.split(',').join(', '))}</strong> :
        votre messagerie s'ouvre avec l'email prêt (motif, charte, façon de contester). Relisez-le, puis envoyez-le depuis votre adresse.</p>
      <a class="bouton-ouvrir-modale lien-messagerie">✉️ Ouvrir ma messagerie</a>
      <details>
        <summary>La messagerie ne s'ouvre pas ? Voir et copier le texte</summary>
        <p class="aide-moderation">À : ${escapeAttr(brouillon.a)}<br>Objet : ${escapeAttr(brouillon.sujet)}</p>
        <pre class="texte-email"></pre>
        <button type="button" class="lien-discret copier-email">📋 Copier le texte</button>
      </details>
    </div>`);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  corps.querySelector('.texte-email').textContent = brouillon.corps;
  const lien = corps.querySelector('.lien-messagerie');
  // Sauts de ligne en \r\n (norme des liens mailto, lue correctement par Outlook).
  lien.href = `mailto:${brouillon.a}?subject=${encodeURIComponent(brouillon.sujet)}&body=${encodeURIComponent(brouillon.corps.replace(/\n/g, '\r\n'))}`;
  const noter = () => appelApi(`/${window.COMMUNE_SLUG}/moderation/publications/decisions/${data.decision_id}/email-prepare`, { method: 'POST' }).catch(() => {});
  lien.addEventListener('click', () => {
    noter();
    setTimeout(() => { fermerModaleFormulaire(overlay); onFait?.(); }, 400);
  });
  corps.querySelector('.copier-email').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(brouillon.corps); afficherToastMessage('Texte copié.', 'succes'); noter(); }
    catch { afficherToastMessage('Sélectionnez le texte pour le copier.', 'info'); }
  });
  // Fermée sans ouvrir la messagerie : la liste se met quand même à jour (l'historique proposera
  // « Préparer l'email »).
  overlay.querySelector('.btn-fermer-modale').addEventListener('click', () => onFait?.());
}

async function leverSuspensionFiche(fiche, onFait) {
  if (!confirm(`Lever la suspension de « ${fiche.nom} » ?`)) return;
  const res = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/${fiche.id}/suspendre`, { method: 'DELETE' });
  if (res.ok) { afficherToastMessage('Suspension levée.', 'succes'); onFait?.(); }
}

// cible : { article_id } ou { event_id } d'une AUTRE commune ; masquer = true / false.
async function basculerPartageMasque(cible, masquer, onFait) {
  if (masquer && !confirm('Masquer cette publication pour les habitants de votre commune ? Elle reste visible ailleurs.')) return;
  const res = await appelApi(`/${window.COMMUNE_SLUG}/moderation/publications/partages-masques`, {
    method: masquer ? 'POST' : 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cible),
  });
  if (res.ok) { afficherToastMessage(masquer ? 'Masquée chez vous.' : 'De nouveau affichée chez vous.', 'succes'); onFait?.(); }
  else afficherToastMessage(messageErreurApi(await res.json().catch(() => ({})), 'Action impossible.'), 'erreur');
}

function boutonMasquerChezNous(cible, onFait) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lien-discret';
  btn.textContent = '🙈 Masquer chez nous';
  btn.addEventListener('click', () => basculerPartageMasque(cible, true, onFait));
  return btn;
}

const LIBELLES_DECISION = {
  retrait: '🚫 Retrait', restauration: '✓ Rétablie', suspension: '⏸️ Suspension', fin_suspension: '▶️ Fin de suspension',
  masquage_partage: '🙈 Masquée chez nous', fin_masquage_partage: '👁️ Réaffichée chez nous',
  suspension_mur: '⏸️ Suspension du mur', fin_suspension_mur: '▶️ Fin de suspension du mur',
};

async function ouvrirHistoriqueModeration() {
  const overlay = ouvrirModaleFormulaire('Décisions de modération', '<p>Chargement…</p>');
  const corps = overlay.querySelector('.corps-modale-formulaire');
  const rendre = async () => {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/moderation/publications/decisions`);
    if (!res.ok) { corps.innerHTML = '<p>Historique indisponible.</p>'; return; }
    const { decisions } = await res.json();
    if (!decisions.length) { corps.innerHTML = '<p>Aucune décision pour l\'instant.</p>'; return; }
    // Une publication masquée « chez nous » dont le dernier état est « masquée » peut être réaffichée.
    const dernierEtat = new Map();
    [...decisions].reverse().forEach((d) => { if (d.type.endsWith('masquage_partage')) dernierEtat.set(d.article_id || d.event_id, d.type); });
    corps.innerHTML = `
      <p class="aide-moderation">Les 50 dernières décisions de la mairie, gardées comme preuve en cas de contestation.</p>
      <ul class="liste-decisions-moderation">${decisions.map((d) => {
        const cle = d.article_id || d.event_id;
        const reafficher = d.type === 'masquage_partage' && dernierEtat.get(cle) === 'masquage_partage'
          ? `<button type="button" class="lien-discret" data-reafficher='${escapeAttr(JSON.stringify(d.article_id ? { article_id: d.article_id } : { event_id: d.event_id }))}'>Réafficher</button>` : '';
        return `<li>
          <strong>${LIBELLES_DECISION[d.type] || d.type}</strong> · ${new Date(d.created_at).toLocaleDateString('fr-FR')}
          <br>${escapeAttr(d.titre || d.fiche_nom || (d.habitant_nom ? `Habitant : ${d.habitant_nom}` : 'Publication supprimée depuis'))}
          ${d.habitant_nom && d.titre ? `<br><small>Auteur : ${escapeAttr(d.habitant_nom)}</small>` : ''}
          ${d.motif_libelle ? `<br><small>Motif : ${escapeAttr(d.motif_libelle)}${d.precision ? ` — ${escapeAttr(d.precision)}` : ''}</small>` : ''}
          ${d.jusqu_au ? `<br><small>Jusqu'au ${new Date(`${d.jusqu_au}T12:00:00`).toLocaleDateString('fr-FR')}</small>` : ''}
          ${['retrait', 'suspension', 'suspension_mur'].includes(d.type) ? `<br><small>${d.auteur_prevenu ? '✉️ Email préparé dans la messagerie' : '⚠️ Personne n\'a encore été prévenu'}</small>
            ${d.auteur_prevenu ? '' : `<button type="button" class="lien-discret" data-email="${escapeAttr(d.id)}">✉️ Préparer l'email</button>`}` : ''}
          ${reafficher}
          ${d.suspension_mur_active ? `<button type="button" class="lien-discret" data-lever-mur="${escapeAttr(d.habitant_id)}">Lever la suspension</button>` : ''}
        </li>`;
      }).join('')}</ul>`;
    corps.querySelectorAll('[data-reafficher]').forEach((btn) => btn.addEventListener('click', () =>
      basculerPartageMasque(JSON.parse(btn.dataset.reafficher), false, rendre)));
    corps.querySelectorAll('[data-email]').forEach((btn) => btn.addEventListener('click', async () => {
      const r = await appelApi(`/${window.COMMUNE_SLUG}/moderation/publications/decisions/${btn.dataset.email}/email`);
      if (r.ok) ouvrirPreparationEmail(await r.json(), '', rendre);
    }));
    corps.querySelectorAll('[data-lever-mur]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm('Lever la suspension du mur pour cet habitant ?')) return;
      const r = await appelApi(`/${window.COMMUNE_SLUG}/mur/habitants/${btn.dataset.leverMur}/suspendre`, { method: 'DELETE' });
      if (r.ok) { afficherToastMessage('Suspension levée.', 'succes'); rendre(); }
    }));
  };
  rendre();
}

// Bouton discret « 🛡️ Décisions de modération » (mairie seulement), placé sous une liste.
function boutonHistoriqueModeration() {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'lien-discret';
  btn.textContent = '🛡️ Décisions de modération';
  btn.addEventListener('click', ouvrirHistoriqueModeration);
  return btn;
}

// ── Charte de publication (migration 123) ──
// Lien « 📜 Charte de publication » sous le titre de l'Annuaire ; ouverture d'office pour la mairie
// et les responsables tant qu'ils n'ont pas cliqué « J'ai lu la charte » (preuve en base : qui,
// quand, quelle version). Le texte vient de /charte-publication.html : une seule source.
let charteDejaProposee = false;

async function ouvrirCharte(avecBoutonLu, apresLecture) {
  const overlay = ouvrirModaleFormulaire('Charte de publication', '<p>Chargement…</p>');
  const corps = overlay.querySelector('.corps-modale-formulaire');
  try {
    const page = new DOMParser().parseFromString(await (await fetch('/charte-publication.html')).text(), 'text/html');
    page.querySelectorAll('script, .retour, #nom-commune-charte, h1').forEach((el) => el.remove());
    corps.innerHTML = `<div class="contenu-charte">${page.body.innerHTML}</div>`;
  } catch {
    corps.innerHTML = '<p>Impossible de charger la charte. <a href="/charte-publication.html" target="_blank" rel="noopener">L\'ouvrir dans une page</a>.</p>';
  }
  if (!avecBoutonLu) return;
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = 'bouton-ouvrir-modale bouton-charte-lue';
  bouton.textContent = '✅ J\'ai lu la charte';
  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/charte/lue`, { method: 'POST' });
    if (!res.ok) { bouton.disabled = false; afficherToastMessage('Enregistrement impossible, réessayez.', 'erreur'); return; }
    fermerModaleFormulaire(overlay);
    afficherToastMessage('Merci, c\'est noté.', 'succes');
    apresLecture?.();
  });
  corps.appendChild(bouton);
}

async function charteALireMaintenant() {
  try {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/annuaire/charte`);
    return res.ok ? !!(await res.json()).a_lire : false;
  } catch { return false; }
}

// À l'ouverture de l'Annuaire : une fois par visite (sinon chaque rechargement de la liste la rouvrirait).
async function proposerCharteSiNecessaire() {
  if (charteDejaProposee) return;
  charteDejaProposee = true;
  if (await charteALireMaintenant()) ouvrirCharte(true);
}

// Avant qu'un responsable publie au nom de sa fiche : charte lue obligatoire, puis le formulaire
// s'ouvre. Renvoie true si on peut ouvrir le formulaire tout de suite.
async function exigerCharteAvantPublication(ouvrirFormulaire) {
  if (estGestionnaireModeration() || !(window.ASSOS_PUBLICATION || []).length) return true;
  if (!(await charteALireMaintenant())) return true;
  ouvrirCharte(true, ouvrirFormulaire);
  return false;
}
