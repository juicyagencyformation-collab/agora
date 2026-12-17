// outils/verifier-accessibilite/verifier.cjs — filet d'accessibilité (RGAA, lot 5, 2026-12-16).
//
// Passe axe-core (WCAG 2.0 → 2.2, niveaux A et AA) dans Chrome sans fenêtre, avec les fichiers
// LOCAUX de frontend/ (jamais ceux en ligne), sur téléphone (390 px) ET ordinateur (1366 px) :
//   - les 13 pages publiques du site (accueil, rejoindre, jouer, connexion, guide…) ;
//   - l'app des habitants sur la démo Bonvivre (habitants FICTIFS, acces_libre) : chaque onglet,
//     puis chaque fenêtre de création, en vue habitant puis en vue mairie (rôle « maire » simulé
//     DANS LE NAVIGATEUR seulement : le serveur, lui, voit toujours le visiteur de la démo).
// L'API n'est appelée qu'en lecture : toute écriture est bloquée, sauf l'ouverture de la session
// visiteur de la démo (/auth/entrer-demo, /auth/refresh). Aucune donnée d'habitant réel, aucun
// identifiant. Le service worker de production n'est jamais installé (contexte neuf par vue,
// service worker contourné) : sans ça, la démo l'installait et servait les pages EN LIGNE au lieu
// des fichiers locaux (piège vécu au lot 4, voir docs/journal-correctifs.md).
//
// Usage (une fois : npm install dans ce dossier) :
//   cd outils/verifier-accessibilite && npm install && node verifier.cjs
//   node verifier.cjs --seulement=public           (ou =appli) : une seule partie
//   node verifier.cjs --ecran=mobile               (ou =ordinateur) : une seule largeur
//   node verifier.cjs --filtre=agenda              ne garde que les vues dont le nom contient ce texte
//   node verifier.cjs --rapport=rapport.json       enregistre le détail complet (sélecteurs, messages)
//   node verifier.cjs --parallele=2                nombre de vues ouvertes en même temps (4 par défaut)
//   CHROME="chemin/vers/chrome" node verifier.cjs  si Chrome n'est pas au chemin Windows habituel
//   A11Y_RACINE="autre/frontend" node verifier.cjs vérifie une autre copie de frontend/
// Code de sortie 1 s'il reste au moins une erreur absente de exceptions.json : à lancer avant tout
// commit qui touche frontend/ (règle de CLAUDE.md). Une exception = un faux positif ou un défaut
// assumé, TOUJOURS avec sa raison ; une exception qui ne sert plus est signalée pour être retirée.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const path = require('path');

