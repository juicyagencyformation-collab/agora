// frontend/js/conseil.js
async function chargerConseil() {
  chargerConseilMembres();
  chargerPv();
  chargerProchainConseil();
}

// Sous-onglets « Comptes-rendus » / « Vos élus » (le bouton du haut suit : + Ajouter ou + Élu).
document.querySelectorAll('.sous-onglet-conseil-btn').forEach((btn) => btn.addEventListener('click', () => {
  const vue = btn.dataset.vueConseil;
  document.querySelectorAll('.sous-onglet-conseil-btn').forEach((b) => b.classList.toggle('active', b === btn));
  document.getElementById('onglet-conseil').dataset.vue = vue;
  document.getElementById('liste-pv').hidden = vue !== 'pv';
  document.getElementById('liste-conseil-membres').hidden = vue !== 'elus';
}));

// Carte « Prochain conseil », visible de tous ; « 📅 Agenda » télécharge l'événement (.ics).
let dateProchainConseil = null;
async function chargerProchainConseil() {
  const carte = document.getElementById('carte-prochain-conseil');
  if (!carte) return;
  const res = await appelApi(`/${window.COMMUNE_SLUG}/commune`).catch(() => null);
  if (!res?.ok) return;
  const { commune } = await res.json();
  const d = commune.prochain_conseil_date ? new Date(commune.prochain_conseil_date) : null;
  dateProchainConseil = d && d > new Date() ? d : null;
  const lien = document.getElementById('btn-modifier-date-conseil');
  if (lien) lien.textContent = dateProchainConseil ? '✏️ Modifier la date du prochain conseil' : '📅 Fixer la date du prochain conseil';
  carte.hidden = !dateProchainConseil;
  if (!dateProchainConseil) return;
  const jour = dateProchainConseil.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const heure = dateProchainConseil.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h').replace(/h00$/, 'h');
  carte.innerHTML = `
    <span class="ic-prochain-conseil" aria-hidden="true">🏛️</span>
    <span class="texte-prochain-conseil"><em>Prochain conseil</em><b>${jour.charAt(0).toUpperCase() + jour.slice(1)}</b><small>à ${heure} · séance publique</small></span>
    <button type="button" class="btn-agenda-conseil">📅 Agenda</button>`;
  carte.querySelector('.btn-agenda-conseil').addEventListener('click', telechargerIcsConseil);
}

function telechargerIcsConseil() {
  if (!dateProchainConseil) return;
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const fin = new Date(dateProchainConseil.getTime() + 2 * 3600 * 1000);
  const nomCommune = document.getElementById('nom-commune')?.textContent || 'la commune';
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Plateforme-Agora//Conseil//FR', 'BEGIN:VEVENT',
    `UID:conseil-${f(dateProchainConseil)}@plateforme-agora.fr`, `DTSTAMP:${f(new Date())}`,
    `DTSTART:${f(dateProchainConseil)}`, `DTEND:${f(fin)}`, `SUMMARY:Conseil municipal de ${nomCommune}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const lien = document.createElement('a');
  lien.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  lien.download = 'conseil-municipal.ics';
  lien.click();
  setTimeout(() => URL.revokeObjectURL(lien.href), 1000);
}

// Couleur stable par personne (initiales en rond de couleur quand il n'y a pas de photo).
const COULEURS_INITIALES = ['#2C5F6E', '#5C7A4E', '#B5651D', '#6B35A0', '#C0392B', '#4A8FA0', '#8B7355', '#2e8b57', '#d98a1c'];
function couleurInitiales(texte) {
  let h = 0;
  for (const c of texte) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COULEURS_INITIALES[h % COULEURS_INITIALES.length];
}
function avatarMembre(m, classe) {
  // Portrait décrit automatiquement (accessibilité, lot 3) : « Photo de Marie Dupont, adjointe ».
  if (m.photo_url) return `<span class="${classe}"><img src="${escapeAttr(m.photo_url)}" alt="${escapeAttr(`Photo de ${[m.prenom, m.nom].filter(Boolean).join(' ')}${m.fonction ? `, ${m.fonction}` : ''}`)}"></span>`;
  const ini = `${(m.prenom || '').charAt(0)}${(m.nom || '').charAt(0)}`.toUpperCase();
  return `<span class="${classe}" style="background:${couleurInitiales(`${m.prenom} ${m.nom}`)}">${escapeAttr(ini)}</span>`;
}

// ── Trombinoscope du conseil municipal (maire, adjoints, conseillers) ──

function estGestionnaireConseil() {
  return ['elu', 'maire', 'superadmin'].includes(window.ROLE);
}

async function chargerConseilMembres() {
  const zone = document.getElementById('liste-conseil-membres');
  if (!zone) return;
  const res = await appelApi(`/${window.COMMUNE_SLUG}/conseil-membres`);
  if (!res.ok) { zone.innerHTML = ''; return; }
  const { membres } = await res.json();
  zone.innerHTML = '';
  if (!membres.length) {
    zone.innerHTML = `<p class="dechets-vide">Le conseil municipal n'est pas encore renseigné.</p>`;
    return;
  }
  // Maire en tête, puis les adjoints dans l'ordre (1er, 2e, 3e…) — quel que soit l'ordre de saisie.
  const rang = (m) => {
    const f = m.fonction || '';
    if (/adjoint/i.test(f)) { const n = /(\d+)/.exec(f); return 1 + (n ? Number(n[1]) : 50); }
    return /maire/i.test(f) ? 0 : 100;
  };
  const executif = membres.filter((m) => /maire|adjoint/i.test(m.fonction || '')).sort((a, b) => rang(a) - rang(b));
  const conseillers = membres.filter((m) => !executif.includes(m));
  if (executif.length) {
    zone.insertAdjacentHTML('beforeend', '<p class="titre-groupe-conseil">Maire et adjoints</p>');
    executif.forEach((m) => zone.appendChild(renderMembreConseil(m, true)));
  }
  if (conseillers.length) {
    zone.insertAdjacentHTML('beforeend', `<p class="titre-groupe-conseil">${executif.length ? 'Conseillers municipaux' : 'Le conseil'}</p>`);
    const grille = document.createElement('div');
    grille.className = 'grille-conseil';
    conseillers.forEach((m) => grille.appendChild(renderMembreConseil(m, false)));
    zone.appendChild(grille);
  }
}

