// frontend/js/thermometre.js
// Fait défiler jusqu'à un sondage précis et le déplie (venant d'un lien de notification).
function ouvrirSondageParId(id) {
  const carte = document.querySelector(`[data-sondage-id="${id}"]`);
  if (!carte) return;
  carte.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const resume = carte.querySelector('.resume-sondage');
  if (resume && resume.getAttribute('aria-expanded') !== 'true') resume.click();
}

async function chargerThermometre() {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/sondages`);
  if (!res.ok) return;
  const { sondages } = await res.json();
  const conteneur = document.getElementById('liste-sondages');
  conteneur.innerHTML = '';
  // Trois groupes (2026-11-30, maquette validée) : ce qui attend un vote d'abord, réponses
  // directement touchables ; puis les sondages déjà votés, compacts ; les terminés à la fin.
  const maintenant = new Date();
  const termine = (s) => s.closes_at && new Date(s.closes_at) <= maintenant;
  const groupes = [
    ['À voter', sondages.filter((s) => !termine(s) && !(s.mes_votes || []).length), 'a-voter'],
    ['Déjà votés', sondages.filter((s) => !termine(s) && (s.mes_votes || []).length), 'vote'],
    ['Terminés', sondages.filter(termine), 'termine'],
  ];
  if (!sondages.length) conteneur.innerHTML = '<p class="dechets-vide">Aucun sondage pour l\'instant.</p>';
  groupes.forEach(([titre, liste, etat]) => {
    if (!liste.length) return;
    conteneur.insertAdjacentHTML('beforeend', `<p class="titre-groupe-sondages">${titre}${etat === 'a-voter' ? ` <i>${liste.length}</i>` : ''}</p>`);
    liste.forEach((s) => conteneur.appendChild(renderCarteSondage(s, etat)));
  });
}

const pluralise = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
function echeanceSondage(s) {
  if (!s.closes_at) return '';
  const fin = new Date(s.closes_at);
  const jours = Math.ceil((fin - Date.now()) / 86400000);
  if (jours <= 0) return ` · terminé le ${fin.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
  return jours === 1 ? ' · se termine demain' : ` · se termine dans ${jours} jours`;
}

async function voterSondage(sondage, choix_ids) {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/sondages/${sondage.id}/vote`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ choix_ids }),
  });
  if (res.ok) traiterRecompense(await res.json());
  else { const d = await res.json().catch(() => ({})); afficherToastMessage(d.erreur || 'Vote non enregistré.', 'erreur'); }
  chargerThermometre();
}

// Barres de résultat (détail d'un sondage voté ou terminé) ; un toucher change son vote si ouvert.
function barresResultatSondage(sondage, modifiable) {
  const zone = document.createElement('div');
  zone.className = 'detail-sondage';
  const total = sondage.total_votes || 0;
  const mesVotes = sondage.mes_votes || [];
  sondage.choix.forEach((c) => {
    const pct = total ? Math.round((c.total / total) * 100) : 0;
    const choisi = mesVotes.includes(c.id);
    const barre = document.createElement('button');
    barre.type = 'button';
    barre.className = `option-sondage-barre ${choisi ? 'choisi' : ''}`;
    barre.disabled = !modifiable;
    barre.innerHTML = `<div class="option-sondage-remplissage" style="width:${pct}%"></div>
      <span class="option-sondage-label">${choisi ? '✓ ' : ''}${escapeAttr(c.label)}</span><span class="option-sondage-pct">${pct} %</span>`;
    if (modifiable) barre.addEventListener('click', () => {
      const nouveaux = sondage.multi_choix ? (choisi ? mesVotes.filter((v) => v !== c.id) : [...mesVotes, c.id]) : [c.id];
      if (nouveaux.length) voterSondage(sondage, nouveaux);
    });
    zone.appendChild(barre);
  });
  if (modifiable) zone.insertAdjacentHTML('beforeend', '<p class="aide-detail-sondage">Touchez une réponse pour changer votre vote.</p>');
  return zone;
}

function renderCarteSondage(sondage, etat) {
  const carte = document.createElement('div');
  carte.className = `carte-sondage carte-sondage--${etat}`;
  carte.dataset.sondageId = sondage.id;
  const total = sondage.total_votes || 0;
  const meta = `${pluralise(total, 'vote')}${sondage.multi_choix ? ' · plusieurs réponses' : ''}${echeanceSondage(sondage)}`;
  const enTete = [...sondage.choix].sort((a, b) => b.total - a.total)[0];
  const pctTete = total && enTete ? Math.round((enTete.total / total) * 100) : 0;
  const mesLibelles = sondage.choix.filter((c) => (sondage.mes_votes || []).includes(c.id)).map((c) => c.label);
  carte.innerHTML = `
    <h4 class="question-sondage">${escapeAttr(sondage.question)}</h4>
    <p class="meta-sondage">${meta}</p>
    ${etat === 'a-voter' ? '<div class="choix-sondage"></div>' : `
      <button type="button" class="resume-sondage" aria-expanded="false">
        <span class="barre-tete-sondage"><b style="width:${pctTete}%"></b></span>
        <small>${enTete && total ? `${escapeAttr(enTete.label)} · ${pctTete} %` : 'Pas encore de vote'}</small>
        <span class="chevron-sondage" aria-hidden="true">▾</span>
      </button>
      ${mesLibelles.length ? `<span class="mon-vote-sondage">✓ Vous avez voté « ${escapeAttr(mesLibelles.join(' », « '))} »</span>` : ''}`}
  `;

  if (etat === 'a-voter') {
    const zone = carte.querySelector('.choix-sondage');
    const coches = new Set();
    sondage.choix.forEach((c) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'reponse-sondage';
      b.textContent = c.label;
      b.addEventListener('click', () => {
        if (!sondage.multi_choix) { voterSondage(sondage, [c.id]); return; }
        if (coches.has(c.id)) coches.delete(c.id); else coches.add(c.id);
        b.classList.toggle('cochee', coches.has(c.id));
        valider.disabled = !coches.size;
      });
      zone.appendChild(b);
    });
    const valider = document.createElement('button');
    valider.type = 'button';
    valider.className = 'valider-sondage';
    valider.textContent = 'Valider mon vote';
    valider.disabled = true;
    valider.addEventListener('click', () => voterSondage(sondage, [...coches]));
    if (sondage.multi_choix) zone.appendChild(valider);
  } else {
    const resume = carte.querySelector('.resume-sondage');
    let detail = null;
    resume.addEventListener('click', () => {
      const ouvert = resume.getAttribute('aria-expanded') !== 'true';
      resume.setAttribute('aria-expanded', String(ouvert));
      if (ouvert && !detail) { detail = barresResultatSondage(sondage, etat === 'vote'); carte.appendChild(detail); }
      if (detail) detail.hidden = !ouvert;
    });
  }

  // Mairie : Modifier / Supprimer dans le menu « ··· » (panneau du bas, voir photo-du-jour.js).
  if (['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE)) {
    carte.insertAdjacentHTML('afterbegin', `
      <details class="menu-photo-jour menu-sondage"><summary aria-label="Actions">···</summary><div class="liste-menu-photo">
        <button type="button" data-action="modifier">✏️ Modifier le sondage</button>
        <button type="button" data-action="supprimer">🗑️ Supprimer le sondage</button>
      </div></details>`);
    carte.querySelector('[data-action="modifier"]').addEventListener('click', () => ouvrirModaleCreationSondage(sondage));
    carte.querySelector('[data-action="supprimer"]').addEventListener('click', async () => {
      if (!confirm('Supprimer ce sondage ?')) return;
      if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/sondages/${sondage.id}`, 'Sondage supprimé.')) return;
      chargerThermometre();
    });
  }
  return carte;
}

