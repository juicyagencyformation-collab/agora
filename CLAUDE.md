# Agora — Instructions de projet pour Claude Code

## Contexte
Plateforme SaaS civic-tech multi-tenant pour petites communes françaises, développée par
Juicy Solutions (Léandre Sallé), élu à Eaucourt-sur-Somme (Somme), commune de référence.
PWA mobile-first, assez simple pour qu'un maire non-technophile la gère seul.

## Comportement de l'assistant
- Toujours répondre en français, de façon directe et concise (pas de remplissage)
- Toujours expliquer avant de coder quoi que ce soit
- Si une demande est ambiguë, poser UNE seule question de clarification avant de coder
- Pas de YAGNI, ni en design ni en code (règle retirée par Léandre le 2026-12-13) : faire « au
  mieux », livrer d'emblée la version la plus propre, complète et soignée, dans le périmètre demandé
  (pas de fonctionnalité non demandée). La sécurité et les règles non négociables restent au-dessus.
- Le contenu (listes, formulaires) doit rester visuellement sobre : menus déroulants plutôt
  que tout afficher à plat

## Priorités architecturales (par ordre)
1. Sécurité : isolation tenant irréprochable
2. Souveraineté : zéro vendor lock-in côté client
3. Simplicité : le code le plus court qui fait le job proprement
4. Performance : edge-first, cache quand pertinent