const RACINE = path.resolve(process.env.A11Y_RACINE || path.join(__dirname, '../../frontend'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const option = (nom) => (process.argv.find((a) => a.startsWith(`--${nom}=`)) || '').split('=').slice(1).join('=') || null;
const SEULEMENT = option('seulement');
const ECRAN = option('ecran');
const FILTRE = option('filtre');
const RAPPORT = option('rapport');
const PARALLELE = Math.max(1, Number(option('parallele')) || 4);

const SITE = 'https://plateforme-agora.fr';
const DEMO = 'bonvivre';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const AXE_FR = fs.readFileSync(require.resolve('axe-core/locales/fr.json'), 'utf8');
const EXCEPTIONS = JSON.parse(fs.readFileSync(path.join(__dirname, 'exceptions.json'), 'utf8'));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.pdf': 'application/pdf',
};
const ECRANS = {
  mobile: { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  ordinateur: { width: 1366, height: 900, deviceScaleFactor: 1 },
};
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

// [nom, chemin servi, fichier de frontend/]
const PAGES_PUBLIQUES = [
  ['accueil', '/', 'accueil.html'], ['rejoindre', '/rejoindre', 'rejoindre.html'], ['jouer', `/${DEMO}/jouer`, 'jouer.html'],
  ['connexion', `/${DEMO}/connexion`, 'connexion.html'], ['reinitialiser', '/reinitialiser', 'reinitialiser.html'],
  ['mentions-legales', '/mentions-legales', 'mentions-legales.html'], ['confidentialite', '/confidentialite', 'confidentialite.html'],
  ['conditions-utilisation', '/conditions-utilisation', 'conditions-utilisation.html'], ['accessibilite', '/accessibilite', 'accessibilite.html'],
  ['charte-publication', '/charte-publication', 'charte-publication.html'], ['decouverte', '/decouverte', 'decouverte.html'],
  ['fiche-registre', '/fiche-registre', 'fiche-registre.html'], ['guide-communes', '/guide-communes', 'guide-communes.html'],
  // Formulaire de la secrétaire (lien de la convention) : sans jeton, aucune donnée ; formulaire affiché ci-dessous.
  ['convention', '/convention.html', 'convention.html'],
];

// Fenêtres ouvertes sans argument. Celles que le rôle n'a pas le droit d'ouvrir (ou qui
// n'ouvrent rien dans la démo) sont simplement notées « non ouvertes », sans erreur.
const FENETRES = [
  'ouvrirModaleCreationArticle', 'ouvrirModaleCreationAlerte', 'ouvrirModaleCreationAgenda', 'ouvrirModaleCreationSondage',
  'ouvrirModaleCreationMur', 'ouvrirModaleCreationCoupDeMain', 'ouvrirModaleDemandeAideRapide',
  'ouvrirModaleCreationBulletin', 'ouvrirModaleCreationChasse', 'ouvrirModaleCreationEnigme', 'ouvrirModaleCreationPhotoJour',
  'ouvrirModaleCreationPv', 'ouvrirModaleCreationRubrique', 'ouvrirModaleMembreConseil', 'ouvrirModaleAnnuaire',
  'ouvrirModaleSouvenir', 'ouvrirCreationGeocachette', 'ouvrirCreationObjetGeo', 'ouvrirRechercheVillage',
  'ouvrirCommentGagnerPoints', 'ouvrirCharte', 'ouvrirHistoriqueModeration', 'afficherGateCguSousTraitance',
];

// Fenêtres qui attendent des données : ouvertes avec un jeu FICTIF (rien n'est lu ni écrit côté serveur
// pour les construire). [fonction, appel évalué dans la page, attente en ms avant contrôle] : 5,5 s pour
// les célébrations, dont les animations durent au plus 5 s (RGAA 13.8, lot 3).
const BADGE_FICTIF = "{ nom: 'Explorateur du lavoir', type: 'parcours', metal: 'or', village_nom: 'Bonvivre', parcours_titre: 'Le tour du lavoir', phrase: 'Vous avez tout vu du lavoir.' }";
const FENETRES_DONNEES = [
  ['ouvrirDecouvrir', "ouvrirDecouvrir({ wikipedia: { intro: 'Village de la vallée.', histoire: '§Moyen Âge\\nUn moulin est cité en 1150.', url: 'https://fr.wikipedia.org/wiki/Village' }, monuments: [{ titre: 'Église Saint-Martin', siecle: 'XIIe siècle', protection: 'inscrit', lat: 50.05, lng: 1.9 }] }, 'Bonvivre')", 800],
  ['ouvrirQuiz', "ouvrirQuiz({ questions: [{ q: 'En quelle année le moulin est-il cité ?', choix: ['1150', '1450', '1750'] }], partie: { reponses: [] } }, () => {})", 800],
  ['ouvrirModaleProposition', "ouvrirModaleProposition({ titre: 'Bulletin de décembre', contenu_html: '<p>Texte du brouillon.</p>' })", 800],
  ['ouvrirDemandeFormule', "ouvrirDemandeFormule({ formule: 'gratuite', sur_devis: false, prix_annuels: { autonomie: 250, accompagne: 450 }, offres: { autonomie: { label: 'Autonomie', titre: 'La mairie publie seule' }, accompagne: { label: 'Accompagné', titre: 'Avec un accompagnement' } }, fondatrice: { proposee: true, places_restantes: 7, places_total: 10, fin: '2027-03-31', prix_annuels: { autonomie: 162.5, accompagne: 292.5 } }, telephone_mairie: '' })", 800],
  ['celebrerMonteeNiveau', 'celebrerMonteeNiveau(4)', 5500],
  ['celebrerParrainage', 'celebrerParrainage({ nouveaux: 1, total: 2, xp: 40, paliers: [] })', 5500],
  ['mettreEnFileBadge', 'mettreEnFileBadge(Object.keys(LABELS_BADGES)[0])', 5500],
  ['celebrerBadgesParcours', `celebrerBadgesParcours([${BADGE_FICTIF}], { test: true, immediat: true })`, 5500],
  ['ouvrirDiplomeParcours', `ouvrirDiplomeParcours(${BADGE_FICTIF}, 'Camille')`, 800],
];

// Onglets que la démo laisse vides : remplis avec des données FICTIVES avant contrôle (rendu par les
// fonctions de l'app elles-mêmes), sinon leurs cartes ne seraient jamais vues. Légendes longues exprès.
const DONNEES_ONGLETS = {
  'photo-du-jour': `(() => {
    const g = document.getElementById('grille-photos-jour');
    if (!g || g.querySelector('.carte-photo-jour')) return;
    g.innerHTML = '';
    const base = { url: '/icons/icon-192.png', est_moi: false, auteur_prenom: 'Camille', auteur_nom: 'D.', total_likes: 3, deja_like: false,
      deja_valide: true, total_validations: 3, seuil_validations: 3, libre_de_droit: true, deja_signale: false };
    [['Beau lever de soleil du mardi 15 décembre sur la route du marais', '🥇'], ['Le lavoir', '🥈'], [null, null], ['Fête du village', null]]
      .forEach(([legende, medaille], i) => g.appendChild(renderPhotoDuJour({ ...base, id: 'fictive-' + i, legende, est_moi: i === 2 }, medaille)));
  })()`,
  // Une annonce par catégorie (chaque couleur de badge est contrôlée), avec et sans photo, une pourvue.
  'coups-de-main': `(() => {
    const l = document.getElementById('liste-annonces');
    if (!l || l.querySelector('.carte-article-compacte')) return;
    l.innerHTML = '';
    const dans = (j) => new Date(Date.now() + j * 86400000).toISOString();
    Object.keys(LABELS_CATEGORIE).forEach((categorie, i) => l.appendChild(renderAnnonce({
      id: 'fictive-' + i, type: i % 2 ? 'demande' : 'offre', categorie, titre: 'Prête une tondeuse pour le week-end du marais', description: 'Texte.',
      auteur_prenom: 'Camille', auteur_nom: 'D.', user_id: 'autre', expires_at: dans(i + 1), pourvu: i === 7, messages_non_lus: i === 1 ? 2 : 0,
      photo_url: i % 3 === 0 ? '/icons/icon-192.png' : null, photo_texte_alternatif: i === 0 ? 'Une tondeuse rouge' : null,
      reactions: i === 2 ? [{ emoji: '👍', total: 2, moi: false }] : [],
    })));
  })()`,
};

// ── Réseau : fichiers locaux, API en lecture seule, rien d'autre ─────────────────────────────
async function preparer(page, cheminPage, fichierPage) {
  await page.setBypassServiceWorker(true);
  await page.setCacheEnabled(false);
  await page.setRequestInterception(true);
  page.on('dialog', (d) => d.accept().catch(() => {}));
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.protocol === 'data:' || u.protocol === 'blob:') return req.continue();
    // Polices (rendu fidèle, donc contrastes justes), photos de la démo et météo publique (pastille
    // de l'accueil) : lecture seule.
    if (/^fonts\.(googleapis|gstatic)\.com$|^cdn\.plateforme-agora\.fr$|^api\.open-meteo\.com$/.test(u.hostname)) return req.continue();
    if (u.hostname !== 'plateforme-agora.fr') return req.abort();
    if (u.pathname.startsWith('/api/')) {
      if (req.method() === 'GET' || /\/auth\/(entrer-demo|refresh)$/.test(u.pathname)) return req.continue();
      return req.abort();
    }
    if (/(^|\/)sw\.js$/.test(u.pathname)) return req.respond({ status: 404, body: '' });
    let local = null;
    if (u.pathname === cheminPage || u.pathname === cheminPage + '/') local = fichierPage;
    else if (/\.\w+$/.test(u.pathname)) local = u.pathname.replace(new RegExp(`^/${DEMO}/`), '/').slice(1);
    const fichier = local && path.join(RACINE, local);
    if (fichier && fichier.startsWith(RACINE) && fs.existsSync(fichier)) {
      return req.respond({ status: 200, contentType: TYPES[path.extname(local)] || 'application/octet-stream', body: fs.readFileSync(fichier) });
    }
    // Page HTML introuvable en local (une autre adresse de la démo, un manifest…) : jamais la version en ligne.
    return req.respond({ status: 404, contentType: 'text/plain', body: '' });
  });
}

