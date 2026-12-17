// frontend/js/photo-du-jour.js

async function chargerPhotoDuJour() {
  const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour`);
  if (!res.ok) return;
  const { photos, publications_aujourdhui, max_par_jour, deja_publiee_aujourdhui } = await res.json();

  const conteneur = document.getElementById('grille-photos-jour');
  conteneur.innerHTML = '';
  if (!photos.length) {
    conteneur.innerHTML = `<p class="dechets-vide">Aucune photo pour l'instant — soyez le premier !</p>`;
  }
  const medailles = calculerMedailles(photos);
  photos.forEach((p) => conteneur.appendChild(renderPhotoDuJour(p, medailles.get(p.id))));

  const btnCreation = document.getElementById('btn-ouvrir-creation-photo-jour');
  const compteur = document.getElementById('compteur-publications-jour');
  if (btnCreation) {
    btnCreation.hidden = deja_publiee_aujourdhui;
  }
  if (compteur) {
    compteur.textContent = max_par_jour > 1 ? `${publications_aujourdhui} photo${publications_aujourdhui > 1 ? 's' : ''} publiée${publications_aujourdhui > 1 ? 's' : ''} aujourd'hui, sur ${max_par_jour} possibles` : '';
  }
}

// Médailles discrètes sur les 3 photos les plus aimées de la galerie (au moins 1 like requis)
function calculerMedailles(photos) {
  const emojis = ['🥇', '🥈', '🥉'];
  const classees = photos.filter((p) => p.total_likes > 0).sort((a, b) => b.total_likes - a.total_likes);
  const medailles = new Map();
  classees.slice(0, 3).forEach((p, i) => medailles.set(p.id, emojis[i]));
  return medailles;
}

// Un seul menu « ··· » ouvert à la fois ; un toucher sur le voile (hors du menu) le referme.
document.addEventListener('click', (e) => {
  document.querySelectorAll('.menu-photo-jour[open]').forEach((d) => {
    // Le voile est dessiné par le résumé du menu : le toucher referme le menu tout seul.
    if (!d.contains(e.target)) d.open = false;
  });
}, true);

function renderPhotoDuJour(p, medaille) {
  const el = document.createElement('div');
  el.className = 'carte-photo-jour' + (p.est_moi ? ' ma-photo' : '');

  const netteforcee = p.est_moi || p.force_deflout;
  const flou = netteforcee ? 0 : Math.max(0, Math.round(16 * (1 - p.total_validations / p.seuil_validations)));
  const estGestionnairePhoto = ['admin', 'elu', 'maire', 'superadmin'].includes(window.ROLE);

  // Photo dégagée (2026-11-30, maquette validée) : sur l'image, seulement la médaille et le
  // symbole « libre de droit » ; nom, cœur et validation dans une bande dessous ; le reste
  // (libre de droit, signaler, déflouter, supprimer) dans le menu « ··· ».
  const menu = p.est_moi
    ? `<label class="toggle-libre-droit"><input type="checkbox" class="case-libre-droit" ${p.libre_de_droit ? 'checked' : ''}> Libre de droit</label>
       <button class="btn-supprimer-photo">🗑️ Supprimer ma photo</button>`
    : `<button class="btn-signaler-photo" ${p.deja_signale ? 'disabled' : ''}>${p.deja_signale ? '🚩 Signalée' : '🚩 Signaler'}</button>
       ${estGestionnairePhoto && flou > 0 ? '<button class="btn-deflouter-photo">👁️ Déflouter</button>' : ''}`;
  el.innerHTML = `
    <div class="image-photo-jour">
      <img src="${p.url}" style="filter:blur(${flou}px);" loading="lazy" alt="${escapeAttr(p.legende || `Photo du jour de ${p.est_moi ? 'vous' : `${p.auteur_prenom || ''} ${p.auteur_nom || ''}`.trim()}`)}">
      ${p.libre_de_droit ? '<span class="ruban-libre-droit" title="Libre de droit">©̸</span>' : ''}
      ${medaille ? `<span class="medaille-photo">${medaille}</span>` : ''}
    </div>
    <div class="bande-photo-jour">
      <span class="auteur-photo-jour">${p.est_moi ? 'Vous' : `${escapeAttr(p.auteur_prenom)} ${escapeAttr(p.auteur_nom)}`}${!p.est_moi && p.deja_valide ? ' <em title="Vous l\'avez validée">✓</em>' : ''}</span>
      ${p.legende ? `<span class="legende-photo-jour">${escapeAttr(p.legende)}</span>` : ''}
      <div class="actions-photo-jour">
        <button class="btn-like-photo ${p.deja_like ? 'like-actif' : ''}">❤️ ${p.total_likes}</button>
        ${!p.est_moi && !p.deja_valide ? `<button class="btn-valider-photo" title="Valider la photo">👍 ${p.total_validations}/${p.seuil_validations}</button>` : ''}
        <details class="menu-photo-jour"><summary aria-label="Plus d'actions">···</summary><div class="liste-menu-photo">${menu}</div></details>
      </div>
    </div>
  `;

  // Toute la carte ouvre le plein écran (pas seulement l'image, en grande partie recouverte par
  // l'overlay auteur/boutons sur une carte carrée déjà petite) — sauf les vrais contrôles
  // interactifs (boutons, case à cocher, son label), qui gardent leur propre comportement.
  el.addEventListener('click', (e) => {
    if (e.target.closest('button, input, label, details, .bande-photo-jour')) return;
    ouvrirLightbox(p.url, `blur(${flou}px)`, p.legende || '');
  });

  el.querySelector('.btn-like-photo').addEventListener('click', async () => {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour/${p.id}/liker`, { method: 'POST' });
    if (!res.ok) { const d = await res.json(); alert(texteErreur(d)); return; }
    chargerPhotoDuJour();
  });

  el.querySelector('.case-libre-droit')?.addEventListener('change', async (e) => {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour/${p.id}/libre-de-droit`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ libre_de_droit: e.target.checked }),
    });
    if (!res.ok) { e.target.checked = !e.target.checked; afficherToastMessage('Erreur lors de la mise à jour.', 'erreur'); return; }
    chargerPhotoDuJour();
  });

  // Suppression de sa propre photo (le serveur revérifie que c'est bien la nôtre). La limite
  // quotidienne reste consommée : supprimer ne permet pas d'en republier une autre le jour même.
  el.querySelector('.btn-supprimer-photo')?.addEventListener('click', async () => {
    if (!confirm('Supprimer votre photo ? Elle disparaîtra de la galerie.\n\nAttention : cela ne permet pas d\'en publier une autre aujourd\'hui.')) return;
    const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour/${p.id}`, { method: 'DELETE' });
    if (!res.ok) { const d = await res.json().catch(() => ({})); afficherToastMessage(d.erreur || 'Suppression impossible.', 'erreur'); return; }
    afficherToastMessage('Photo supprimée.', 'succes');
    chargerPhotoDuJour();
  });

  if (!p.est_moi) {
    el.querySelector('.btn-valider-photo')?.addEventListener('click', async () => {
      const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour/${p.id}/valider`, { method: 'POST' });
      if (!res.ok) { const d = await res.json(); alert(texteErreur(d)); return; }
      traiterRecompense(await res.clone().json());
      chargerPhotoDuJour();
    });
    el.querySelector('.btn-signaler-photo').addEventListener('click', async () => {
      if (!confirm('Signaler cette photo comme inappropriée ? Elle sera masquée en attente de revue par la mairie.')) return;
      const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour/${p.id}/signaler`, { method: 'POST' });
      if (!res.ok) { const d = await res.json(); alert(texteErreur(d)); return; }
      chargerPhotoDuJour();
    });
    el.querySelector('.btn-deflouter-photo')?.addEventListener('click', async () => {
      const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour/${p.id}/deflouter`, { method: 'PATCH' });
      if (!res.ok) { const d = await res.json(); alert(texteErreur(d)); return; }
      chargerPhotoDuJour();
    });
  }

  return el;
}

