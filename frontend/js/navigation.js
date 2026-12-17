// frontend/js/navigation.js

// Acceptation obligatoire des CGU et de l'accord de sous-traitance RGPD (art. 28, article 10)
// — uniquement pour les rôles qui engagent juridiquement la commune (admin/élu/maire/superadmin),
// une fois par version des CGU (worker/src/lib/cgu.ts, VERSION_CGU). Le serveur garde la preuve :
// qui, quand, IP, texte exact accepté (migration 108, attestation dans le backoffice).
// Pas de bouton pour fermer sans accepter : contrairement aux autres overlays de cette page.
function afficherGateCguSousTraitance() {
  const overlay = document.createElement('div');
  overlay.className = 'overlay-cgu-soustraitance';
  overlay.innerHTML = `
    <div class="carte-cgu-soustraitance">
      <h2>Avant de continuer</h2>
      <p>Votre compte permet d'administrer cette commune sur Plateforme-Agora. Avant de poursuivre, nous avons
      besoin de l'accord de la commune sur la manière dont les données des habitants sont traitées.</p>
      <p>Les conditions générales d'utilisation (version du 20 novembre 2026) contiennent, à leur
      article 10, l'accord de sous-traitance de données personnelles prévu par l'article 28 du RGPD :
      données concernées, sécurité, sous-traitants, assistance pour l'exercice des droits, sort des
      données en fin de contrat. Il s'applique aussi lorsque le service est gratuit.</p>
      <label>
        <input type="checkbox" id="case-accepter-cgu-soustraitance">
        <!-- Texte dans un seul span : le label est en flex (dashboard.css), chaque morceau autour du
             lien deviendrait sinon une colonne à part. -->
        <span>J'ai lu et j'accepte, au nom de la commune, les <a href="conditions-utilisation.html" target="_blank">conditions générales d'utilisation</a>, y compris l'accord de sous-traitance RGPD (article 10). Je déclare être le maire, un élu titulaire d'une délégation, ou un agent habilité par le maire.</span>
      </label>
      <p class="erreur-accord-cgu" id="erreur-accord-cgu" role="alert"></p>
      <p style="font-size:12.5px">Un accusé de réception sera envoyé par email à vous et à la mairie.</p>
      <!-- Jamais grisé (2026-12-17) : un bouton désactivé ne dit pas pourquoi ; un appui sans la case
           cochée l'explique et y amène. -->
      <button type="button" class="btn-accepter-cgu" id="btn-accepter-cgu-soustraitance">Continuer</button>
    </div>
  `;
  document.body.appendChild(overlay);
  // Pas de fonction de fermeture : on ne quitte cet écran qu'en acceptant (Échap n'y fait rien).
  declarerDialogue(overlay, 'Avant de continuer : accord de la commune');

  const case_ = overlay.querySelector('#case-accepter-cgu-soustraitance');
  const bouton = overlay.querySelector('#btn-accepter-cgu-soustraitance');
  const erreur = overlay.querySelector('#erreur-accord-cgu');
  case_.setAttribute('aria-describedby', 'erreur-accord-cgu');
  case_.addEventListener('change', () => {
    if (!case_.checked) return;
    erreur.textContent = '';
    case_.removeAttribute('aria-invalid');
  });
  bouton.addEventListener('click', async () => {
    if (!case_.checked) {
      erreur.textContent = 'Cochez la case ci-dessus pour continuer.';
      case_.setAttribute('aria-invalid', 'true');
      case_.focus();
      return;
    }
    bouton.disabled = true;
    bouton.textContent = 'Enregistrement…';
    try {
      await appelApi(`/${window.COMMUNE_SLUG}/auth/accepter-cgu-soustraitance`, { method: 'POST' });
    } catch { /* la case reste cochée ; on laisse passer plutôt que de bloquer sur un souci réseau */ }
    overlay.remove();
  });
}