// Lance axe sur `contexte` (sélecteur ou document) et renvoie les violations, messages en français.
async function auditer(page, contexte) {
  const pret = await page.evaluate(() => typeof window.axe !== 'undefined');
  if (!pret) await page.evaluate(`${AXE};axe.configure({ locale: ${AXE_FR} });`);
  const violations = await page.evaluate(async (contexte, tags) => {
    const r = await axe.run(contexte ? document.querySelector(contexte) : document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
    return r.violations.map((v) => ({
      regle: v.id, impact: v.impact, aide: v.help, lien: v.helpUrl,
      elements: v.nodes.map((n) => ({ cible: n.target.join(' '), html: n.html.slice(0, 160), resume: (n.failureSummary || '').split('\n').slice(1).join(' ').trim() })),
    }));
  }, contexte, TAGS);
  const debordements = await debordementHorizontal(page, contexte);
  if (debordements.length) {
    violations.push({ regle: 'debordement-horizontal', impact: 'serious', lien: 'https://accessibilite.numerique.gouv.fr/methode/criteres-et-tests/#10.11',
      aide: 'Le contenu ne doit pas sortir de l’écran (RGAA 10.11, WCAG 1.4.10)', elements: debordements });
  }
  return violations;
}

// Débordement horizontal (non vu par axe) : un élément à moitié hors de l'écran, sans être dans une zone
// qui défile exprès (carrousel en overflow-x auto/scroll) ni rogné par un petit cadre (photo recadrée).
// Un cadre pleine largeur en overflow hidden (body, page) ne compte PAS comme voulu : il ne fait que
// cacher le défaut (cas vécu : la grille de la Photo du jour coupée à droite, 2026-12-16).
async function debordementHorizontal(page, contexte) {
  return page.evaluate((contexte) => {
    const racine = contexte ? document.querySelector(contexte) : document.body;
    if (!racine) return [];
    const vw = document.documentElement.clientWidth;
    const voulu = (el) => {
      for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const ox = getComputedStyle(a).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
        if ((ox === 'hidden' || ox === 'clip') && a.getBoundingClientRect().width < vw * 0.95) return true;
      }
      return false;
    };
    const nommer = (el) => el.id ? `#${el.id}` : el.tagName.toLowerCase() + [...el.classList].slice(0, 2).map((c) => '.' + c).join('');
    const fautifs = [];
    for (const el of racine.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      const aCheval = (r.left < vw - 1 && r.right > vw + 1) || (r.left < -1 && r.right > 1);
      if (!aCheval) continue;
      // Seul le CONTENU compte (texte, commande, champ, image décrite) : un décor sans texte (rayons,
      // confettis d'une célébration) qui sort de l'écran ne gêne personne.
      const contenu = el.matches('a[href], button, input, select, textarea, img[alt]:not([alt=""]), [role="img"][aria-label]') || !!el.innerText?.trim();
      if (!contenu) continue;
      const st = getComputedStyle(el);
      if (st.position === 'fixed' || st.visibility === 'hidden' || voulu(el)) continue;
      if (fautifs.some((f) => f.el.contains(el))) continue;
      fautifs.push({ el, depasse: Math.round(Math.max(r.right - vw, -r.left)) });
    }
    return fautifs.slice(0, 8).map(({ el, depasse }) => ({ cible: nommer(el), html: el.outerHTML.slice(0, 160), resume: `dépasse de ${depasse} px sur un écran de ${vw} px` }));
  }, contexte);
}

