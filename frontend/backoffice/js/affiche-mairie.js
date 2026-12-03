// frontend/backoffice/js/affiche-mairie.js — rend l'affiche recto-verso personnalisée d'une commune
// (affiche-mairie.html). Données : GET /api/backoffice/plaquette (nom, logo, couleur, code INSEE,
// offre fondatrice). Toute valeur venant de la base est échappée avant d'entrer dans le HTML.
const INSTAGRAM_PLATEFORME = 'https://www.instagram.com/plateforme.agora/';
// Glyphe Instagram (appareil photo blanc sur le dégradé de la marque), dessiné en SVG en ligne.
const logoInstagram = `<svg class="logo-instagram" viewBox="0 0 48 48" aria-label="Instagram" role="img">
  <defs><radialGradient id="degrade-instagram" cx="30%" cy="107%" r="150%">
    <stop offset="0" stop-color="#fdf497"/><stop offset=".05" stop-color="#fdf497"/><stop offset=".45" stop-color="#fd5949"/>
    <stop offset=".6" stop-color="#d6249f"/><stop offset=".9" stop-color="#285AEB"/></radialGradient></defs>
  <rect width="48" height="48" rx="12" fill="url(#degrade-instagram)"/>
  <rect x="10" y="10" width="28" height="28" rx="8" fill="none" stroke="#fff" stroke-width="3.2"/>
  <circle cx="24" cy="24" r="6.6" fill="none" stroke="#fff" stroke-width="3.2"/>
  <circle cx="32.6" cy="15.4" r="2" fill="#fff"/>
</svg>`;