async function initUtilisateur() {
  try {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/auth/me`);
    // Utilisateur arrivé sur une commune qui n'est pas la sienne (URL modifiée à la main,
    // mauvais lien...) : le serveur refuse (403) et indique sa vraie commune. On l'y renvoie.
    if (res.status === 403) {
      const err = await res.json().catch(() => ({}));
      if (err.votre_commune && err.votre_commune !== window.COMMUNE_SLUG) {
        window.location.href = `/${err.votre_commune}/`;
      }
      return;
    }
    if (!res.ok) return;
    const data = await res.json();
    window.USER_ID = data.user_id;
    window.ROLE = data.role;

    // Série de connexion comptée ici (ouverture de l'app) : si des badges de palier / une montée
    // de niveau viennent d'être débloqués, on les met en attente de célébration (jouée à la fin
    // de initApp, comme les récompenses du login). On n'écrase pas celles déjà posées au login.
    // Célébration du parrainage (migration 127) : déjà marquée « fêtée » côté serveur, donc jamais
    // perdue même si la connexion a posé ses propres récompenses avant (on fusionne).
    if (data.celebration_parrainage) {
      let deja = {};
      try { deja = JSON.parse(sessionStorage.getItem('agora_recompenses_connexion') || '{}'); } catch { deja = {}; }
      sessionStorage.setItem('agora_recompenses_connexion', JSON.stringify({ ...deja, celebration_parrainage: data.celebration_parrainage }));
    }
    if (((data.nouveaux_badges && data.nouveaux_badges.length) || data.monte_de_niveau || data.streak_du_jour)
        && !sessionStorage.getItem('agora_recompenses_connexion')) {
      sessionStorage.setItem('agora_recompenses_connexion', JSON.stringify({
        nouveaux_badges: data.nouveaux_badges || [],
        monte_de_niveau: !!data.monte_de_niveau,
        niveau: data.niveau,
        streak_du_jour: !!data.streak_du_jour,
        streak_actuel: data.streak_actuel,
      }));
    }
    document.body.classList.toggle('est-admin', ['admin', 'elu', 'maire', 'superadmin'].includes(data.role));
    document.body.classList.toggle('est-gestionnaire-roles', ['elu', 'maire', 'superadmin'].includes(data.role));
    document.body.classList.toggle('est-superadmin', data.role === 'superadmin');
    if (data.cgu_sous_traitance_a_accepter) afficherGateCguSousTraitance();

    const peutVoirModeration = ['admin', 'elu', 'maire', 'superadmin'].includes(data.role);
    // « Ma commune » (réglages) : mêmes personnes que Modération.
    document.querySelectorAll('[data-onglet="moderation"], [data-onglet="commune"]').forEach((btn) => {
      btn.style.display = peutVoirModeration ? '' : 'none';
    });

    // Bulletin n'est plus une publication citoyenne : un espace de rédaction interne au
    // conseil/admin (voir bulletin.js) — un citoyen n'a rien à y faire.
    document.querySelectorAll('[data-onglet="bulletin"]').forEach((btn) => {
      btn.style.display = peutVoirModeration ? '' : 'none';
    });
    // Journal papier : ESSAI réservé au superadmin (le Worker refuse aussi tout autre rôle).
    document.querySelectorAll('[data-onglet="journal"]').forEach((btn) => {
      btn.style.display = data.role === 'superadmin' ? '' : 'none';
    });

    // Associations au nom desquelles publier (annuaire.js) — sans attendre : rien d'autre n'en
    // dépend au démarrage, seuls les formulaires de publication s'en servent.
    if (typeof chargerAssociationsPublication === 'function') chargerAssociationsPublication();
  } catch {}
}

// Onglets désactivés par la mairie : cle (API) -> data-onglet (HTML), pour retrouver les
// boutons de nav correspondants dans les deux sens (verrouillage ET clic, voir ci-dessous).
const CORRESPONDANCE_ONGLETS = {
  actualites: 'actualites', alertes: 'alertes', thermometre: 'thermometre',
  mur: 'mur', agenda: 'agenda', coups_de_main: 'coups-de-main',
  chasse_tresor: 'chasse-tresor', conseil: 'conseil', profil: 'profil',
  annuaire: 'annuaire', bulletin: 'bulletin', photo_du_jour: 'photo-du-jour', enigmes: 'enigmes',
  lois: 'lois', memoire: 'memoire',
};
// cle HTML (data-onglet) -> cle API, sens inverse de CORRESPONDANCE_ONGLETS, pour le clic.
const CORRESPONDANCE_ONGLETS_INVERSE = Object.fromEntries(
  Object.entries(CORRESPONDANCE_ONGLETS).map(([api, html]) => [html, api]),
);
// Onglets actuellement verrouillés (non actifs pour cette commune) — alimenté par
// initVisibiliteOnglets, lu par le gestionnaire de clic global plus bas.
const ongletsVerrouilles = new Set();

async function initVisibiliteOnglets() {
  try {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/moderation/onglets`);
    if (!res.ok) return;
    const { onglets } = await res.json();

    // Seuls élu/maire/superadmin peuvent réellement demander un upgrade (voir la hiérarchie des
    // rôles, CLAUDE.md) : eux seuls voient l'onglet grisé-cliquable avec la popup d'upsell (voir
    // POST /moderation/onglets/:cle/verrouille-clique et onboarding-drip.ts). Citoyen ET admin
    // n'ont aucun pouvoir sur un upgrade — un onglet grisé n'est pour eux que de la confusion,
    // donc entièrement caché, sans popup.
    const estDecideur = ['elu', 'maire', 'superadmin'].includes(window.ROLE);

    onglets.forEach(({ cle, actif }) => {
      const cleHtml = CORRESPONDANCE_ONGLETS[cle];
      if (!cleHtml || actif) return;
      ongletsVerrouilles.add(cleHtml);
      document.querySelectorAll(`[data-onglet="${cleHtml}"], [data-sousonglet="${cleHtml}"]`).forEach((btn) => {
        if (estDecideur) btn.classList.add('onglet-verrouille');
        else btn.style.display = 'none';
      });
    });
    if (estDecideur) rangerModulesVersionComplete();
  } catch {}
}