// ── Pages publiques ───────────────────────────────────────────────────────────────────────────
async function vuePublique(navigateur, [nom, chemin, fichier], ecran) {
  const contexte = await navigateur.createBrowserContext();
  try {
    const page = await contexte.newPage();
    await page.setViewport(ECRANS[ecran]);
    await preparer(page, chemin, fichier);
    await page.goto(SITE + chemin, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {});
    await attendre(1500);
    const resultats = [];
    // Accueil : chaque thème des modules (contenu remplacé au clic).
    const themes = await page.evaluate(() => document.querySelectorAll('.themes-modules button').length);
    for (let i = 0; i < themes; i++) {
      await page.evaluate((i) => document.querySelectorAll('.themes-modules button')[i].click(), i);
      await attendre(400);
      resultats.push({ vue: `public:${nom}:theme-${i + 1}`, violations: await auditer(page, '#modules') });
    }
    // Étapes cachées au chargement (rejoindre, jouer) : affichées pour être contrôlées aussi.
    if (['rejoindre', 'jouer', 'convention'].includes(nom)) await page.evaluate(() => document.querySelectorAll('main [hidden]').forEach((e) => e.removeAttribute('hidden')));
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
    resultats.push({ vue: `public:${nom}`, violations: await auditer(page, null) });
    return resultats;
  } finally { await contexte.close(); }
}