(async function () {
  const params = new URLSearchParams(location.search);
  const zone = document.getElementById('affiche');
  const chargement = document.getElementById('chargement');
  const etat = document.getElementById('etat');
  const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  let d;
  try {
    const cle = params.get('prospect') ? 'prospect' : 'commune';
    d = await boFetch('/plaquette?' + cle + '=' + encodeURIComponent(params.get(cle) || ''));
  } catch (e) {
    chargement.textContent = 'Impossible de préparer l’affiche : ' + (e.message || 'erreur inconnue');
    return;
  }

  const c = d.commune;
  const f = d.fondatrice;
  const nomBrut = c.nom || 'votre commune';
  const nom = echapper(nomBrut);
  const couleur = /^#[0-9a-f]{6}$/i.test(c.couleur_theme || '') ? c.couleur_theme : '#2d6a4f';
  document.documentElement.style.setProperty('--c', couleur);
  const initiale = echapper(nomBrut.charAt(0).toUpperCase());
  const logo = /^https:\/\//.test(c.logo_url || '') ? echapper(c.logo_url) : null;

  // Blason à l'initiale de la commune quand elle n'a pas (encore) envoyé de logo.
  const blason = (fond) => `<svg viewBox="0 0 100 104" aria-hidden="true"><path d="M50 3 L93 17 V50 C93 77 74 92 50 101 C26 92 7 77 7 50 V17 Z" fill="${fond}"/><text x="50" y="66" text-anchor="middle" font-family="Fraunces, Georgia, serif" font-weight="800" font-size="50" fill="${couleur}">${initiale}</text></svg>`;
  const ecusson = logo ? `<img src="${logo}" alt="">` : blason('#fff');
  const iconeAppli = (classe = '') => logo
    ? `<span class="icone-appli logo ${classe}"><img src="${logo}" alt=""></span>`
    : `<span class="icone-appli ${classe}">${blason('#fff')}</span>`;
  const entete = `<div class="entete-commune"><span class="ecusson">${ecusson}</span><b>${nom}</b></div>`;
  const ecran = (cap, avecEntete) => `<div class="tel"><div class="vue"><img src="/img/modules/${cap}.webp?v=20261203-1" alt="">${avecEntete ? entete : ''}</div></div>`;
  const puce = (ic, t) => `<span class="puce"><i>${ic}</i>${t}</span>`;
  const contacts = '<div class="contacts"><span>📞 06 48 06 10 97</span><span>✉️ contact@plateforme-agora.fr</span><span>🌐 plateforme-agora.fr</span></div>';
  const marquePA = '<span class="marque"><img src="/icons/agora-icone-1024-fond-transparent.png" alt="">Plateforme-Agora</span>';

  // QR code : accueil du site à son nom, formulaire de demande prérempli (accueil.html, ?c=).
  const cibleQr = c.code_insee ? `https://plateforme-agora.fr/?c=${encodeURIComponent(c.code_insee)}` : 'https://plateforme-agora.fr/#demande';

  const places = Number(f.places_restantes) || 0;
  // Coupon fondatrice (2026-12-03, demandé par Léandre) : DANS la carte « Version complète », car l'offre
  // ne concerne pas la version gratuite. Une idée par ligne ; le mode de paiement est dans la mention du bas.
  const coupon = f.proposee ? `
    <div class="coupon">
      <div class="remise">−35 %<small>À VIE</small></div>
      <div class="detail"><em>🏅 Offre de lancement</em><b>Devenez commune fondatrice</b><span>${f.convention_en_cours ? 'Votre convention est en préparation' : `Plus que ${places} place${places > 1 ? 's' : ''} sur ${f.places_total} · jusqu'au 31 mars 2027`}</span></div>
    </div>` : '';
  // Offres en deux colonnes (2026-12-03) : gratuit = informer, version complète = faire vivre le village
  // (positionnement de l'offre), au lieu de 14 pastilles à lire une à une.
  const ligne = (ic, t) => `<li><i>${ic}</i><span>${t}</span></li>`;
  // Les deux offres + l'option patrimoine : communes à l'affiche mairie et à l'affiche à partager.
  const blocOffres = (couponHtml) => `
      <div class="offres">
        <div class="offre offre--gratuit">
          <div class="offre__tete"><b>Gratuit</b><span>sans limite de temps</span></div>
          <div class="offre__but">Informer</div>
          <div class="offre__plus">L'essentiel, pour toujours :</div>
          <ul>${ligne('📰', 'Actualités et agenda')}${ligne('🚨', 'Alertes et signalements')}${ligne('🗑️', 'Déchets, météo et vigilances')}${ligne('🗺️', 'Balades du patrimoine et énigmes')}${ligne('🏅', 'Badges et niveaux')}</ul>
          <div class="offre__pied">✓ Sans engagement · en ligne sous 48 h</div>
        </div>
        <div class="offre offre--complete">
          <div class="offre__tete"><b>Version complète</b></div>
          <div class="offre__but">Faire vivre le village</div>
          <div class="offre__plus">Tout le gratuit, plus :</div>
          <ul>${ligne('💬', 'Mur des voisins et coups de main')}${ligne('📊', 'Sondages et conseil municipal')}${ligne('🏪', 'Associations et commerces')}${ligne('🕯️', 'Mémoire du village')}${ligne('🎨', 'Votre logo et vos couleurs')}</ul>
          ${couponHtml}
        </div>
      </div>
      <p class="option-patrimoine"><b>En option</b> · Nous créons avec vous la balade du patrimoine de votre commune : un parcours sourcé (église, lavoir, moulin…) à jouer en famille et avec les écoles.</p>
`;

  const recto = `
  <section class="affiche">
    <div class="haut">
      <div class="marque"><img src="/icons/agora-icone-1024-fond-transparent.png" alt="">Plateforme-Agora</div>
      <div class="badge">Conçue par un élu de la Somme</div>
      <h1>La place du village, <em>dans chaque poche.</em></h1>
      <p class="accroche"><b>${nom} a déjà son espace.</b> Activez-le : la mairie informe, les habitants participent, les associations font vivre le village. Simple à piloter, sans compétence technique.</p>
      <div class="telephones">${ecran('agenda', false)}${ecran('actualites', true)}${ecran('alertes', false)}</div>
      <div class="vague"></div>
    </div>
    <div class="corps">
      ${blocOffres(coupon)}
    </div>
    <div class="pied">
      <div class="qr" data-qr></div>
      <div class="appel">
        <h2>L'espace de ${nom}, en ligne <em>sous 48 heures.</em></h2>
        <p>Scannez le QR code pour demander son activation. Nous vous rappelons pour le préparer avec vous, puis vous le pilotez seul.</p>
        ${contacts}
      </div>
      <div class="mention">Léandre Sallé, entrepreneur individuel · élu à Eaucourt-sur-Somme · données hébergées dans l'UE · paiement via Chorus Pro · écrans de démo</div>
    </div>
  </section>`;

  const appli = (ic, n, fond) => `<div class="ap"><i style="--f:${fond}">${ic}</i>${n}</div>`;
  const iconeAccueil = logo ? `<i class="logo"><img src="${logo}" alt=""></i>` : `<i>${blason('#fff')}</i>`;
  const grille = [
    appli('⛅', 'Météo', 'linear-gradient(#4aa3f0,#2f6fd6)'),
    '<div class="ap"><i class="cal" style="--f:#fff"><em>lun.</em><strong>14</strong></i>Calendrier</div>',
    appli('🌸', 'Photos', '#fff'), appli('📷', 'Caméra', 'linear-gradient(#d1d3d8,#9fa3ab)'),
    appli('⏰', 'Horloge', '#1c1c1e'), appli('🗺️', 'Plans', 'linear-gradient(#eaf4dc,#cfe5b4)'),
    `<div class="ap commune">${iconeAccueil}<span>${nom}</span></div>`,
    appli('📝', 'Notes', 'linear-gradient(#fff6c7,#ffd84d)'),
    appli('🎵', 'Musique', 'linear-gradient(#ff5a76,#e5263f)'), appli('⚙️', 'Réglages', 'linear-gradient(#b8bcc4,#7d828c)'),
    appli('❤️', 'Santé', '#fff'), appli('🛒', 'Courses', 'linear-gradient(#5fd57e,#28a745)'),
  ].join('');
  const dock = [['📞', 'linear-gradient(#5fd57e,#28a745)'], ['💬', 'linear-gradient(#5fd57e,#28a745)'], ['🧭', 'linear-gradient(#4aa3f0,#1e6fe0)'], ['✉️', 'linear-gradient(#4aa3f0,#1e6fe0)']]
    .map(([e, fd]) => `<i style="--f:${fd}">${e}</i>`).join('');
  // Titre du verso : plus petit pour un nom de commune long.
  const tailleTitre = nomBrut.length > 26 ? '9.5mm' : nomBrut.length > 16 ? '11.5mm' : '13.5mm';

  const verso = `
  <section class="affiche verso" style="--taille-titre:${tailleTitre}">
    <div class="surtitre">À votre image</div>
    <h1>L'application de <em>${nom}</em></h1>
    <p class="chapeau">Vos habitants installent l'application de leur commune, pas une application de plus.</p>
    <div class="scene">
      <div class="appli"><div class="vue"><img src="/img/modules/dechets.webp?v=20261203-1" alt="">${entete}</div></div>
      <div class="bulle">Votre logo, sur le téléphone de chaque habitant ↓</div>
      <div class="accueil-tel"><div class="ecran">
        <span class="ilot"></span>
        <div class="etat"><span>9:41</span><span>▮▮▮</span></div>
        <div class="heure"><b>9:41</b><small>Bienvenue au village</small></div>
        <div class="grille-ap">${grille}</div>
        <div class="dock">${dock}</div>
      </div></div>
    </div>
    <div class="vedette">${iconeAppli()}<div><b>Votre logo devient l'icône de l'application</b><small>Sur le téléphone de chaque habitant, à la place de celle de Plateforme-Agora.</small></div></div>
    <div class="puces">${puce('🏷️', 'Votre nom')}${puce('🛡️', 'Votre logo ou blason')}${puce('🎨', 'Vos couleurs')}</div>
    <p class="note">Logo, couleurs et icône : avec la version complète. Votre nom figure dans toutes les versions, même gratuite.</p>
    <div class="bas-verso">
      <div class="bloc-marque-verso">${marquePA}${contacts}</div>
      <div class="instagram-verso"><div class="qr-instagram" data-qr-instagram></div>${logoInstagram}<p><b>Suivez-nous sur Instagram</b>@plateforme.agora</p></div>
    </div>
  </section>`;

  // — Modèle « à partager » (?modele=partage, 2026-12-03, demandé par Léandre) : une commune qui utilise
  // l'appli la fait connaître à ses voisines et à son réseau d'élus. Même base que l'affiche mairie, message
  // retourné (« Et la vôtre ? »). Aucune citation inventée : seulement des faits. Offre fondatrice avec les
  // places restantes RÉELLES, sans prix (il dépend de la commune du lecteur). QR code vers /rejoindre : chacun
  // choisit SA commune (toutes ont déjà leur espace depuis le 2026-11-06) et s'inscrit. Une seule page.
  const partage = params.get('modele') === 'partage';
  const de = /^[aeiouyhàâäéèêëîïôöûùü]/i.test(nomBrut) ? 'd’' : 'de ';
  const offreOuverte = new Date().toISOString().slice(0, 10) <= (f.fin || '2027-03-31');
  const couponPartage = offreOuverte && places > 0 ? `
    <div class="coupon">
      <div class="remise">−35 %<small>À VIE</small></div>
      <div class="detail"><em>🏅 Offre de lancement</em><b>Devenez commune fondatrice</b><span>${places === 1 ? 'Dernière place' : `Plus que ${places} places sur ${f.places_total}`} · jusqu'au 31 mars 2027</span></div>
    </div>` : '';
  const rectoPartage = `
  <section class="affiche affiche--partage">
    <div class="haut">
      <div class="marque"><img src="/icons/agora-icone-1024-fond-transparent.png" alt="">Plateforme-Agora</div>
      <div class="badge">Partagé par la commune ${de}${nom}</div>
      <h1>Notre commune a son application.<br><em>Et la vôtre&nbsp;?</em></h1>
      <p class="accroche"><b>${nom} utilise Plateforme-Agora</b> : la mairie informe, les habitants s’entraident, les associations font vivre le village, dans une application à ses couleurs. <b>Votre commune a déjà son espace :</b> il ne reste qu’à l’activer.</p>
      <div class="telephones">${ecran('agenda', false)}${ecran('actualites', true)}${ecran('alertes', false)}</div>
      <div class="vague"></div>
    </div>
    <div class="corps">
      ${blocOffres(couponPartage)}
    </div>
    <div class="pied">
      <div class="qr" data-qr></div>
      <div class="appel">
        <h2>Trouvez votre commune, <em>inscrivez-vous.</em></h2>
        <p>Scannez le QR code : choisissez votre commune et créez votre compte, gratuitement. Vous êtes élu(e) ? Nous vous rappelons pour activer l’espace officiel de votre commune.</p>
        ${contacts}
      </div>
      <div class="mention">Léandre Sallé, entrepreneur individuel · élu à Eaucourt-sur-Somme · données hébergées dans l'UE · paiement via Chorus Pro · écrans de démo</div>
    </div>
  </section>`;
  // QR code de l'affiche à partager : choix de la commune puis inscription (rejoindre.html), demandé le 2026-12-03.
  const cibleQrAffiche = partage ? 'https://plateforme-agora.fr/rejoindre' : cibleQr;

  zone.innerHTML = partage ? rectoPartage : recto + verso;
  chargement.remove();
  document.title = partage ? `Affiche à partager — ${nomBrut}` : `Affiche — ${nomBrut}`;
  etat.textContent = `${partage ? 'Affiche à partager' : 'Affiche'} de ${nomBrut} · ${logo ? 'logo de la commune' : 'blason à l’initiale (aucun logo envoyé)'} · QR code → ${cibleQrAffiche.replace('https://', '')}`;

  if (typeof qrcode === 'function') {
    const qr = qrcode(0, 'M');
    qr.addData(cibleQrAffiche);
    qr.make();
    document.querySelectorAll('[data-qr]').forEach((el) => { el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); });
    // Verso : compte Instagram de Plateforme-Agora (demandé par Léandre le 2026-12-01).
    const qrInsta = qrcode(0, 'M');
    qrInsta.addData(INSTAGRAM_PLATEFORME);
    qrInsta.make();
    document.querySelectorAll('[data-qr-instagram]').forEach((el) => { el.innerHTML = qrInsta.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); });
  }
})();