// Maire et élus d'une commune en version gratuite : les modules de la version complète sont
// regroupés à part (« ✨ Avec la version complète »), comme un catalogue à découvrir plutôt que des
// boutons grisés mêlés aux autres (2026-11-30). Les boutons gardent leur gestionnaire de clic
// (fenêtre d'aperçu) : on les déplace, on ne les recrée pas.
function rangerModulesVersionComplete() {
  const grille = document.querySelector('.grille-feuille-plus');
  const dansPlus = grille ? [...grille.querySelectorAll('button.onglet-verrouille')] : [];
  if (dansPlus.length && !document.querySelector('.bloc-plus-complet')) {
    const bloc = document.createElement('div');
    bloc.className = 'bloc-plus-complet';
    bloc.innerHTML = '<p class="titre-plus-complet">✨ Avec la version complète<small>Touchez un module pour le découvrir</small></p><div class="grille-feuille-plus"></div>';
    dansPlus.forEach((b) => bloc.querySelector('.grille-feuille-plus').appendChild(b));
    grille.after(bloc);
  }
  const nav = document.querySelector('.sidebar-nav');
  const dansNav = nav ? [...nav.querySelectorAll('button.onglet-verrouille')] : [];
  if (dansNav.length && !nav.querySelector('.titre-nav-complet')) {
    const titre = document.createElement('p');
    titre.className = 'titre-nav-complet';
    titre.textContent = '✨ Avec la version complète';
    nav.appendChild(titre);
    dansNav.forEach((b) => nav.appendChild(b));
  }
}

// Aperçu de chaque module dans la fenêtre « version complète » : vraie capture de la démo
// Bonvivre (frontend/img/modules/, mêmes images que le carrousel du site).
const CAPTURES_MODULES = {
  actualites: 'actualites', agenda: 'agenda', alertes: 'alertes', thermometre: 'thermometre', mur: 'mur',
  'coups-de-main': 'coups-de-main', 'chasse-tresor': 'chasse-tresor', enigmes: 'chasse-tresor', conseil: 'conseil',
  annuaire: 'annuaire', bulletin: 'bulletin', 'photo-du-jour': 'photo-du-jour', memoire: 'memoire', lois: 'lois',
};