// ── App des habitants (démo Bonvivre) ────────────────────────────────────────────────────────
async function vueAppli(navigateur, role, ecran) {
  const contexte = await navigateur.createBrowserContext();
  const resultats = [];
  try {
    const page = await contexte.newPage();
    await page.setViewport(ECRANS[ecran]);
    await preparer(page, `/${DEMO}/`, 'index.html');
    // Vue mairie : seul le rôle lu par le front change (réponse de /auth/me retouchée dans la page).
    if (role !== 'citoyen') {
      await page.evaluateOnNewDocument((role) => {
        const origine = window.fetch;
        window.fetch = async (...args) => {
          const reponse = await origine(...args);
          const url = String(args[0] && args[0].url ? args[0].url : args[0]);
          if (!/\/auth\/me(\?|$)/.test(url) || !reponse.ok) return reponse;
          const donnees = await reponse.clone().json();
          donnees.role = role;
          return new Response(JSON.stringify(donnees), { status: reponse.status, headers: reponse.headers });
        };
      }, role);
    }
    await page.goto(`${SITE}/${DEMO}/`, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {});
    await attendre(4000);
    const roleLu = await page.evaluate(() => window.ROLE || null);
    if (roleLu !== role) throw new Error(`session de démo non ouverte (rôle lu : ${roleLu}, attendu : ${role})`);

    const onglets = await page.evaluate(() => [...new Set([...document.querySelectorAll('.sidebar-nav button[data-onglet]')]
      .filter((b) => !b.hidden && b.style.display !== 'none' && document.getElementById(`onglet-${b.dataset.onglet}`))
      .map((b) => b.dataset.onglet))]);
    for (const [i, cle] of onglets.entries()) {
      await page.evaluate((cle) => activerOnglet(cle), cle);
      await page.waitForNetworkIdle({ idleTime: 500, timeout: 8000 }).catch(() => {});
      await attendre(600);
      if (DONNEES_ONGLETS[cle]) { await page.evaluate(DONNEES_ONGLETS[cle]); await attendre(300); }
      await page.evaluate((cle) => document.querySelectorAll(`#onglet-${cle} details`).forEach((d) => { d.open = true; }), cle);
      // Le premier onglet est contrôlé avec toute la page (en-tête, navigation) ; les suivants, seuls.
      resultats.push({ vue: `appli:${role}:onglet:${cle}`, violations: await auditer(page, i === 0 ? null : `#onglet-${cle}`) });
    }

    await page.evaluate(() => activerOnglet('accueil'));
    for (const [fonction, appel, delai] of [...FENETRES.map((f) => [f, `${f}()`, 500]), ...FENETRES_DONNEES]) {
      const ouverte = await page.evaluate(async (fonction, appel) => {
        if (typeof window[fonction] !== 'function') return false;
        try { await Promise.race([Promise.resolve((0, eval)(appel)), new Promise((r) => setTimeout(r, 3000))]); } catch { /* refusée pour ce rôle */ }
        return true;
      }, fonction, appel);
      if (!ouverte) { resultats.push({ vue: `appli:${role}:fenetre:${fonction}`, absente: true, violations: [] }); continue; }
      await page.waitForNetworkIdle({ idleTime: 400, timeout: 6000 }).catch(() => {});
      await attendre(delai);
      const dialogue = await page.evaluate(() => {
        const d = dialogueAuPremierPlan();
        if (!d) return null;
        d.setAttribute('data-a11y-controle', '');
        d.querySelectorAll('details').forEach((x) => { x.open = true; });
        return true;
      });
      if (!dialogue) { resultats.push({ vue: `appli:${role}:fenetre:${fonction}`, nonOuverte: true, violations: [] }); continue; }
      resultats.push({ vue: `appli:${role}:fenetre:${fonction}`, violations: await auditer(page, '[data-a11y-controle]') });
      // Fermeture : Échap (comme un vrai utilisateur), puis ménage si une fenêtre résiste.
      for (let k = 0; k < 3 && await page.evaluate(() => !!dialogueAuPremierPlan()); k++) { await page.keyboard.press('Escape'); await attendre(350); }
      // (Seulement les fenêtres VISIBLES : la feuille « Plus », cachée, est elle aussi aria-modal.)
      await page.evaluate(() => document.querySelectorAll('[aria-modal="true"]').forEach((d) => {
        if (!d.closest('[hidden]') && d.getClientRects().length) (d.closest('.overlay-modale-formulaire') || d).remove();
      }));
      await page.evaluate(() => activerOnglet('accueil'));
    }
    return resultats;
  } finally { await contexte.close(); }
}