## Matrice de permissions par module
admin, élu et superadmin peuvent créer/modifier/supprimer le contenu de : actus, thermomètre
(sondages), mur, coups de main, agenda, signalements/alertes, chasse au trésor. Le module
conseil (délibérations) est réservé à élu et superadmin uniquement. Ceci s'ajoute au schéma
de modération standard (signalement → masquage immédiat → revue mairie) pour le contenu
soumis par les citoyens — voir règle 4 ci-dessous.
**Associations (validé par Léandre le 2026-11-10, migrations 101-102) :** un habitant
« responsable actif » d'une fiche association de l'annuaire (demande validée ou désignation par
la mairie) peut tenir la fiche à jour (sauf catégorie et suppression) et publier actualités
(sondage possible) et événements AU NOM de l'association — pas de push, pas de points, 3
publications / 24 h, signalables (règle 4), partagés dans « Autour de moi ». Offre payante :
exige l'onglet annuaire actif. Logique centralisée dans `worker/src/lib/associations.ts` ;
tests `worker/test/annuaire-responsables.test.ts` et `publications-associations.test.ts`.
**Commerces, artisans et modération motivée (validé par Léandre le 2026-11-26, migration 122) :**
mêmes droits pour un responsable de fiche commerce/artisan, mais 2 publications / 7 jours.
Actualités partageables avec les communes voisines (`/decouverte/actualites`, case décochée par
défaut, jamais une commune nationale). La mairie retire avec un MOTIF obligatoire (liste fermée
`MOTIFS_MODERATION`, chaque motif = un article de `frontend/charte-publication.html`, email à
l'auteur : DSA art. 17), suspend une fiche 7/30/90 j, masque « chez nous » un partage d'une autre
commune (`partages_masques`, aucune écriture chez l'autre). Décisions tracées 3 ans
(`moderation_decisions`). Logique : `worker/src/lib/moderation-publications.ts` ; tests
`worker/test/publications-commerces-moderation.test.ts`.

## Format des réponses code
- Toujours indiquer le chemin du fichier en commentaire en haut du bloc de code
- Pour un fichier existant, montrer uniquement le diff ou la section modifiée, pas le fichier
  entier (voir aussi la règle sur wrangler.toml et config.js plus bas)
- Schémas SQL : toujours inclure commune_id, created_at, et les contraintes UNIQUE nécessaires
- Nouvelle route Hono : toujours inclure middleware JWT, extraction de commune_id, validation
  Zod, gestion d'erreur
- Jamais de `SELECT *` : toujours lister les colonnes explicitement

## Stack technique
- Backend : Cloudflare Workers + Hono.js (TypeScript)
- Base de données : Supabase PostgreSQL — **REST uniquement, zéro SDK client, zéro RLS**
  (toute la sécurité est gérée dans le Worker via commune_id extrait du JWT)
- Stockage fichiers : Cloudflare R2, bucket de production `agora-uploads-eu` (juridiction
  « Union européenne », migré le 2026-10-10 depuis `newappcitoyenne-uploads` — ancien bucket
  sans garantie contractuelle UE malgré un emplacement en Europe de l'Ouest). URL présignées
  générées par le Worker ; les URL publiques passent UNIQUEMENT par le domaine personnalisé
  `cdn.plateforme-agora.fr` (= `R2_PUBLIC_BASE`), jamais par une adresse `pub-*.r2.dev` —
  voir le piège ci-dessous.
- Auth : JWT maison (@tsndr/cloudflare-worker-jwt), cookies httpOnly SameSite=None;Secure
- Frontend : HTML/CSS/JS vanilla, zéro framework, zéro build step
- Cartes : Leaflet.js + tuiles IGN Géoplateforme (pas OpenStreetMap, pas Google Maps)
- Notifications push : @pushforge/builder (Web Push natif, pas Firebase)
- Tests : Vitest + @cloudflare/vitest-pool-workers
- Déploiement : Git → GitHub → Cloudflare Pages/Workers Builds (déploiement automatique)

## Règles d'architecture NON NÉGOCIABLES
1. Le client ne connaît jamais Supabase — uniquement des fetch() vers l'API Worker
2. commune_id est TOUJOURS extrait du JWT côté serveur, jamais envoyé par le client.
   **Seule exception, validée par Léandre le 2026-11-03 :** `worker/src/routes/jeux_ailleurs.ts`
   (jouer aux chasses au trésor / énigmes photo d'une autre commune avec son propre compte).
   La commune visitée y est résolue côté serveur (slug ou qr_token), lecture limitée aux jeux
   actifs, écriture limitée à valider/signaler, XP sur le compte du joueur. Ne jamais élargir
   cette exception à un autre module, ni la copier ailleurs, sans nouvelle validation explicite ;
   les tests `worker/test/jeux-ailleurs.test.ts` doivent rester verts.
   **Une fiche d'annuaire dans un seul village (validé par Léandre le 2026-11-26) :** à la création
   d'une fiche par un habitant, `villageAvecFicheAilleurs` (`worker/src/routes/annuaire.ts`) cherche
   par email s'il a déjà une fiche dans une autre commune — lecture seule, ne renvoie que le nom du
   village. Pour changer de village, il supprime lui-même l'ancienne. Ne pas étendre ailleurs.
   **Parrainage entre communes (validé par Léandre le 2026-11-30, migration 126) :** un habitant
   invite un proche avec son lien personnel (`/rejoindre?ami=CODE`, code aléatoire, jamais l'id) ;
   le proche s'inscrit dans SA commune. Seul endroit où une inscription dans une commune crédite un
   compte d'une autre : le code est résolu côté serveur, seules écritures = la ligne `parrainages`,
   les compteurs de parrainage, les XP et une notification push du parrain ; le parrain ne voit que des nombres (jamais
   nom ni commune du proche). Points progressifs (+40 XP par proche + bonus aux paliers 1/3/5/10/15/25/50, +20 XP au proche, migration 127) seulement au 3e jour de connexion du proche,
   une fois, jamais soi-même (même email), plafond 10 / 30 j, Explorateurs et démo exclus. Logique
   centralisée dans `worker/src/lib/parrainage.ts` ; tests `worker/test/parrainage.test.ts`. Ne pas
   réutiliser ce mécanisme ailleurs sans nouvelle validation.
   **Question du jour, résultat « toute la France » (validé par Léandre le 2026-12-01, migration 129) :**
   `worker/src/routes/rituels.ts` compte les réponses de TOUTES les communes à la question du jour
   (lecture seule, un total anonyme par choix, jamais une ligne ni un nom). Aucune autre lecture
   inter-communes dans ce fichier ; ne pas étendre à d'autres données.
   **Places fondatrices restantes (validé par Léandre le 2026-12-03) :** le volet « Votre formule » de l'app
   (`GET /:slug/commune/formule`, réservé aux comptes mairie) affiche le nombre RÉEL de places de commune
   fondatrice restantes, compté sur les conventions de TOUTES les communes par `etatOffreFondatrice`
   (`worker/src/backoffice/tarification.ts`, calcul unique partagé avec la plaquette et l'affiche) : un seul
   nombre, jamais une ligne, un nom ni un prix d'une autre commune. Argument d'urgence voulu par Léandre :
   le compteur doit rester vrai (jamais de rareté inventée). Test : `worker/test/demande-formule.test.ts`.
   **Espace Explorateurs (validé par Léandre le 2026-11-05, migration 098) :** les gens de passage
   (touristes, camping-caristes) s'inscrivent dans la commune spéciale `explorateurs`
   (niveau_national=true, aucun contenu de village) puis jouent partout via cette même exception.
   `worker/src/middleware/explorateurs.ts` refuse PAR DÉFAUT tout `/explorateurs/...` hors
   auth/commune/profil/push/jeux-ailleurs (+ lecture des onglets) — ne jamais y ajouter un module
   de village. Responsable de traitement de ces comptes : Léandre Sallé (entrepreneur individuel — jamais « Juicy Solutions » dans un texte légal, ce n'est pas une entité juridique) ; anonymisés après 12
   mois sans connexion (`purgerExplorateursInactifs`, cron horaire). Entrée par l'affiche QR
   `plateforme-agora.fr/<slug>/jouer` (`frontend/jouer.html`). Tests : `worker/test/explorateurs.test.ts`.
   **Géocachettes (validé par Léandre le 2026-12-15, migration 138) :** boîtes cachées par les
   habitants (onglet Explorer, clé d'onglet `chasse_tresor`). Les habitants des autres communes et les
   Explorateurs les trouvent via la même exception `jeux_ailleurs.ts` (liste autour d'une position,
   fiche, collection, trouver, signaler) : lecture limitée aux cachettes ACTIVES, jamais le code de
   l'étiquette, jamais l'identifiant du compte qui l'a cachée ; écritures = la trouvaille (UNIQUE par
   cachette et par joueur, règle 6), le signalement, les XP du joueur et du créateur (plafond 10/jour)
   et une notification push du créateur. Créer, imprimer l'étiquette et gérer restent chez soi
   (`worker/src/routes/geocachettes.ts`) ; un Explorateur ne crée rien (middleware inchangé). Village
   sans mairie équipée (`espace_officiel = false`) : c'est Plateforme-Agora qui valide
   (`worker/src/backoffice/geocachettes.ts`, écran « 📦 Géocachettes »). Logique centralisée dans
   `worker/src/lib/geocachettes.ts` ; tests `worker/test/geocachettes.test.ts` et
   `worker/test/jeux-ailleurs.test.ts`. Ne pas étendre à un autre module sans nouvelle validation.
   **Objets voyageurs (validé par Léandre le 2026-12-15, migration 139) :** un habitant crée un objet
   (nom, mission, dessin, étiquette QR), qui part d'une cachette de SON village puis passe de boîte en
   boîte. Via la même exception `jeux_ailleurs.ts`, les habitants d'autres communes et les Explorateurs
   PRENNENT un objet dans une cachette active d'une autre commune (code de l'objet + position) et le
   DÉPOSENT dans une autre (code de la cachette + position). Écritures limitées à : l'objet (statut,
   cachette ou porteur, distance), la ligne d'étape (`geocachettes_objets_etapes`, commune de la
   cachette, prénom + initiale du porteur), le signalement (masquage immédiat, revue par la mairie du
   CRÉATEUR, ou Plateforme-Agora en espace citoyen), les XP du porteur (UNIQUE par objet × cachette ×
   joueur) et du créateur (plafond 5/jour) et une notification push du créateur. La fiche ne renvoie
   jamais le code de l'objet ni un identifiant de compte. Un Explorateur transporte mais ne crée rien.
   Logique centralisée dans `worker/src/lib/geocachettes-objets.ts` ; tests dans
   `worker/test/geocachettes.test.ts` (bloc « objets voyageurs »). Même règle : ne pas étendre.
   Le nom du joueur est recopié dans `geocachettes_trouvailles.nom_registre` et
   `geocachettes_objets_etapes.nom_porteur` : quand il change son prénom/nom ou son réglage « Mon nom… »
   (`routes/profil.ts`), `rafraichirNomGeocachettes` réécrit SES lignes (user_id + commune du JWT), même
   chez d'autres communes — promis par la politique de confidentialité (2026-12-15), ne pas retirer.
3. Zéro framework JS, zéro bibliothèque npm côté client, sauf exceptions explicitement
   validées et vendorées en local (pas de `npm install` client, pas de CDN externe non
   vendoré) : Leaflet.js (cartes) et jsQR (`frontend/js/vendor/jsQR.min.js`, décodage QR —
   nécessaire car Safari/iOS n'implémente pas l'API native BarcodeDetector). **Exception validée
   par Léandre le 2026-11-06 :** Cloudflare Turnstile (captcha invisible des formulaires
   d'inscription), chargé depuis challenges.cloudflare.com car non vendorable — uniquement via
   `frontend/js/turnstile.js`, vérifié côté Worker par `worker/src/lib/anti-robots.ts`. Toute nouvelle
   exception à cette règle doit être validée explicitement avec Léandre avant ajout, jamais
   décidée seule.
4. Toute action de modération suit le même schéma : signalement → masquage immédiat → revue mairie
5. Rôles : citoyen < admin < élu < maire < superadmin (maire ajouté le 2026-08-06 : hérite
   des pouvoirs d'élu + peut nommer/révoquer des élus + seul rôle avec élu à pouvoir
   uploader le logo de la commune ; un seul maire par commune par convention, jamais imposé
   techniquement). Le superadmin ne peut JAMAIS être attribué via l'interface, uniquement en
   base directement — maire non plus, réservé au superadmin.
6. Anti-farming systématique sur toute action à XP : une table "X_lus_par_utilisateur" ou
   équivalent, jamais d'XP en boucle (supprimer/recréer, revoter, etc.)
7. Variables du domaine métier en français (commune, citoyen, sondage...), technique en
   anglais (middleware, handler, token...)
8. Toute écriture en base passe par une validation Zod côté Worker au préalable
9. Jamais de framework JS (React, Vue, Next.js...) ni de service d'auth tiers (Firebase,
   Auth0, Clerk...) — ni côté client ni côté serveur
10. Jamais Supabase Realtime côté client
11. **Accessibilité irréprochable à chaque modification (exigé par Léandre le 2026-12-17)** : toute retouche
    de l'application (app des habitants, pages publiques ; mêmes réflexes dans le backoffice) doit être
    accessible dès sa livraison (RGAA / WCAG 2.2 AA), au même rang que la sécurité : jamais « on verra
    après ». Appliquer la liste de contrôle de la section « Filet d'accessibilité » ci-dessous, et
    corriger (ou signaler) tout défaut d'accessibilité vu en passant dans le code touché.

## Architecture worker/src/
Instantané pris le 2026-08-05 — peut avoir bougé depuis. Avant de s'y fier pour une tâche
précise, vérifier avec un `Glob worker/src/**/*.ts` plutôt que de faire confiance à cette
liste telle quelle (elle-même remplace une version antérieure devenue fausse).
```
worker/src/
├── index.ts              ← entrée, routage principal, CORS
├── auth.ts                ← login, inscription, JWT, refresh, RGPD (/moi, /mes-donnees)
├── cron.ts                ← purges planifiées (mur, photos du jour, énigmes, coups de main)
├── db.ts                  ← abstraction Supabase REST
├── storage.ts              ← abstraction R2 (URL présignées)
├── middleware/
│   ├── jwt.ts              ← vérification du token, extraction user/commune/role
│   ├── tenant.ts            ← résolution slug → commune_id
│   └── onglet.ts            ← vérifie qu'un module est actif pour la commune
├── lib/
│   ├── password.ts          ← hachage PBKDF2 (+ bascule silencieuse depuis SHA-256)
│   ├── permissions.ts        ← hiérarchie de rôles (peutGererRoles, peutAttribuerRole...)
│   ├── gamification.ts        ← XP, connexions quotidiennes, badges
│   ├── email.ts               ← envoi d'emails (reset mot de passe...)
│   ├── push.ts                 ← notifications Web Push
│   ├── geo.ts                   ← utilitaires géographiques (chasse au trésor)
│   ├── sanitize.ts               ← nettoyage des entrées utilisateur
│   ├── ics.ts                     ← export calendrier (agenda)
│   ├── qrcode.ts                   ← génération QR (chasse au trésor)
│   └── sync-lois.ts                 ← synchro RSS/Atom Parlement européen
└── routes/
    ├── actus.ts, alertes.ts, agenda.ts, mur.ts, coups_de_main.ts, chasses_tresor.ts,
    │   sondages.ts, deliberations.ts, lois.ts, annuaire.ts, bulletin.ts,
    │   photo_du_jour.ts, enigmes.ts, profil.ts, dechets.ts, push.ts
    ├── commune.ts            ← infos publiques de la commune (avant résolution tenant)
    ├── decouverte.ts          ← événements nationaux, hors résolution tenant
    └── moderation.ts           ← gestion des rôles, activation/désactivation des onglets
```

## Backoffice (frontend/backoffice/) — découpé le 2026-12-02
Un seul composant Alpine (`x-data="backoffice()"`), réparti en fichiers :
- `index.html` : la coquille seulement (navigation, recherche ⌘K, fenêtre Avoirs, scripts) ;
  chaque écran est un fichier `vues/*.html` (fiche commune : `vues/fiche/*.html`, Réglages :
  `vues/reglages/*.html`), inséré à la place de `<div data-inclure="vues/…">` par `js/vues.js`,
  qui charge ENSUITE Alpine (jamais de `<script src=".../alpine...">` direct dans index.html).
- `js/app.js` : le cœur (état partagé, init, navigation, favoris, aides de mise en forme) +
  `backoffice()` qui fusionne les 16 fichiers `js/espaces/*.js` (un par espace : état + fonctions).
  Une propriété ne doit exister que dans UN fichier (la dernière fusionnée gagnerait sans erreur).
- Cache : retouche d'un `js/**/*.js` → son `?v=` dans index.html ; retouche d'un `vues/**/*.html`
  → le `?v=` de `js/vues.js` dans index.html (il sert de version à tous les morceaux).
- **Avant ET après toute retouche** : `cd outils/verifier-backoffice && node verifier.cjs` (une
  fois `npm install`) — ouvre les 41 écrans avec une API simulée (aucune donnée réelle, aucun
  identifiant), refuse doublons / morceaux orphelins / scripts manquants ; `--instantane=x.json`
  enregistre le texte de chaque écran pour comparer avant/après un remaniement ; `--captures`
  (+ `--theme=clair|sombre`, `--mobile`) photographie chaque écran dans `captures/`.
- Thème clair/sombre (refonte 2026-12-02) : couleurs UNIQUEMENT via les variables `--bo-*` de
  `css/backoffice.css` (jamais de couleur en dur dans un écran, sauf aperçus fidèles d'autres pages).

## Filet d'accessibilité (outils/verifier-accessibilite/) — RGAA lot 5, 2026-12-16
- **Avant tout commit qui touche `frontend/`** (hors backoffice) : `cd outils/verifier-accessibilite && node verifier.cjs`
  (une fois `npm install`). axe-core WCAG 2.2 A/AA, téléphone + ordinateur, fichiers LOCAUX : 13 pages
  publiques + app des habitants sur la démo Bonvivre (habitants fictifs, lecture seule, écritures bloquées),
  chaque onglet et chaque fenêtre, en vue habitant puis mairie (rôle simulé dans le navigateur seulement).
  Code de sortie 1 = erreur à corriger AVANT de pousser (options : `--seulement=public|appli`,
  `--ecran=mobile|ordinateur`, `--filtre=…`, `--rapport=x.json`).
- `exceptions.json` : seulement des faux positifs ou défauts assumés, chacun avec sa raison ; jamais pour
  faire taire une vraie erreur. Nouvelle fenêtre → l'ajouter à `FENETRES` (ou `FENETRES_DONNEES` avec un jeu fictif) ;
  onglet vide dans la démo → données fictives dans `DONNEES_ONGLETS`. Contrôle aussi le débordement horizontal (RGAA 10.11).
- Fenêtre construite à la main (hors `ouvrirModaleFormulaire`) : TOUJOURS `declarerDialogue(overlay, nom, fermer)`
  (`utils.js`) après l'`appendChild` — role=dialog, focus dedans, Échap, focus rendu à la fermeture.
- Couleurs de la mairie : `--eau` via `couleurLisible` (assombrie), `--aube` via `couleurClaire` (éclaircie) ;
  jamais une couleur de commune posée telle quelle.
- La déclaration (`frontend/accessibilite.html`) reste « non conforme » tant que l'audit RGAA (lot 6) n'est pas fait.
- **Liste de contrôle à chaque modification** (règle 11 ; chaque point vient d'un défaut réellement trouvé) :
  1. Tout ce qui se clique est un vrai `<button type="button">` ou `<a href>` (jamais un `<div>`/`<li>` cliquable),
     avec un nom clair qui commence par le texte visible ; une icône seule a un `aria-label`.
  2. Tout ce qui s'ouvre et se ferme porte `aria-expanded` (volets : mécanique unique de `moderation.js`) ;
     fermé, son contenu est hors du clavier (`hidden` ou `visibility: hidden`, jamais seulement `max-height: 0`).
  3. Fenêtre : `ouvrirModaleFormulaire` ou `declarerDialogue`, avec un élément focalisable dedans (un bouton
     « Fermer » visible) : sans lui, NVDA garde Échap pour lui et la fenêtre ne se ferme pas.
  4. Aucune action silencieuse : succès, erreur, résultats de recherche et suppressions sont annoncés
     (`afficherToastMessage`, `annoncer`, zone `role="status"`) ; suppression → `supprimerAvecMessage`.
  5. Champs : étiquette liée, erreur rattachée au champ et lue (`texteErreur`, `signalerChampInvalide`).
  6. Contrastes : 4,5:1 pour le texte, 3:1 pour les grands textes et les icônes utiles ; jamais d'`opacity`
     réduite sur du texte ; couleurs de commune via `couleurLisible` / `couleurClaire` ; calculer, pas estimer.
  7. Images : `alt` utile (photos décrites par les habitants) ou vide si décorative ; emoji d'en-tête dans un
     `<span aria-hidden="true">`.
  8. Rien ne déborde à 320 px ni au zoom 200 % (`minmax(0, 1fr)`, pas de largeur fixe) ; cibles de 44 px.
  9. Animations courtes et coupées par le réglage « Réduire les animations ».
  10. Avant de pousser : filet à 0 erreur (ajouter au filet toute nouvelle fenêtre ou tout onglet vide dans la
      démo) ET parcours au clavier du changement. Le filet ne remplace pas un lecteur d'écran : pour un
      composant nouveau, raisonner sur ce que NVDA / VoiceOver annonceront.

## Pièges déjà rencontrés — à ne PAS reproduire
- **Le générateur de QR maison (`worker/src/lib/qrcode.ts`) est plafonné à 42 caractères**
  (une seule version QR codée à la main, volontairement, pour tenir un UUID) — ne jamais
  essayer d'y faire tenir une URL complète ou tout texte plus long qu'un UUID sans réécrire
  une bonne partie du fichier (gestion multi-version + blocs Reed-Solomon multiples). Piège
  découvert en voulant encoder une URL cliquable pour permettre le scan via l'appareil photo
  natif d'iPhone (Safari n'implémentant pas `BarcodeDetector`) — solution retenue à la place :
  `frontend/js/vendor/jsQR.min.js` (décodeur QR client, jsQR v1.4.0, vendoré en local via
  `curl` depuis unpkg puis minifié avec `npx terser` — jamais un `<script>` pointant vers un
  CDN externe en direct). Voir `demarrerScannerQr` dans `frontend/js/utils.js` : bascule
  automatique BarcodeDetector → jsQR → saisie manuelle en dernier recours.
- **Les fichiers JS/CSS du frontend gardent toujours le même nom** (`agenda.js` reste
  `agenda.js` à chaque déploiement) — rien ne force un navigateur mobile à recharger la
  dernière version, même avec le service worker en "réseau d'abord" (le `fetch()` qu'il fait
  peut lui-même être satisfait par le cache HTTP du téléphone). Symptôme vécu : un citoyen
  sur mobile voit une fonctionnalité "à moitié" fonctionner (ex. un bouton présent dans un
  commit mais pas dans le suivant) alors que tout est correct côté serveur — seul un
  effacement manuel du cache du navigateur (pas juste réinstaller le raccourci PWA) le
  résout. Palliatif retenu, à appliquer à CHAQUE fois qu'un fichier `frontend/js/*.js` ou
  `frontend/css/*.css` change : bumper le paramètre `?v=AAAAMMJJ` sur TOUTES les balises
  `<script src="/js/...">` / `<link href="/css/...">` de TOUS les fichiers HTML
  (`index.html`, `connexion.html`, `decouverte.html`, `mentions-legales.html`,
  `confidentialite.html`, `reinitialiser.html`, `conditions-utilisation.html`, `rejoindre.html`)
  — une URL différente est un cache différent,
  sans dépendre d'un comportement Cloudflare qu'on ne maîtrise pas (voir le piège
  `_redirects` ci-dessous, même catégorie de surprise sur ce domaine personnalisé).
  Nuance vécue le 2026-08-06 : le `?v=` ne suffit pas toujours à lui seul sur un appareil
  qui avait déjà l'app installée avant l'ajout de ce système — le service worker déjà en
  place peut mettre un moment à "comprendre" qu'il doit revalider. Si le bug persiste malgré
  un `?v=` à jour et que le code déployé est confirmé correct (vérifiable avec
  `curl https://plateforme-agora.fr/js/<fichier>.js?v=...`), le réflexe à proposer en premier
  reste d'effacer les données du site dans le navigateur (pas juste réinstaller le raccourci
  PWA) — ça a résolu le cas du volet "Logo de la commune" qui ne se dépliait pas alors que
  tout était pourtant correct côté serveur.
  **Ajout 2026-08-10 :** à CHAQUE déploiement front, bumper AUSSI `CACHE_NAME` dans
  `frontend/sw.js` (même token de date que le `?v=`, ex. `agora-shell-20260810-1`). Sans ça,
  `sw.js` reste identique d'un déploiement à l'autre → le navigateur ne détecte jamais de
  mise à jour du service worker → l'ancien cache n'est jamais purgé (l'événement `activate`
  ne supprime les vieux caches que si `CACHE_NAME` a changé). Symptôme vécu sur iPhone :
  l'app installée affichait une page d'accueil VIDE alors qu'un onglet Safari normal marchait
  et que le code déployé était confirmé sain — c'était le SW figé qui servait un cache cassé.
  Le changement de `CACHE_NAME` force la ré-installation du SW (`skipWaiting`) + purge des
  anciens caches (`activate`) + prise de contrôle immédiate (`clients.claim`).
- **Cloudflare Pages `_redirects` s'est montré incohérent** sur le domaine personnalisé
  (plateforme-agora.fr) — une simple règle catch-all y interceptait à tort les fichiers
  statiques (css/js), alors que la même règle fonctionnait sur l'adresse .pages.dev.
  Solution actuelle : une Pages Function (`frontend/functions/[[path]].js`) fait le routage
  par commune à la main, avec un contrôle total — voir ce fichier avant de retoucher au
  routage multi-commune.
- **wrangler.toml ne doit jamais être écrasé en entier** par un fichier généré — il contient
  des valeurs réelles (R2_PUBLIC_BASE, etc.) qui diffèrent de tout exemple. Donner des
  instructions de ligne précise à ajouter/modifier, pas le fichier complet.
- **Ne jamais faire référence en dur à une URL `pub-*.r2.dev`** (ancienne adresse publique de
  développement du bucket R2) — ni dans le code, ni dans un exemple, ni dans un document type
  DPA. Toute URL de fichier R2 doit être construite à partir de `R2_PUBLIC_BASE`
  (= `cdn.plateforme-agora.fr`), jamais une valeur `.r2.dev` tapée à la main, même pour un
  exemple ou un test. Contexte : le bucket de prod est `agora-uploads-eu` (juridiction UE,
  migré le 2026-10-10 depuis `newappcitoyenne-uploads`) ; l'URL `.r2.dev` de l'ancien bucket a
  été désactivée côté Cloudflare après la migration. Piège vécu : comme l'URL est construite
  UNE FOIS à l'upload et stockée telle quelle en base (jamais recalculée à la lecture — voir
  `storage.ts`), un précédent changement de `R2_PUBLIC_BASE` (2026-08-27) avait laissé des
  URL `.r2.dev` figées dans 9 tables de contenu pendant plus d'un mois, invisible jusqu'à ce
  qu'on prépare la migration de bucket suivante. Script de rattrapage si ça devait se
  reproduire : `POST /backoffice/administration/reparer-anciennes-urls-r2` (comptage en
  lecture seule via le `GET` équivalent).
- **frontend/js/config.js** contient l'URL réelle du Worker en prod — ne jamais l'écraser
  avec une valeur de test (localhost:8787) sans vérifier d'abord la valeur réelle actuelle.
- **Safari/iOS bloquait les cookies tiers par défaut**, dans tous les modes de navigation,
  depuis 2020 (Intelligent Tracking Prevention). Comme le frontend (plateforme-agora.fr) et
  l'API (agora-worker....workers.dev) étaient sur des domaines différents, les cookies de
  session étaient bloqués sur iPhone/Safari — connexion qui semblait réussir puis revenait
  aussitôt à l'écran de connexion. RÉSOLU : l'API est désormais appelée en same-origin via
  `/api/...`, relayée en coulisses vers le vrai Worker par `frontend/functions/[[path]].js`
  (fonction `relayerVersWorker`). `window.API_BASE` (frontend/js/config.js) vaut donc `/api`
  et non plus l'URL `.workers.dev`. Piège associé à ce changement : tout code qui fait
  `new URL(API_BASE + ...)` sans passer `window.location.origin` en base plante
  ("Invalid URL"), car API_BASE n'est plus une URL absolue — voir articles.js, annuaire.js,
  agenda.js, coups-de-main.js pour le bon pattern.
- **Le service worker (`frontend/sw.js`) doit explicitement exclure `/api/`** de son cache
  réseau-d'abord, par chemin et pas seulement par origine. Avant le proxy same-origin
  ci-dessus, un test sur `url.origin !== self.location.origin` suffisait à exclure l'API
  (autre domaine). Depuis le proxy, l'API est same-origin : ce test ne l'exclut plus, et le
  SW s'est mis à mettre en cache les réponses de l'API — sur mobile, un article publié
  pouvait sembler ne pas apparaître si le SW retombait sur une réponse en cache antérieure à
  la publication. Toujours garder le test explicite `url.pathname.startsWith('/api/')` en
  plus du test d'origine si ce fichier est retouché.
- Le hachage des mots de passe est passé de SHA-256 simple à PBKDF2 salé (100k itérations)
  — voir worker/src/lib/password.ts — avec bascule automatique silencieuse à la connexion
  pour les comptes encore sur l'ancien format. Ne jamais casser cette rétrocompatibilité.
- **Limite de 50 sous-requêtes par appel du Worker** (offre gratuite Cloudflare) : jamais de
  requête Supabase dans une boucle sur des communes (ni `Promise.all(communes.map(...))`). Lire
  toutes les lignes d'un coup avec `supabaseSelectParIds` (`worker/src/db.ts`, lots de 100) puis
  compter en mémoire. Vécu deux fois : export du 2026-10-26, « Aujourd'hui » en 500 le 2026-12-14.

## Commandes de déploiement
```powershell
cd C:\Users\Leand\Downloads\agora
git add .
git commit -m "description"
git push
```
Cloudflare déploie automatiquement Worker ET Pages depuis GitHub. Le déploiement du Worker
exécute `npm test && npx wrangler deploy` — les tests bloquent le déploiement s'ils échouent.

## Adresses actuelles
- Frontend : https://plateforme-agora.fr/eaucourt/ (et /newappcitoyenne.pages.dev/eaucourt/ en secours)
- Worker : https://agora-worker.juicy-agency-formation.workers.dev
- Commune de test : eaucourt (compte test@eaucourt.fr)
- Commune "nationale" : Plateforme-Agora (niveau_national=true, événements visibles par
  toutes les communes via /decouverte/evenements)

## Avant toute modification de fichier existant
Toujours lire le fichier réel avant d'éditer — ne jamais halluciner son contenu de mémoire.
Ce projet a déjà souffert d'une reconstruction de fichiers "de mémoire" ayant fait
disparaître une fonction (initFormulaireAlerte) — vérifier systématiquement.