// Couleur de la mairie trop claire pour du texte : corrigée à l'affichage (couleurLisible, utils.js) ;
// couleur d'accent trop foncée pour servir de fond clair : éclaircie (couleurClaire, utils.js).
function appliquerTheme(commune) {
  if (commune.couleur_theme) document.documentElement.style.setProperty('--eau', couleurLisible(commune.couleur_theme));
  if (commune.couleur_accent) document.documentElement.style.setProperty('--aube', couleurClaire(commune.couleur_accent));
}

async function initCommune() {
  try {
    const res = await appelApi(`/${window.COMMUNE_SLUG}/commune`);
    if (!res.ok) return;
    const { commune } = await res.json();
    window.COMMUNE_LAT = commune.lat ?? 43.6047;
    window.COMMUNE_LNG = commune.lng ?? 1.4442;
    window.COMMUNE_COORDS_MANQUANTES = commune.lat === null;
    window.COMMUNE_LOGO_URL = commune.logo_url ?? null;
    window.COMMUNE_NOM = commune.nom ?? ''; // gravé sur les médailles des badges de parcours
    window.COMMUNE_ACCES_LIBRE = !!commune.acces_libre;
    // Géocachettes : sans mairie équipée (espace citoyen), c'est Plateforme-Agora qui valide.
    window.COMMUNE_ESPACE_OFFICIEL = commune.espace_officiel !== false;
    // Espace citoyen (non adopté par la mairie, migration 100) : bandeau d'information. Absent
    // = officiel par prudence (jamais de bandeau à tort sur une vraie commune cliente).
    if (commune.espace_officiel === false && !commune.acces_libre && !window.EST_EXPLORATEUR) afficherBandeauEspaceCitoyen(commune.nom);
    if (commune.nom) document.getElementById('nom-commune').textContent = commune.nom;
    if (commune.marque) appliquerMarqueCommune(commune.nom, commune.marque);
    appliquerTheme(commune);
  } catch {}
}

// Offre complète ou fondatrice avec logo (worker/src/lib/marque-commune.ts) : logo dans
// l'en-tête, et nom + icône de la commune quand on ajoute l'appli à l'écran d'accueil. iPhone :
// lus dans la page au moment de l'ajout ; Android : dans le manifest (functions/[[path]].js).
function appliquerMarqueCommune(nom, marque) {
  const logo = document.getElementById('logo-entete');
  if (logo) { logo.src = marque.logo_url; logo.alt = `Logo de ${nom}`; logo.hidden = false; }
  if (marque.icone_url) document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href', marque.icone_url);
  // Nom sous l'icône de l'écran d'accueil : balise déjà présente dans index.html (« Plateforme-Agora »),
  // car le titre de la page change désormais avec l'onglet (« Actualités · Bonvivre »).
  let meta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'apple-mobile-web-app-title';
    document.head.appendChild(meta);
  }
  meta.content = nom;
}

// Espace ouvert par les habitants, pas (encore) géré par la mairie : à dire clairement, pour que
// personne ne le prenne pour la communication officielle de la commune (voir CGU, article 2 bis).
// Refermable pour la session ; il revient à la prochaine ouverture de l'app.
function afficherBandeauEspaceCitoyen(nomCommune) {
  const zone = document.getElementById('bandeau-espace-citoyen');
  if (!zone) return;
  try { if (sessionStorage.getItem('agora_bandeau_citoyen_ferme')) return; } catch { /* stockage indisponible */ }
  const sujet = encodeURIComponent(`Gestion officielle de l'espace de ${nomCommune}`);
  zone.innerHTML = `
    <span>🏘️ Espace ouvert par les habitants ${/^[aeiouyhàâäéèêëîïôöûùü]/i.test(nomCommune) ? 'd’' : 'de '}${escapeAttr(nomCommune)}, <strong>non géré par la mairie</strong>.
    Vous êtes élu(e) ? <a href="mailto:contact@plateforme-agora.fr?subject=${sujet}">Demandez la gestion officielle</a>.</span>
    <button type="button" aria-label="Fermer">✕</button>`;
  zone.hidden = false;
  zone.querySelector('button').addEventListener('click', () => {
    zone.hidden = true;
    try { sessionStorage.setItem('agora_bandeau_citoyen_ferme', '1'); } catch { /* stockage indisponible */ }
  });
}