function initFormulairePhotoDuJour() {
  const btn = document.getElementById('btn-ouvrir-creation-photo-jour');
  if (!btn) return;
  btn.addEventListener('click', () => ouvrirModaleCreationPhotoJour());
}

function ouvrirModaleCreationPhotoJour() {
  const html = `
    <form id="form-modale-photo-jour">
      <input type="file" id="fichier-photo-jour-modale" aria-label="Photo du jour" title="Photo du jour" accept="image/*" required>
      <input type="text" id="legende-photo-jour-modale" placeholder="Légende (facultatif)" maxlength="140" style="margin-top:8px;">
      <label style="font-size:12.5px;color:var(--roseau);display:flex;align-items:center;gap:6px;margin:8px 0;">
        <input type="checkbox" id="libre-droit-photo-jour-modale" style="width:auto;margin:0;">
        J'autorise la mairie à réutiliser cette photo (libre de droit)
      </label>
      <button type="submit">Publier ma photo du jour</button>
    </form>
  `;
  const overlay = ouvrirModaleFormulaire('Photo du jour', html);
  const corps = overlay.querySelector('.corps-modale-formulaire');

  corps.querySelector('#form-modale-photo-jour').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fichier = corps.querySelector('#fichier-photo-jour-modale').files[0];
    if (!fichier) return;
    const legende = corps.querySelector('#legende-photo-jour-modale').value.trim();
    const libreDeDroit = corps.querySelector('#libre-droit-photo-jour-modale').checked;

    try {
      const compresse = await compresserImage(fichier, 1400, 0.8);
      const resUpload = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour/upload`, {
        method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: compresse,
      });
      if (!resUpload.ok) {
        const data = await resUpload.json().catch(() => ({}));
        alert(texteErreur(data, 'Upload refusé par le serveur.'));
        return;
      }
      const { key } = await resUpload.json();

      const res = await appelApi(`/${window.COMMUNE_SLUG}/photo-du-jour`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ r2_key: key, libre_de_droit: libreDeDroit, legende: legende || undefined }),
      });
      if (res.ok) {
        traiterRecompense(await res.clone().json());
        fermerModaleFormulaire(overlay);
        chargerPhotoDuJour();
      } else {
        const data = await res.json();
        alert(texteErreur(data, 'Erreur de publication'));
      }
    } catch {
      alert('Échec de la publication de la photo.');
    }
  });
}