function renderMembreConseil(membre, enLigne = false) {
  const el = document.createElement('div');
  el.className = enLigne ? 'ligne-membre-conseil' : 'carte-membre-conseil';
  // Modifier / Supprimer (élus) rangés dans le menu « ··· » (panneau du bas, voir photo-du-jour.js).
  const menu = estGestionnaireConseil() ? `
    <details class="menu-photo-jour menu-membre-conseil"><summary aria-label="Actions">···</summary><div class="liste-menu-photo">
      <button type="button" data-action="modifier">✏️ Modifier</button>
      <button type="button" data-action="supprimer">🗑️ Retirer du conseil</button>
    </div></details>` : '';
  el.innerHTML = `
    ${avatarMembre(membre, 'photo-membre-conseil')}
    <div class="infos-membre-conseil">
      <strong>${escapeAttr(membre.prenom)} ${escapeAttr(membre.nom)}</strong>
      ${membre.fonction && enLigne ? `<span class="fonction-membre">${escapeAttr(membre.fonction)}</span>` : ''}
      ${membre.profession ? `<span class="profession-membre">${escapeAttr(membre.profession)}</span>` : ''}
      ${membre.contact ? `<span class="contact-membre">${texteAvecLiensCliquables(membre.contact)}</span>` : ''}
    </div>
    ${menu}
  `;
  el.querySelector('[data-action="modifier"]')?.addEventListener('click', () => ouvrirModaleMembreConseil(membre));
  el.querySelector('[data-action="supprimer"]')?.addEventListener('click', async () => {
    if (!confirm(`Retirer ${membre.prenom} ${membre.nom} du conseil ?`)) return;
    if (await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/conseil-membres/${membre.id}`, `${membre.prenom} ${membre.nom} retiré(e) du conseil.`)) chargerConseilMembres();
  });
  return el;
}

function initFormulaireMembreConseil() {
  const btn = document.getElementById('btn-ouvrir-creation-membre-conseil');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleMembreConseil());
}

function ouvrirModaleMembreConseil(membre = null) {
  const html = `
    <form id="form-membre-conseil">
      <label class="label-champ-edition">Prénom</label>
      <input type="text" id="prenom-membre" maxlength="100" required value="${membre ? escapeAttr(membre.prenom) : ''}">
      <label class="label-champ-edition">Nom</label>
      <input type="text" id="nom-membre" maxlength="100" required value="${membre ? escapeAttr(membre.nom) : ''}">
      <label class="label-champ-edition">Fonction</label>
      <input type="text" id="fonction-membre" maxlength="120" placeholder="Ex : Maire, Adjointe, Conseiller municipal" value="${membre ? escapeAttr(membre.fonction || '') : ''}">
      <label class="label-champ-edition">Profession</label>
      <input type="text" id="profession-membre" maxlength="120" placeholder="Ex : Agriculteur, Enseignante..." value="${membre ? escapeAttr(membre.profession || '') : ''}">
      <label class="label-champ-edition">Contact (optionnel)</label>
      <input type="text" id="contact-membre" maxlength="300" placeholder="Téléphone ou email" value="${membre ? escapeAttr(membre.contact || '') : ''}">
      <label class="label-champ-edition">Photo (optionnel)</label>
      ${membre?.photo_url ? `<div class="apercu-logo-commune"><img src="${membre.photo_url}" alt="Photo actuelle"></div>` : ''}
      <input type="file" id="photo-membre" accept="image/jpeg,image/png,image/webp">
      <button type="submit" style="margin-top:12px;">${membre ? 'Mettre à jour' : 'Ajouter'}</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire(membre ? 'Modifier le membre' : 'Ajouter un membre', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  corps.querySelector('#form-membre-conseil').addEventListener('submit', async (e) => {
    e.preventDefault();
    const donnees = {
      prenom: corps.querySelector('#prenom-membre').value.trim(),
      nom: corps.querySelector('#nom-membre').value.trim(),
      fonction: corps.querySelector('#fonction-membre').value.trim(),
      profession: corps.querySelector('#profession-membre').value.trim(),
      contact: corps.querySelector('#contact-membre').value.trim(),
    };
    if (!donnees.prenom || !donnees.nom) return;

    const boutonSubmit = corps.querySelector('button[type="submit"]');
    boutonSubmit.disabled = true;

    // Pas de compresserImage() : garde la transparence PNG (même raison que les autres logos).
    const fichier = corps.querySelector('#photo-membre').files[0];
    if (fichier) {
      const resPhoto = await appelApi(`/${window.COMMUNE_SLUG}/conseil-membres/photo-upload`, {
        method: 'POST', headers: { 'Content-Type': fichier.type }, body: fichier,
      });
      if (resPhoto.ok) { const { key } = await resPhoto.json(); donnees.photo_r2_key = key; }
      else { afficherToastMessage('Échec de l\'envoi de la photo.', 'erreur'); }
    }

    const res = membre
      ? await appelApi(`/${window.COMMUNE_SLUG}/conseil-membres/${membre.id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(donnees),
        })
      : await appelApi(`/${window.COMMUNE_SLUG}/conseil-membres`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(donnees),
        });

    boutonSubmit.disabled = false;
    if (res.ok) { fermerModaleFormulaire(overlay); chargerConseilMembres(); }
    else { const d = await res.json(); afficherToastMessage(texteErreur(d), 'erreur'); }
  });
}

// ── Comptes-rendus de séance (PV) — réutilise le système d'articles, section="conseil" ──

async function chargerPv() {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/actus?section=conseil`);
  if (!res.ok) return;
  const { articles } = await res.json();
  const conteneur = document.getElementById('liste-pv');
  conteneur.innerHTML = '';
  if (!articles.length) conteneur.innerHTML = `<p class="dechets-vide">Aucun compte-rendu pour l'instant.</p>`;
  articles.forEach((a) => conteneur.appendChild(renderPv(a)));
}

function renderPv(a) {
  const el = document.createElement('article');
  el.className = 'carte-article-compacte';
  const extraitBrut = texteBrutDepuisHtml(a.contenu_html).replace(/\s+/g, ' ').trim();
  // Date de la séance lue dans le titre (« … du 5 novembre 2026 »), sinon date de publication.
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const m = /du (\d{1,2})(?:er)? (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre) (\d{4})/i.exec(a.titre || '');
  const date = m ? new Date(Number(m[3]), MOIS.indexOf(m[2].toLowerCase()), Number(m[1])) : new Date(a.created_at);
  const titre = m && /^compte[- ]rendu/i.test(a.titre) ? `Séance du ${m[1]} ${m[2]}` : a.titre;
  el.classList.add('ligne-pv');

  el.innerHTML = `
    <button type="button" class="entete-article-compact">
      <span class="bloc-date-pv"><b>${date.getDate()}</b><small>${date.toLocaleDateString('fr-FR', { month: 'short' })}</small><i>${date.getFullYear()}</i></span>
      <div class="texte-entete-article">
        <h3 class="titre-article-compact">${escapeAttr(titre)}</h3>
        <p class="extrait-article-compact">${escapeAttr(extraitBrut)}</p>
        ${a.fichier_pv_type === 'pdf' ? '<span class="pastille-pdf">📄 PDF</span>' : ''}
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
      zoneDepliee.innerHTML = `<div class="contenu-article">${linkifierHtmlRiche(a.contenu_html)}</div>`;

      if (a.fichier_pv_url) {
        if (a.fichier_pv_type === 'pdf') {
          zoneDepliee.insertAdjacentHTML('beforeend', htmlLienPdf(a.fichier_pv_url, 'Ouvrir le compte-rendu', `Compte-rendu : ${a.titre}`));
        } else {
          const conteneurImg = document.createElement('div');
          conteneurImg.className = 'fichier-pv-apercu';
          const img = document.createElement('img');
          img.src = a.fichier_pv_url;
          rendrePhotoAgrandissable(img, a.fichier_pv_url, `Compte-rendu (image) : ${a.titre}`, a.titre);
          conteneurImg.appendChild(img);
          zoneDepliee.appendChild(conteneurImg);
        }
      }

      if (['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE)) {
        const bar = document.createElement('div');
        bar.className = 'actions-admin';
        bar.innerHTML = `<button data-action="supprimer">Supprimer</button>`;
        bar.querySelector('[data-action="supprimer"]').addEventListener('click', async () => {
          if (!confirm('Supprimer ce compte-rendu ?')) return;
          if (!await supprimerAvecMessage(`/${window.COMMUNE_SLUG}/actus/${a.id}`, 'Compte-rendu supprimé.')) return;
          chargerPv();
        });
        zoneDepliee.appendChild(bar);
      }
      zoneDepliee.dataset.rempli = 'true';
    }
  });

  return el;
}

function initFormulairePv() {
  const btn = document.getElementById('btn-ouvrir-creation-pv');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleCreationPv());
}

function ouvrirModaleCreationPv() {
  const html = `
    <form id="form-modale-pv">
      <input type="text" id="titre-pv-modale" placeholder="Titre (ex: Conseil du 12 septembre 2026)" maxlength="150" required>
      <label class="label-champ-edition">Compte-rendu (PDF, JPEG ou PNG — 15 Mo max)</label>
      <input type="file" id="fichier-pv-modale" accept="application/pdf,image/jpeg,image/png" required>
      <button type="submit" style="margin-top:12px;">Publier</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('Ajouter un compte-rendu', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  corps.querySelector('#form-modale-pv').addEventListener('submit', async (e) => {
    e.preventDefault();
    const titre = corps.querySelector('#titre-pv-modale').value.trim();
    const fichier = corps.querySelector('#fichier-pv-modale').files[0];
    if (!titre || !fichier) return;

    if (fichier.size > 15 * 1024 * 1024) {
      afficherToastMessage('Fichier trop volumineux (15 Mo maximum).', 'erreur');
      return;
    }
    const resUpload = await appelApi(`/${window.COMMUNE_SLUG}/actus/pv-upload`, {
      method: 'POST',
      headers: { 'Content-Type': fichier.type },
      body: fichier,
    });
    if (!resUpload.ok) {
      const d = await resUpload.json().catch(() => ({}));
      afficherToastMessage(d.erreur || 'Échec de l\'envoi du fichier.', 'erreur');
      return;
    }
    const { url: fichier_pv_url, type: fichier_pv_type } = await resUpload.json();

    const res = await appelApi(`/${window.COMMUNE_SLUG}/actus`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // contenu_html requis par le schéma (texte libre d'un article classique) mais sans objet
      // ici : le fichier joint est tout le contenu du compte-rendu, voir renderPv ci-dessus.
      body: JSON.stringify({ section: 'conseil', titre, contenu_html: '<p></p>', fichier_pv_url, fichier_pv_type }),
    });
    if (res.ok) {
      fermerModaleFormulaire(overlay);
      chargerPv();
    } else {
      const data = await res.json();
      afficherToastMessage(texteErreur(data, 'Erreur de publication'), 'erreur');
    }
  });
}

// ── Date du prochain conseil (admin/élu/superadmin) ──

function initFormulaireProchainConseil() {
  const form = document.getElementById('form-prochain-conseil');
  if (!form) return;
  document.getElementById('btn-modifier-date-conseil')?.addEventListener('click', () => { form.hidden = !form.hidden; });

  appelApi(`/${window.COMMUNE_SLUG}/commune`).then(async (res) => {
    if (!res.ok) return;
    const { commune } = await res.json();
    if (commune.prochain_conseil_date) {
      const input = document.getElementById('prochain-conseil-input');
      const d = new Date(commune.prochain_conseil_date);
      const pad = (n) => String(n).padStart(2, '0');
      input.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const valeur = document.getElementById('prochain-conseil-input').value;
    if (!valeur) return;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/commune`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prochain_conseil_date: new Date(valeur).toISOString() }),
    });
    if (res.ok) { afficherToastMessage('Date du prochain conseil enregistrée.', 'succes'); form.hidden = true; chargerProchainConseil(); }
    else afficherToastMessage('Erreur lors de l\'enregistrement.', 'erreur');
  });
}