const CHARGEURS = {
  accueil: () => chargerDashboard(),
  actualites: () => chargerArticles(),
  alertes: () => chargerAlertes(),
  thermometre: () => chargerThermometre(),
  mur: () => initMur(),
  agenda: () => chargerAgenda(),
  'coups-de-main': () => chargerCoupsDeMain(),
  'chasse-tresor': () => { chargerChasses(); chargerEnigmes(); chargerGeocachettes(); },
  conseil: () => chargerConseil(),
  annuaire: () => chargerAnnuaire(),
  bulletin: () => chargerBulletin(),
  journal: () => chargerJournal(),
  'photo-du-jour': () => chargerPhotoDuJour(),
  memoire: () => chargerMemoire(),
  profil: () => { chargerProfil(); initReglagesNotificationsProfil(); initSectionInstallationProfil(); chargerComptesLies(); },
  lois: () => chargerLois(),
  moderation: () => chargerPanneauModeration(),
  commune: () => chargerPanneauCommune(),
};
const dejaCharges = new Set();

// Seuls ces onglets restent directement visibles dans la barre du bas mobile (voir index.html,
// .barre-onglets) — le reste se trouve derrière le bouton "Plus", pour ne pas donner ~15
// onglets à digérer d'un coup à quelqu'un qui découvre l'appli.
const ONGLETS_BARRE_PRINCIPALE = ['accueil', 'actualites', 'agenda', 'alertes', 'coups-de-main'];