// ── Formulaire de création ET d'édition (admin/élu/superadmin) ──
// sondage fourni = édition (PATCH, préremplie, choix existants conservés par leur id pour ne
// pas perdre les votes déjà exprimés dessus) ; sinon création (POST). Même modale pour les
// deux, comme coups-de-main-form.js (ouvrirModaleCreationCoupDeMain).

let choixSondageThermoCompteur = 0;

function initFormulaireSondage() {
  const btn = document.getElementById('btn-ouvrir-creation-sondage');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleCreationSondage());
}

function ouvrirModaleCreationSondage(sondage = null) {
  const html = `
    <form id="form-modale-sondage">
      <input type="text" id="question-sondage-modale" placeholder="Question" maxlength="200" required value="${sondage ? escapeAttr(sondage.question) : ''}">
      <label style="font-size:13px;color:var(--roseau);"><input type="checkbox" id="multi-choix-sondage-modale-thermo" ${sondage?.multi_choix ? 'checked' : ''}> Plusieurs réponses possibles</label>
      <div id="liste-choix-sondage-modale-thermo"></div>
      <button type="button" id="btn-ajouter-choix-sondage-modale" style="background:transparent;color:var(--eau);border:1.5px solid var(--eauL);font-size:12px;padding:6px 10px;">+ Ajouter un choix</button>
      <label class="label-champ-edition">Date de clôture (optionnel)</label>
      <input type="datetime-local" id="closes-at-sondage-modale" value="${sondage ? isoVersDatetimeLocal(sondage.closes_at) : ''}">
      <button type="submit" style="margin-top:12px;">${sondage ? 'Mettre à jour' : 'Publier le sondage'}</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire(sondage ? 'Modifier le sondage' : 'Créer un sondage', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');
  choixSondageThermoCompteur = 0;

  corps.querySelector('#btn-ajouter-choix-sondage-modale').addEventListener('click', () => ajouterChoixSondageThermo(corps));
  if (sondage) {
    sondage.choix.forEach((ch) => ajouterChoixSondageThermo(corps, ch.label, ch.id));
  } else {
    ajouterChoixSondageThermo(corps);
    ajouterChoixSondageThermo(corps);
  }

  corps.querySelector('#form-modale-sondage').addEventListener('submit', async (e) => {
    e.preventDefault();
    const question = corps.querySelector('#question-sondage-modale').value.trim();
    const multi_choix = corps.querySelector('#multi-choix-sondage-modale-thermo').checked;
    const closesAtSaisi = corps.querySelector('#closes-at-sondage-modale').value;
    const choix = [...corps.querySelectorAll('.ligne-choix-sondage-modale')]
      .map((ligne) => ({
        id: ligne.dataset.choixId || undefined,
        label: ligne.querySelector('.choix-sondage-modale-thermo-input').value.trim(),
      }))
      .filter((ch) => ch.label);

    if (!question || choix.length < 2) {
      // Message rattaché au champ à compléter (lu avec lui par le lecteur d’écran).
      const champsChoix = [...corps.querySelectorAll('.choix-sondage-modale-thermo-input')];
      if (!question) signalerChampInvalide(corps.querySelector('#question-sondage-modale'), 'Indique la question du sondage.');
      else signalerChampInvalide(champsChoix.find((c) => !c.value.trim()) || champsChoix[champsChoix.length - 1], 'Indique au moins 2 choix.');
      return;
    }

    const donnees = {
      question, multi_choix, choix,
      closes_at: closesAtSaisi ? new Date(closesAtSaisi).toISOString() : null,
    };
    const res = sondage
      ? await appelApi(`/${window.COMMUNE_SLUG}/sondages/${sondage.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(donnees),
        })
      : await appelApi(`/${window.COMMUNE_SLUG}/sondages`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question, multi_choix, choix, ...(donnees.closes_at ? { closes_at: donnees.closes_at } : {}) }),
        });

    if (res.ok) {
      fermerModaleFormulaire(overlay);
      chargerThermometre();
    } else {
      const data = await res.json();
      alert(texteErreur(data, 'Erreur lors de l\'enregistrement'));
    }
  });
}