// ── Exceptions ────────────────────────────────────────────────────────────────────────────────
const exceptionUtilisee = new Set();
function estException(vue, regle, cible) {
  const i = EXCEPTIONS.findIndex((e) => e.regle === regle && e.cible === cible && (vue === e.vue || vue.startsWith(e.vue + ':')));
  if (i !== -1) exceptionUtilisee.add(i);
  return i !== -1;
}

// ── Lancement ────────────────────────────────────────────────────────────────────────────────
(async () => {
  if (!fs.existsSync(RACINE)) throw new Error(`frontend introuvable : ${RACINE}`);
  const ecrans = ECRAN ? [ECRAN] : Object.keys(ECRANS);
  if (ecrans.some((e) => !ECRANS[e])) throw new Error('--ecran=mobile ou --ecran=ordinateur');
  const taches = [];
  for (const ecran of ecrans) {
    if (SEULEMENT !== 'public') for (const role of ['citoyen', 'maire']) taches.push({ nom: `appli:${role}`, ecran, faire: (n) => vueAppli(n, role, ecran) });
    if (SEULEMENT !== 'appli') for (const p of PAGES_PUBLIQUES) taches.push({ nom: `public:${p[0]}`, ecran, faire: (n) => vuePublique(n, p, ecran) });
  }
  const aFaire = taches.filter((t) => !FILTRE || t.nom.includes(FILTRE) || t.nom.startsWith('appli'));

  // Chrome peut se fermer seul en cours de route (vécu sous Windows) : il est relancé une fois pour
  // toutes les vues en cours (promesse partagée), et chaque vue tombée est refaite une fois.
  const lancer = () => puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--lang=fr-FR'] });
  let navigateur = await lancer();
  let relance = null;
  const navigateurVivant = async () => {
    if (navigateur.connected) return navigateur;
    if (!relance) relance = lancer().then((n) => { navigateur = n; relance = null; return n; });
    return relance;
  };
  const vues = [];
  const pannes = [];
  let suivante = 0;
  const ouvrier = async () => {
    while (suivante < aFaire.length) {
      const t = aFaire[suivante++];
      for (let essai = 1; essai <= 2; essai++) {
        try {
          for (const r of await t.faire(await navigateurVivant())) vues.push({ ...r, ecran: t.ecran });
          process.stdout.write('.');
          break;
        } catch (e) {
          if (essai === 1 && !navigateur.connected) continue;
          pannes.push(`${t.nom} [${t.ecran}] : ${process.env.A11Y_DEBUG ? e.stack : e.message.split('\n')[0]}`);
          process.stdout.write('!');
        }
      }
    }
  };
  const debut = Date.now();
  await Promise.all(Array.from({ length: Math.min(PARALLELE, aFaire.length) }, ouvrier));
  await navigateur.close().catch(() => {}); // Windows : le profil temporaire peut rester verrouillé un instant.
  console.log(` ${Math.round((Date.now() - debut) / 1000)} s\n`);

  // Une même erreur vue sur plusieurs vues/écrans n'est listée qu'une fois, avec où elle apparaît.
  const retenues = vues.filter((v) => !FILTRE || v.vue.includes(FILTRE));
  const erreurs = new Map();
  for (const v of retenues) {
    for (const violation of v.violations) {
      for (const el of violation.elements) {
        if (estException(v.vue, violation.regle, el.cible)) continue;
        const cle = `${v.vue}|${violation.regle}|${el.cible}`;
        if (!erreurs.has(cle)) erreurs.set(cle, { vue: v.vue, regle: violation.regle, impact: violation.impact, aide: violation.aide, lien: violation.lien, ...el, ecrans: [] });
        erreurs.get(cle).ecrans.push(v.ecran);
      }
    }
  }
  const liste = [...erreurs.values()];
  // Affichage regroupé par DÉFAUT (un même style raté sur 15 lignes = une seule entrée) : pour un
  // contraste, le couple de couleurs ; sinon, l'élément sans ses numéros de rang (:nth-child).
  const groupes = new Map();
  for (const e of liste) {
    const couleurs = e.regle === 'color-contrast' && e.resume.match(/de ([\d.]+) \(couleur d.avant plan : (#\w+), couleur d.arrière plan : (#\w+)/);
    const motif = couleurs ? `${couleurs[2]} sur ${couleurs[3]} = ${couleurs[1]}:1` : e.cible.replace(/:nth-child\(\d+\)/g, '');
    const cle = `${e.regle}|${motif}`;
    if (!groupes.has(cle)) groupes.set(cle, { ...e, motif, n: 0, vues: new Set(), ecrans: new Set(), exemples: [] });
    const g = groupes.get(cle);
    g.n += 1; g.vues.add(e.vue); e.ecrans.forEach((x) => g.ecrans.add(x));
    if (g.exemples.length < 2 && !g.exemples.includes(e.cible)) g.exemples.push(e.cible);
  }
  for (const g of groupes.values()) {
    console.log(`✗ ${g.regle} — ${g.aide} (${g.impact}, ${[...g.ecrans].join(' + ')}, ${g.n} élément${g.n > 1 ? 's' : ''})`);
    console.log(`    ${g.motif}`);
    if (!couleursSeules(g)) console.log(`    ${g.resume.slice(0, 220)}`);
    console.log(`    vues : ${[...g.vues].join(', ')}`);
    console.log(`    ex. : ${g.exemples.join('  |  ')}`);
  }
  function couleursSeules(g) { return g.regle === 'color-contrast' && /sur/.test(g.motif); }

  const controlees = new Set(retenues.filter((v) => !v.absente && !v.nonOuverte).map((v) => v.vue));
  const nonOuvertes = [...new Set(retenues.filter((v) => v.nonOuverte).map((v) => v.vue))];
  const inutiles = EXCEPTIONS.filter((e, i) => !exceptionUtilisee.has(i) && [...controlees].some((v) => v === e.vue || v.startsWith(e.vue + ':')));
  console.log(`\n${controlees.size} vues contrôlées (${ecrans.join(' + ')}), ${liste.length} erreur(s) hors exceptions.`);
  if (nonOuvertes.length) console.log(`Fenêtres qui ne s'ouvrent pas sans contexte (non contrôlées) : ${nonOuvertes.map((v) => v.split(':').pop()).filter((x, i, t) => t.indexOf(x) === i).join(', ')}`);
  if (inutiles.length) console.log(`Exceptions qui ne servent plus (à retirer de exceptions.json) :\n${inutiles.map((e) => `  ${e.vue} | ${e.regle} | ${e.cible}`).join('\n')}`);
  if (pannes.length) console.log(`PANNES (vues non contrôlées) :\n${pannes.map((p) => '  ' + p).join('\n')}`);
  if (RAPPORT) fs.writeFileSync(path.resolve(RAPPORT), JSON.stringify({ date: new Date().toISOString(), erreurs: liste, vues: retenues, pannes }, null, 1));
  process.exit(liste.length || pannes.length ? 1 : 0);
})().catch((e) => { console.error('ARRÊT', e); process.exit(2); });