function activerOnglet(cle) {
  // Explorateur : seuls les jeux et le profil existent, y compris via le bouton retour.
  if (window.EST_EXPLORATEUR && cle !== 'profil') cle = 'chasse-tresor';
  document.querySelectorAll('.onglet-contenu').forEach((s) => s.hidden = true);
  document.getElementById(`onglet-${cle}`).hidden = false;

  document.querySelectorAll('.barre-onglets button, .sidebar-nav button, .feuille-plus-onglets button').forEach((b) => {
    b.classList.toggle('active', b.dataset.onglet === cle);
    // Lu « page actuelle » par le lecteur d'écran (la seule classe CSS ne se voit qu'à l'œil).
    if (b.dataset.onglet === cle) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  // Titre de la page : « Actualités · Bonvivre », annoncé à chaque changement d'onglet.
  const libelle = document.querySelector(`.sidebar-nav button[data-onglet="${cle}"] > span:last-child`)?.textContent?.trim();
  document.title = [libelle, window.COMMUNE_NOM || 'Plateforme-Agora'].filter(Boolean).join(' · ');
  // L'onglet actif vit dans la feuille "Plus" (pas dans les 5 boutons principaux) : le bouton
  // "Plus" lui-même reste visuellement marqué actif, sinon la barre du bas semble ne rien
  // signaler du tout une fois la feuille refermée.
  document.getElementById('btn-ouvrir-plus-onglets')?.classList.toggle('active', !ONGLETS_BARRE_PRINCIPALE.includes(cle));
  document.getElementById('feuille-plus-onglets').hidden = true;

  // Bouton retour du téléphone (voir aussi le popstate dans utils.js) : depuis un onglet ≠
  // Accueil, un seul niveau d'historique suffit (Accueil ↔ onglet courant), qu'on pousse en
  // le quittant et qu'on consomme en y revenant — que ce soit via un clic direct sur "Accueil"
  // ou via le bouton retour lui-même.
  if (cle !== 'accueil' && !history.state?.agoraOnglet) {
    history.pushState({ agoraOnglet: true }, '');
  } else if (cle === 'accueil' && history.state?.agoraOnglet) {
    history.back();
  }

  if (cle === 'accueil' || cle === 'profil' || !dejaCharges.has(cle)) {
    CHARGEURS[cle]?.();
    dejaCharges.add(cle);
  }
}

// Modale affichée au clic sur un module verrouillé — réutilise ouvrirModaleFormulaire (utils.js)
// plutôt que de dupliquer la mécanique d'overlay. Titre + corps viennent de contenu-texte.ts
// (éditables depuis le backoffice) ; repli sur ces mêmes textes si le fetch échoue. Log aussi
// l'événement d'activation côté serveur (best-effort, ne bloque jamais l'affichage de la modale).
const REPLI_POPUP_VERROUILLE_TITRE = 'Ce module fait partie de l\'offre complète';
const REPLI_POPUP_VERROUILLE_CORPS = `
  <p>Le module <strong>{{module}}</strong> s'active avec les formules Autonomie et Accompagné.</p>
  <p>Vous voulez voir ce que ça donnerait concrètement pour votre commune&nbsp;? Contactez-nous à
  contact@plateforme-agora.fr.</p>
`;

async function ouvrirModaleModuleVerrouille(cleHtml) {
  const cleApi = CORRESPONDANCE_ONGLETS_INVERSE[cleHtml];
  const libelle = (typeof LABELS_ONGLET !== 'undefined' && LABELS_ONGLET[cleApi]) || 'Ce module';
  const textes = await chargerContenuTexteCitoyen();
  const titre = textes.popup_verrouille_titre || REPLI_POPUP_VERROUILLE_TITRE;
  const corps = (textes.popup_verrouille_corps || REPLI_POPUP_VERROUILLE_CORPS).replace(/\{\{module\}\}/g, libelle);
  const overlay = ouvrirModaleFormulaire(titre, `<div class="texte-popup-verrouille">${corps}</div>`);
  const zoneCorps = overlay.querySelector('.corps-modale-formulaire');
  // Compris d'un coup d'œil (2026-12-03, demandé par Léandre) : en tête, le module — icône, nom, ce
  // qu'il apporte — et une vignette de la démo qui s'ouvre en grand au toucher (au lieu d'une grande
  // capture qui repoussait tout le reste sous le pli).
  const capture = CAPTURES_MODULES[cleHtml];
  const description = (typeof DESCRIPTIONS_ONGLETS_FORMULE !== 'undefined' && DESCRIPTIONS_ONGLETS_FORMULE[cleApi]) || null;
  if (zoneCorps && (capture || description)) {
    const urlCapture = capture ? `/img/modules/${capture}.webp?v=20261203-1` : null;
    const tete = document.createElement('div');
    tete.className = 'tete-module-verrouille';
    tete.innerHTML = `
      ${urlCapture ? `<button type="button" class="vignette-module-verrouille" aria-label="Agrandir l’aperçu du module ${escapeAttr(libelle)}">
        <img src="${urlCapture}" alt=""><span>🔍 Agrandir</span></button>` : ''}
      <div class="texte-module-verrouille">
        <b>${description ? `${description[0]} ` : ''}${escapeAttr(description ? description[1] : libelle)}</b>
        ${description?.[2] ? `<p>${escapeAttr(description[2])}</p>` : ''}
        ${urlCapture ? '<small>Aperçu dans Bonvivre, notre commune de démonstration.</small>' : ''}
      </div>`;
    tete.querySelector('.vignette-module-verrouille')?.addEventListener('click', () => ouvrirLightbox(urlCapture));
    zoneCorps.prepend(tete);
  }
  const lienModules = () => {
    if (!zoneCorps || !overlay.isConnected) return;
    const lien = document.createElement('a');
    lien.className = 'lien-tous-modules';
    lien.href = 'https://plateforme-agora.fr/#modules';
    lien.target = '_blank';
    lien.rel = 'noopener';
    lien.textContent = 'Voir tous les modules en images →';
    zoneCorps.appendChild(lien);
  };
  // Prix de la commune et bouton « Demander à changer de formule » (formule.js, 2026-11-18).
  if (cleApi && typeof completerPopupModuleVerrouille === 'function') {
    Promise.resolve(completerPopupModuleVerrouille(overlay, cleApi)).catch(() => {}).finally(lienModules);
  } else lienModules();
  if (cleApi) {
    appelApi(`/${window.COMMUNE_SLUG}/moderation/onglets/${cleApi}/verrouille-clique`, { method: 'POST' }).catch(() => {});
  }
}

document.querySelectorAll('.barre-onglets button[data-onglet], .sidebar-nav button, .feuille-plus-onglets button[data-onglet]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.classList.contains('onglet-verrouille')) { ouvrirModaleModuleVerrouille(btn.dataset.onglet); return; }
    activerOnglet(btn.dataset.onglet);
    focaliserOnglet(btn.dataset.onglet);
  });
});