// texte/id fournis = choix existant (édition) ; sinon ligne vide (création).
function ajouterChoixSondageThermo(corps, texte = '', id = '') {
  choixSondageThermoCompteur++;
  const conteneur = corps.querySelector('#liste-choix-sondage-modale-thermo');
  const ligne = document.createElement('div');
  ligne.className = 'ligne-choix-sondage-modale';
  ligne.dataset.choixId = id;
  ligne.style.cssText = 'display:flex;gap:6px;align-items:center;margin-bottom:6px;';
  ligne.innerHTML = `
    <input type="text" class="choix-sondage-modale-thermo-input" placeholder="Choix ${choixSondageThermoCompteur}" maxlength="120" value="${escapeAttr(texte)}" style="flex:1;margin:0;">
    <button type="button" class="btn-retirer-choix-sondage" title="Retirer ce choix" style="background:transparent;color:var(--rouge);border:1.5px solid var(--eauL);font-size:12px;padding:6px 9px;flex-shrink:0;">✕</button>
  `;
  ligne.querySelector('.btn-retirer-choix-sondage').addEventListener('click', () => {
    if (conteneur.children.length <= 2) { alert('Un sondage doit avoir au moins 2 choix.'); return; }
    ligne.remove();
  });
  conteneur.appendChild(ligne);
}