// Après un clic sur un onglet, le focus passe au titre de la section ouverte : le lecteur d'écran
// lit « Actualités, titre 2 » au lieu de rester sur le bouton, et Tab repart du haut de la section.
// Seulement sur action de la personne (jamais à l'ouverture de l'appli).
function focaliserOnglet(cle) {
  const section = document.getElementById(`onglet-${window.EST_EXPLORATEUR && cle !== 'profil' ? 'chasse-tresor' : cle}`);
  if (!section) return;
  // Titre du bandeau s'il y en a un ; sinon (Accueil, Profil, Explorer…) la section elle-même,
  // nommée comme son onglet pour être annoncée.
  const titre = section.querySelector('.bandeau-onglet > h2');
  const cible = titre && titre.getClientRects().length ? titre : section;
  if (cible === section && !section.hasAttribute('aria-label')) {
    const nom = document.querySelector(`.sidebar-nav button[data-onglet="${cle}"] > span:last-child`)?.textContent?.trim();
    if (nom) section.setAttribute('aria-label', nom);
  }
  if (!cible.hasAttribute('tabindex')) cible.setAttribute('tabindex', '-1');
  cible.focus({ preventScroll: true });
}

// Feuille « Plus » : une fenêtre au sens du lecteur d'écran (Échap et Tab gérés dans utils.js) ;
// le focus entre dedans à l'ouverture et revient au bouton « Plus » à la fermeture.
function fermerFeuillePlus() {
  document.getElementById('feuille-plus-onglets').hidden = true;
  document.getElementById('btn-ouvrir-plus-onglets')?.focus({ preventScroll: true });
}
document.getElementById('btn-ouvrir-plus-onglets')?.addEventListener('click', () => {
  const feuille = document.getElementById('feuille-plus-onglets');
  feuille.hidden = false;
  feuille.fermerDialogue = fermerFeuillePlus;
  feuille.querySelector('.grille-feuille-plus button:not([style*="display: none"]):not([style*="display:none"])')?.focus({ preventScroll: true });
});
document.getElementById('btn-fermer-plus-onglets')?.addEventListener('click', fermerFeuillePlus);
document.getElementById('fond-feuille-plus')?.addEventListener('click', fermerFeuillePlus);

(async function initApp() {
  document.body.classList.toggle('mode-explorateur', window.EST_EXPLORATEUR);
  await initUtilisateur();
  await initCommune();
  await initVisibiliteOnglets();
  // Chaque étape isolée : une seule qui plante sur un téléphone (ex. iPhone sans notifications
  // web, 2026-11-14) ne doit plus empêcher les suivantes ni l'ouverture de l'accueil.
  const etapes = [
    initFormulaireArticle, initFormulaireAlerte, initToggleCarteAlertes, initToggleArchivesAlerte,
    initFormulaireAgenda, initToggleHistoriqueAgenda, initToggleCarteAgenda, initToggleCarteAutourDeMoi,
    initSousOngletsAgenda, initFormulaireMur, initFormulaireChasse, initToggleArchivesChasses,
    initFormulaireCoupDeMain, initFormulaireDechets, initFormulaireDechetsException, initFormulaireSondage,
    initFormulairePv, initFormulaireMembreConseil, initFormulaireProchainConseil, initFormulaireAnnuaire,
    initFormulaireBulletin, initFormulaireRubrique, initFormulairePhotoDuJour, initFormulaireMemoire,
    initFormulaireEnigme, initSousOngletsChasse, initGeocachettes, initVoletSeuilPhoto, initVoletLogo, initVoletCouleurs,
    initVoletEnigme, initVoletMur, initFormulaireMessageMairie, initVoletRegional,
    initVoletSyncLois, initVoletsGeneriquesModeration, initFormulaireInfosMairie,
    initFormulaireBadgeCitoyen, initBoutonDeconnexionProfil, initTogglesCategoriesProfil, initBadgeEntete,
    // Pas d'onboarding pour un Explorateur : de passage, il joue dans le navigateur et ne reçoit aucune notification.
    () => { if (!window.EST_EXPLORATEUR) initOnboardingPwa(); },
    initLiensDirectsNotification, initFormulaireLoi, initConfirmationsPresence,
  ];
  for (const etape of etapes) {
    try { etape(); } catch (err) { console.error('Démarrage :', etape.name || 'étape', err); }
  }
  // Sans attendre : sur iPhone, l'enregistrement du service worker peut tarder, et rien ici n'en
  // dépend (les notifications le relancent elles-mêmes si besoin, voir notifications.js).
  initServiceWorker();
  // ?village=<slug> : arrivée depuis l'affiche QR d'un village (jouer.html) — on ouvre ses jeux,
  // en visite si ce n'est pas sa propre commune. Paramètre retiré ensuite (pas de ré-entrée au
  // rechargement de la page).
  // ?cachette=<code> (QR d'une géocachette scanné avec l'appareil photo, via jouer.html) : on ouvre
  // directement « J'ai trouvé » avec ce code, qui vérifie aussitôt la position.
  const paramsDemarrage = new URLSearchParams(window.location.search);
  const villageDemande = paramsDemarrage.get('village');
  const cachetteDemandee = paramsDemarrage.get('cachette');
  // ?objet=<code> : QR d'un objet voyageur (migration 139) : on ouvre « Prendre l'objet ».
  const objetDemande = paramsDemarrage.get('objet');
  activerOnglet(villageDemande || cachetteDemandee || objetDemande ? 'chasse-tresor' : 'accueil');
  if (villageDemande || cachetteDemandee || objetDemande) {
    history.replaceState(history.state, '', window.location.pathname);
    if (villageDemande && villageDemande !== window.COMMUNE_SLUG) entrerDansVillage(villageDemande);
    if (cachetteDemandee) setTimeout(() => traiterCachetteDemandee(cachetteDemandee), 300);
    else if (objetDemande) setTimeout(() => traiterObjetDemande(objetDemande), 300);
  }
  celebrerRecompensesConnexion();
})();

// Récompenses débloquées lors de la connexion (badges de série de connexion, montée de niveau
// via l'XP quotidien) : stockées par connexion.html dans sessionStorage, célébrées ici une fois
// l'app chargée. Petit délai pour laisser l'accueil s'afficher avant l'animation.
function celebrerRecompensesConnexion() {
  const brut = sessionStorage.getItem('agora_recompenses_connexion');
  if (!brut) return;
  sessionStorage.removeItem('agora_recompenses_connexion');
  let recompenses;
  try { recompenses = JSON.parse(brut); } catch { return; }
  setTimeout(() => {
    if (recompenses.streak_du_jour) celebrerStreakConnexion(recompenses.streak_actuel);
    if (recompenses.monte_de_niveau) celebrerMonteeNiveau(recompenses.niveau);
    (recompenses.nouveaux_badges || []).forEach((cle) => mettreEnFileBadge(cle));
    if (recompenses.celebration_parrainage) celebrerParrainage(recompenses.celebration_parrainage);
  }, 700);
}
