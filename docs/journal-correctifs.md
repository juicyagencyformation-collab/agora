# Journal des correctifs — Plateforme-Agora

Un correctif par entrée, le plus récent en haut. Pour chacun : symptôme, cause, correction,
vérification, et ce qu'il faut retenir pour ne pas le reproduire.

---

## 2026-12-18 — Backoffice : code de vérification (et email) à chaque ouverture du raccourci

**Gravité :** moyenne (un email de code à chaque visite, plusieurs fois par jour ; quota Resend consommé).
**Fichiers :** `worker/src/backoffice/auth.ts`, `frontend/backoffice/js/connexion.js`, `frontend/backoffice/js/api.js`,
`frontend/backoffice/connexion.html`, `worker/test/double-authentification-backoffice.test.ts`.

### Symptôme
Chaque clic sur le raccourci du backoffice demandait un code de vérification envoyé par email, alors que le
code du jour vaut jusqu'au lendemain 5 h.

### Cause
Le backoffice n'a pas de manifeste : un raccourci créé depuis le navigateur garde l'adresse de la page ouverte
à ce moment-là, ici la page de connexion. Celle-ci ne vérifiait jamais si la session était déjà valide :
formulaire complet sans paramètre, et envoi immédiat d'un code avec `?code=1`. Le serveur, lui, envoyait un
code à chaque `/demander-code`, même quand celui du jour valait encore.

### Correction
- Page de connexion : vérifie d'abord la session (`etatSession`, api.js). Connecté → backoffice directement ;
  session valide mais code du jour expiré → code envoyé, sans mot de passe ; sinon → email et mot de passe.
- Serveur : `/demander-code` n'envoie rien si le code du jour vaut encore (`session_valide: true`).
- Accessibilité : « renvoyer le code » est un vrai bouton, messages d'erreur annoncés (`role="status"`).

### Vérification
Test « code du jour encore valable : aucun email » ; essai navigateur des 4 cas (déjà connecté, code encore
valable, code à saisir, session expirée) avec une API simulée ; suite du Worker ; vérificateur du backoffice.

### À retenir
Une page d'entrée (connexion) doit toujours vérifier la session avant d'agir : on y arrive aussi par un
raccourci ou un favori, jamais seulement depuis l'app.

---

## 2026-12-17 — Texte réécrit (convention, DPA) : le lien de la secrétaire ne remplissait plus rien

**Gravité :** moyenne (perte de temps : chaque information transmise par la mairie était à recopier à la main).
**Fichiers :** `worker/src/backoffice/convention-document.ts`, `worker/src/backoffice/contrat-dpa.ts`,
`frontend/backoffice/js/document.js`, `frontend/backoffice/document.html`, tests `conventions` et `contrat-dpa`.

### Symptôme
Une fois la convention (ou le DPA) réécrite avec « ✏️ Modifier le texte », ce que la secrétaire remplissait
par le lien du formulaire (signataire, délibération, SIRET, facturation, Chorus…) ou ce que Léandre saisissait
dans le panneau du DPA n'apparaissait plus dans le document.

### Cause
Le texte réécrit était enregistré tel quel : les valeurs y étaient du texte figé, sans repère pour les retrouver.

### Correction
- Chaque information de la mairie est rendue dans une zone `<span data-champ="clé">` (« champ relié ») ; le
  nettoyage garde `data-champ` (sur un `<span>`, clé connue seulement) et retire tout le reste.
- À chaque génération, `rafraichirChamps` remplace ces zones par la valeur actuelle : le lien de la
  secrétaire et le panneau du DPA remplissent de nouveau le texte réécrit, jusqu'à la signature (instantané).
- Éditeur : zones surlignées en bleu et non modifiables à la main (on les garde ou on les supprime) ; au DPA,
  un clic sur une zone ouvre sa saisie dans le panneau.
- Un texte réécrit AVANT ce correctif n'a pas de zones : « Revenir au texte automatique » une fois, puis refaire
  les retouches (avertissement affiché dans ce cas).
- Piège évité : les constantes de l'éditeur sont déclarées avant le premier `return` de `document.js`
  (sinon zone morte temporelle, erreur « Cannot access … before initialization » au clic).

### Vérification
Tests convention + DPA (texte réécrit, formulaire de la mairie, signature) ; suite complète du Worker
(871 tests) ; vérificateur du backoffice (41 écrans) ; essai navigateur de l'éditeur avec une API simulée
(aucune donnée réelle).

### À retenir
Toute nouvelle information de la mairie insérée dans la convention ou le DPA passe par `champRelie` et sa clé
s'ajoute à `CHAMPS_CONVENTION` (convention) / `CHAMPS_DPA` (DPA), sinon elle redevient figée dans un texte réécrit.

---

## 2026-12-17 — Convention signée : « Fait à …, le … » du Prestataire resté en pointillés

**Gravité :** moyenne (document envoyable à la mairie, mais incomplet côté Prestataire).
**Fichiers :** `worker/src/backoffice/convention-document.ts`, `worker/src/backoffice/conventions.ts`,
`worker/test/conventions.test.ts`.

### Symptôme
PDF de la convention de Tourly après « ✍️ Signer et figer » : signature et empreinte présentes, mais
« Fait en deux exemplaires, à ……, le ….. / ….. / ……… » (convention) et « Fait à ……, le …… » (bloc
Sous-traitant du DPA en annexe 1) vides.

### Cause
La signature ne remplaçait que le marqueur du bloc de signature : les lignes « Fait à » étaient du texte fixe
du gabarit. La convention n'avait en outre qu'une ligne commune aux deux parties, qui ne peut pas porter deux
dates de signature différentes (signature électronique d'un côté, mairie plus tard de l'autre).

### Correction
- Ligne commune « Fait en deux exemplaires » retirée : chaque bloc de signature a son « Fait à …, le … ».
- Celui du Prestataire (convention + DPA) est un marqueur rempli au moment de « Signer et figer » : ville du
  réglage « code postal et ville » + date de signature, inscrits AVANT le calcul de l'empreinte (donc
  couverts par elle). Non signé : pointillés. Celui de la mairie reste toujours à compléter par elle.
- Les documents déjà figés ne changent pas (instantané) : annuler la signature puis signer à nouveau.

### Vérification
Test `conventions.test.ts` : 4 lignes en pointillés avant signature, 2 remplies après (instantané et
document servi), 2 restées vides pour la mairie. 44 tests convention + DPA passent.

---

## 2026-12-17 — Accord CGU : la case à cocher est invisible sur iPhone, une secrétaire reste bloquée

**Gravité :** haute (une mairie ne pouvait plus entrer dans l'app).
**Fichiers :** `frontend/js/navigation.js` (`afficherGateCguSousTraitance`), `css/dashboard.css`, `css/base.css`.

### Symptôme
Capture d'une secrétaire (Tourly) : fenêtre « Avant de continuer », aucune case visible, bouton « Continuer »
grisé, sans explication.

### Cause
Case native de Safari iOS : 12 px, contour gris pâle (contraste bien sous 3:1), perdue devant un long texte.
Le bouton désactivé ne disait pas ce qui manquait.

### Correction
- Zone encadrée qu'on touche en entier, case dessinée de 26 px au contour franc (couleur de la commune).
- « Continuer » n'est plus grisé : un appui sans la case cochée affiche « Cochez la case ci-dessus pour
  continuer » (`role="alert"`), marque la case invalide et y place le focus.
- Toute l'app : taille minimale de 20 px et couleur de la commune pour les cases et boutons radio
  (`:where()`, sans priorité). Le contour des cases non cochées reste celui du système : à reprendre.

### Vérification
Moteur de Safari (Playwright WebKit) : case 26 × 26, cochée en touchant le texte. Test du vrai code sur la
démo : message, focus et fermeture OK. Filet : 112 vues, 0 erreur.

---

## 2026-12-17 — « Ma commune » rangée en groupes ; vigilance météo et contact RGPD retirés

**Gravité :** moyenne (le volet « Contact RGPD » écrasait sans le dire le contact privé de la commune
côté backoffice, et le publiait sur les pages légales).
**Fichiers :** `frontend/index.html`, `css/dashboard.css`, `js/moderation.js`, `js/navigation.js`, `js/formule.js`,
`js/utils.js`, `confidentialite.html`, `conditions-utilisation.html`, `mentions-legales.html`, `accessibilite.html`,
`guide-communes.html`, `worker/src/routes/commune.ts`, `worker/src/backoffice/administration.ts`, backoffice
(`fiche-commune.js`, `vues/fiche/commune-coordonnees.html`), `docs/sop-virtual-assistants.md`.

### Symptôme
Capture de Léandre : neuf rubriques identiques à la suite, sans indication de leur contenu. Deux ne servaient
plus : « Vigilance météo » (bandeau automatique ; correction du département et alerte manuelle en doublon
de « Message de la mairie ») et « Contact RGPD ». Ce dernier écrivait `communes.contact_email`, qui est le
contact client du backoffice (envois, fiche), et l'API publique de la commune le renvoyait aux pages légales.

### Correction
- Trois groupes (Au quotidien, L'image de la commune, Votre compte) + « Réglages techniques » (superadmin),
  lignes fines, ligne d'état grise sous chaque titre (`afficherEtatVolet`), mode d'emploi en simple lien.
- Une seule mécanique d'ouverture pour tous les volets de « Ma commune » et « Modération » (9 écouteurs en
  double retirés) : `aria-expanded`, chevron dessiné qui tourne, contenu fermé hors du parcours clavier
  (`visibility`) — avant, Tab entrait dans les formulaires repliés.
- Volets Vigilance et Contact RGPD retirés (et leur code). Le Worker refuse désormais `contact_email` et
  `departement` dans le PATCH de la mairie et ne publie plus `contact_email`. Pages légales et « version
  texte » des PDF : email de la mairie (Infos mairie), sinon contact@plateforme-agora.fr.
- Backoffice : le département (source officielle, bouton « Récupérer les coordonnées ») est affiché.
- Les routes `/alertes-meteo` (POST/PATCH/DELETE manuels) restent dans le Worker, sans écran. Une alerte
  manuelle sans date de fin posée avant ce changement resterait affichée : vérifier dans Supabase
  (`alertes_meteo`, `origine = 'manuel'`, `fin` vide).

### Vérification
Test `worker/test/commune-reglages.test.ts` (champs réservés au backoffice) ; capture de la démo en vue
mairie ; filet d'accessibilité ; vérificateur du backoffice ; `npm test` du Worker.

---

## 2026-12-17 — Audit RGAA (lot 6), tests au lecteur d'écran : 4 défauts trouvés par Léandre

**Gravité :** moyenne (gênant pour une personne aveugle, rien de visible pour les autres).
**Fichiers :** `frontend/js/utils.js` (`supprimerAvecMessage`, photo agrandie), `css/lightbox.css`, `rejoindre.html`,
`index.html`, et 15 modules (`agenda`, `alertes`, `annuaire`, `articles`, `bulletin`, `chasse-tresor`, `conseil`,
`coups-de-main`, `enigmes`, `lois`, `memoire`, `moderation`, `mur`, `thermometre`, `photo-du-jour`).

### Symptômes (pas-à-pas NVDA + Firefox, tests A3, A8, A11, A14)
- Rejoindre : « Aucune commune trouvée » n'était pas lu ; les résultats (simples `<li>` cliquables) ne se
  choisissaient pas au clavier.
- Photo agrandie : Échap ne fermait pas (aucun élément où poser le focus, NVDA gardait Échap pour lui).
- Carte des alertes (et de l'agenda) : le bouton ne disait pas « réduit / développé ».
- Suppression d'une actu : aucune confirmation lue. 29 suppressions sur 40 rechargeaient la liste en
  silence, et un refus du serveur passait inaperçu.

### Correction
- Rejoindre : zone de message en `role="status"` (« 6 communes trouvées. », « Aucune commune… ») ; chaque
  résultat est un vrai bouton.
- Photo agrandie : bouton « Fermer la photo » visible (44 px), qui prend le focus à l'ouverture.
- `aria-expanded` sur les 11 en-têtes dépliables (actus, annonces, alertes, agenda, annuaire, bulletin,
  conseil, lois, mémoire), les boutons de carte (alertes, agenda, autour de moi : libellé « Masquer la carte »,
  la liste restant affichée), « Voir les participants » et les commentaires du mur.
- `supprimerAvecMessage(url, succès)` : message de succès (lu et affiché) ou erreur expliquée.
- Contrastes trouvés par le filet sur 3 onglets que la démo n'affichait pas encore (mur, conseil, annuaire) :
  pastilles d'initiale du mur (5 teintes assombries, même nombre de couleurs), jour de la semaine des
  comptes-rendus (plus d'opacité réduite), nombre de fiches sur la catégorie choisie de l'annuaire.

### Vérification
Test navigateur sur la démo Bonvivre (fichiers locaux, suppressions simulées 200 / 403) : 11 contrôles OK ;
filet complet : 112 vues, 0 erreur. Le pas-à-pas iPhone (VoiceOver) reste à faire.

---

## 2026-12-16 — Entraide : photo en bandeau et badges illisibles (contrastes)

**Gravité :** moyenne (textes sous 4,5:1 depuis l'origine du module ; jamais vus faute d'annonce dans la démo).
**Fichiers :** `frontend/js/coups-de-main.js`, `css/dashboard.css`, `guide-communes.html`, `outils/verifier-accessibilite/verifier.cjs`.

### Symptôme
Demande de Léandre : photo pleine largeur comme les actualités. En remplissant l'onglet d'annonces fictives
pour le filet : badges de catégorie de 1,8:1 (Courses, jaune) à 4,2:1, badge « Demande » à 2,4:1, annonce
pourvue à 2,1:1 (opacité .55 sur toute la carte).

### Correction
- Photo en bandeau de 110 px sur toute la largeur de la carte (1re ligne de la grille), vrai bouton
  « Agrandir la photo » (clavier compris, nommé avec la description de l'auteur).
- Texte des badges de catégorie assombri par `couleurLisible(couleur, '#FFFFFF', 5.2)` ; « Demande » en
  #8A5A12 ; annonce pourvue sur fond beige, photo grisée, texte pleinement lisible.
- Filet : annonces fictives (`DONNEES_ONGLETS['coups-de-main']`, une par catégorie, avec et sans photo, une pourvue).

### Vérification
Filet : 0 erreur ; capture téléphone sur la démo (annonces fictives) relue.

---

## 2026-12-16 — Photo du jour : la grille déborde à droite, la 2e colonne est coupée

**Gravité :** moyenne (affichage cassé sur téléphone, vu par Léandre sur Eaucourt-sur-Somme).
**Fichiers :** `frontend/css/dashboard.css`, `outils/verifier-accessibilite/verifier.cjs`.

### Symptôme
Sur téléphone, la 1re colonne de la Photo du jour occupait les deux tiers de l'écran ; la 2e sortait à droite,
coupée. La légende d'une photo (« Beau lever de soleil du Mardi 15 décembre ») tenait sur une seule ligne.

### Cause
Grille en `repeat(2, 1fr)` : une colonne `1fr` ne descend jamais sous la largeur minimale de son contenu,
et la légende était en `white-space: nowrap` (règle de l'ancienne présentation, sur l'image). Une légende
longue élargissait sa colonne. Invisible tant que les légendes étaient courtes ; la démo Bonvivre n'a aucune
photo du jour, donc le filet du lot 5 ne voyait pas cette grille.

### Correction
- `grid-template-columns: repeat(2, minmax(0, 1fr))` ; légende sur 2 lignes au plus (« … »), opacité pleine
  (l'ancienne opacité .9 la descendait à 4,33:1). La légende complète reste lisible en agrandissant la photo.
- Filet : nouveau contrôle **débordement horizontal** (RGAA 10.11, sur chaque vue : un contenu à cheval sur
  le bord de l'écran, hors carrousel voulu) et **données fictives** pour les onglets vides de la démo
  (`DONNEES_ONGLETS`, rendues par les fonctions de l'app : photos du jour avec légende longue).

### Vérification
Filet sur l'ANCIEN CSS : débordement détecté (`div.carte-photo-jour`) ; sur le CSS corrigé : 0 erreur.

### À retenir
Grille ou flex avec du texte en `nowrap` : toujours `minmax(0, 1fr)` / `min-width: 0`. Un onglet vide dans
la démo n'est pas contrôlé : lui donner des données fictives dans le filet.

---

## 2026-12-16 — Accessibilité, lot 5 : filet axe-core et défauts de l'app trouvés au premier passage

**Gravité :** moyenne (défauts réels de l'app des habitants, absents de la déclaration faute de contrôle).
**Fichiers :** `outils/verifier-accessibilite/` (nouveau), `frontend/css/base.css`, `css/dashboard.css`, `js/utils.js`,
`js/navigation.js`, `js/rituels.js`, `js/badges-parcours.js`, `js/agenda.js`, `js/chasse-tresor.js`, `js/aide-redaction.js`,
`js/moderation.js`, `index.html`, `guide-communes.html`, `CLAUDE.md`.

### Symptôme
Premier passage du filet (104 vues : pages publiques + chaque onglet et fenêtre de l'app, habitant et mairie,
téléphone et ordinateur) : contrastes ratés (vert prairie 3,96:1 sur les badges « résolue », ocre 4,35:1,
onglets verrouillés 1,89:1 à cause d'une opacité .45, accent de commune foncé sous du texte foncé 2,93:1),
pastille météo VIDE affichée, boutons dont le nom lu ne reprend pas le texte affiché (« Je viens », une de
parcours), zone défilante inaccessible au clavier (aide à la rédaction), et 9 fenêtres construites à la main
(quiz, Découvrir, célébrations, diplôme, QR, accord CGU) ni annoncées ni fermables au clavier.

### Cause
Les lots 1-3 ont corrigé l'app par règles connues, sans contrôle automatique ; la démo n'avait jamais été
passée à axe. `.pastille-meteo { display: inline-flex }` l'emportait sur l'attribut `hidden`.

### Correction
- `--prairie` #5C7A4E → #4E6B42, ocre #8B6A2A → #7A5C22, libellé des onglets verrouillés lisible (#756350,
  seule l'icône reste estompée), titre « Badge débloqué » en ocre.
- `couleurClaire()` : l'accent de la mairie (`--aube`) est éclairci à l'affichage s'il est trop foncé
  (or par défaut inchangé), avec un avis sous le sélecteur comme pour la couleur principale.
- `declarerDialogue()` (utils.js) appliquée aux 9 fenêtres maison ; l'accord CGU ne se ferme pas par Échap.
- `.pastille-meteo[hidden] { display: none }`, noms accessibles alignés sur le texte visible, `<pre>` défilant focalisable.

### Vérification
Filet : 104 vues, 0 erreur ; régression volontaire (ancien vert + bouton vide) → code de sortie 1. Test
clavier des fenêtres : 16/16 (annoncées, focus dedans, Échap ferme et rend le focus, CGU non fermable,
aucune erreur JS). Avis de couleur d'accent : OK.

### À retenir
Le filet ne voit que ce que la démo Bonvivre affiche : un contraste qui dépend d'une couleur de commune
n'est testé qu'avec celles de Bonvivre — d'où `couleurLisible` / `couleurClaire` systématiques.

---

## 2026-12-16 — Accessibilité, lot 4 : pages publiques du site

**Gravité :** moyenne (4 non-conformités affichées dans la déclaration d'accessibilité du site).
**Fichiers :** `frontend/accueil.html`, `rejoindre.html`, `jouer.html`, `guide-communes.html`, `accessibilite.html`, `sw.js`.

### Symptôme
Un contrôle axe-core des 13 pages publiques relevait 59 textes trop peu contrastés (accueil 16, rejoindre 2,
guide 41) et un tableau défilant inaccessible au clavier dans le guide. À la main : focus clavier parfois
invisible, aucun lien « Aller au contenu », pas de zone `<main>` sur rejoindre et jouer, liens sans adresse,
erreurs du formulaire de demande non rattachées à leur champ, animations en boucle infinie.

### Cause
Vert de marque `#2bb37f` (≈ 2,7:1 sur blanc) utilisé pour du texte et des boutons ; bruns et gris du guide
juste sous 4,5:1 ; pages écrites avant le plan RGAA.

### Correction
- `--green-dark: #1a7a56` (≥ 4,5:1) pour le texte et les boutons, le vert clair reste décoratif ; bruns du guide foncés.
- `:focus-visible` partout (3 px, orange sur fond sombre), lien d'évitement, `<main>`, `href="#"` + `preventDefault`.
- Formulaire de demande : message sous chaque champ (`aria-invalid`, `aria-describedby`), résumé, focus sur le 1er champ en erreur.
- Animations : jouées 1 à 3 fois, seulement quand la zone est à l'écran (IntersectionObserver), plus aucune `infinite`.
- Tableaux défilants du guide : `tabindex=0`, `role=region`, nom accessible.
- Déclaration : les 4 lignes du site retirées ; l'état reste « Non conforme » (aucun audit RGAA).

### Vérification
axe-core (WCAG 2.2 A/AA) sur les 13 pages, mobile et ordinateur : aucune erreur (sauf un faux positif : bouton
vide de rejoindre révélé de force par le test, rempli avant d'être affiché). Test clavier : 12/12.

### À retenir
**Piège de test :** l'accueil embarque la démo `/bonvivre/`, qui installe le VRAI service worker de production ;
dans un même navigateur, les pages suivantes étaient alors servies depuis le site en ligne, pas depuis les
fichiers locaux (faux « rien n'a changé »). Toujours un contexte de navigateur neuf par page
(`browser.createBrowserContext()`).

---

## 2026-12-16 — Backoffice : code de double authentification redemandé plusieurs fois par jour

**Gravité :** moyenne (gêne quotidienne, aucune faille).
**Fichiers :** `worker/src/backoffice/auth.ts` (`/refresh`), `worker/test/double-authentification-backoffice.test.ts`.

### Symptôme
Léandre devait retaper mot de passe + code du jour plusieurs fois dans la même journée, alors que le code est
censé valoir jusqu'au lendemain 5 h.

### Cause
Chaque page du backoffice (index, document, plaquette, affiche, stickers) renouvelle la session toutes les 10 min,
et toutes en même temps au réveil de l'ordinateur. Le jeton de renouvellement était révoqué sur-le-champ : un seul
onglet gagnait, les autres recevaient 401… et la réponse d'échec **effaçait le cookie de session**, y compris celui
que l'onglet gagnant venait de recevoir. Tout le monde repartait à la connexion complète.
(`api.js` évitait déjà la course DANS un onglet, pas ENTRE onglets.)

### Correction
- L'ancien jeton reste valable 60 s après un renouvellement (délai de grâce), puis expire ; jamais prolongé, et
  l'échéance du code du jour est inchangée.
- Un `/refresh` refusé n'efface plus le cookie.

### Vérification
Nouveau test « plusieurs onglets renouvellent en même temps » : échoue sans la correction, passe avec ; suite
complète 860/860.

### À retenir
Rotation de jeton à usage unique + plusieurs onglets = toujours un délai de grâce côté serveur. Ne jamais effacer un
cookie de session dans la réponse d'un échec de renouvellement.

---

## 2026-12-15 — Deux fenêtres fermées d'un coup : la suivante se refermait toute seule

**Gravité :** moyenne (découvert en testant les géocachettes, pouvait toucher toute fenêtre ouverte juste après
en avoir fermé deux).
**Fichiers :** `frontend/js/utils.js` (`fermetureModaleProgrammatique`), `frontend/js/geocachettes.js`.

### Symptôme
Après « J'ai trouvé » depuis la fiche d'une géocachette, la fiche et la fenêtre du code se fermaient, mais l'écran
« Bravo » ne s'affichait jamais. Même cause : fermer la fiche puis l'étiquette d'une cachette renvoyait vers l'Accueil.

### Cause
Chaque fenêtre pose une entrée d'historique (bouton retour du téléphone). Fermée par l'appli, elle la rend avec
`history.back()`, qui est **asynchrone** ; un simple drapeau oui/non n'absorbait que le premier retour. Le second
était pris pour un appui sur le bouton retour : il refermait la fenêtre suivante (Bravo) ou renvoyait à l'Accueil.

### Correction
- `fermetureModaleProgrammatique` devient un **compteur** : chaque fermeture par l'appli absorbe son propre retour.
- Géocachettes : l'écran Bravo s'ouvre une fois ces retours passés (sinon son entrée d'historique tomberait au milieu).

### Vérification
Test navigateur (démo Bonvivre, API des géocachettes simulée) : fiche → J'ai trouvé → code → écran Bravo seul ouvert ;
fiche + étiquette fermées → on reste dans Explorer.

### À retenir
Ouvrir une fenêtre juste après en avoir fermé une autre par le code : attendre que `fermetureModaleProgrammatique`
revienne à 0. Au passage : `pluriel` existe déjà dans `dashboard.js` — une constante de même nom dans un autre
script empêchait **tout** `geocachettes.js` de se charger (« Identifier has already been declared »). Vérifier les
noms globaux avant d'ajouter un fichier `frontend/js/`.

---

## 2026-12-15 — Accessibilité (RGAA) lot 3 : photos décrites, transcription des témoignages, animations, PDF, balade

**Gravité :** importante (RGAA 1.1, 1.2, 4.1, 7.3, 10.x, 13.3, 13.8). Migration **137** à passer avant le déploiement.
**Fichiers :** `db/migrations/137_accessibilite_medias.sql`, `worker/src/lib/texte-alternatif.ts` (nouveau),
`worker/src/lib/transcription.ts` (nouveau), `worker/src/index.ts` (tâche horaire), routes `actus`, `alertes`,
`memoire`, `agenda`, `coups_de_main`, `chasses_tresor`, `decouverte`, `backoffice/export-commune.ts` ;
`frontend/js/utils.js` + 14 fichiers `frontend/js/*.js`, `css/base.css`, `css/dashboard.css`, `index.html`,
`accessibilite.html`, `confidentialite.html`, `guide-communes.html`, `functions/[[path]].js` (/lire).

### Symptôme
- Les photos publiées n'avaient aucune alternative : `alt=""` ou pas d'`alt` du tout (environ 30 images). Un
  lecteur d'écran annonçait « image » ou rien, et une photo agrandie ne se touchait qu'au doigt (pas au clavier).
- Les témoignages vocaux de la Mémoire du village n'avaient pas de version écrite.
- Onze animations tournaient en boucle sans fin, et aucun moyen de les arrêter.
- Les liens PDF ne disaient ni le format, ni qu'ils s'ouvrent dans un nouvel onglet.
- La carte de balade n'avait pas d'équivalent en liste.

### Correction
- **Photos décrites par les habitants** (décision de Léandre) : sous chaque photo choisie (actualité, signalement,
  agenda, entraide, Mémoire, étape de parcours), un champ facultatif « Que montre la photo ? » (200 caractères).
  Il est stocké avec la photo (`texte_alternatif` / `photo_texte_alternatif`) et corrigeable à l'édition.
  Sans description : « Photo jointe à : <titre> ». Changer de photo efface l'ancienne description.
- Photos publiées : `rendrePhotoAgrandissable` les rend utilisables au clavier (Entrée, Espace) et nommées. La
  photo agrandie n'affiche une légende que si une vraie description existe.
- Logos (« Logo de X »), portraits du conseil (« Photo de X, fonction »), photo de la semaine, files de modération :
  textes posés automatiquement. Les vignettes placées dans un bouton déjà nommé restent `alt=""`, sauf si une
  description existe.
- **Transcription automatique** : Whisper (`@cf/openai/whisper-large-v3-turbo`, Workers AI, quota gratuit) est
  lancé juste après la publication (`waitUntil`). La tâche horaire reprend les souvenirs en attente, 2 par
  passage (budget de sous-requêtes). L'essai est compté AVANT l'appel au modèle : si le Worker est coupé, il
  n'y a pas de boucle infinie ; après 3 essais, statut « echec ». Une transcription écrite ou corrigée par
  l'auteur (« corrigee ») n'est jamais écrasée. Un seul point à changer pour un futur serveur maison :
  `transcrireAudio()`.
- **Animations** : plus aucune boucle `infinite` ; chacune s'arrête en moins de 5 s. Elles sont figées si le
  téléphone demande moins d'animations, ou via « Réduire les animations » dans Mon profil (choix gardé sur
  l'appareil).
- **PDF** : `htmlLienPdf` annonce « PDF, s'ouvre dans un nouvel onglet » et ajoute « Demander une version texte
  à la mairie » (email prérempli à `email_mairie`). La taille n'est pas affichée : elle n'est pas stockée en base.
- **Balade** : « 🗒️ Les étapes en liste » sous la carte. Énigme photo : dérogation déclarée (la décrire donnerait
  la réponse).
- Déclaration : la commune passe de 5 non-conformités à 1 (PDF scannés), avec une section « Dérogation » ; le
  site en garde 4 (lot 4).

### Vérification
- Worker : `npm test` vert. Le nouveau fichier `test/accessibilite-medias.test.ts` couvre :
  - nettoyage et ordre des descriptions ;
  - transcription : sans binding, panne, essai compté d'abord, échec au 3e essai ;
  - garde « corrigee » et filtres commune / en_attente.
- Chrome, démo Bonvivre (front local, écritures bloquées), 23 points OK :
  - champs de description dans les 6 formulaires, édition préremplie ;
  - photo agrandie au clavier ;
  - aucune `<img>` sans alternative dans 6 onglets ;
  - 0 animation infinie, réglage du profil ;
  - lien PDF, liste de balade, déclaration (1 ligne commune, 4 site).
- Tests des lots 0-1 (22) et 2 (14) relancés : verts. Seule exception, le 404 voulu du manifeste de la démo.

### À retenir
- Toute nouvelle photo publiée passe par `afficherApercuPhotosDecrites` / `lireDescriptionsPhotos` (formulaire) et
  `textePhoto` / `rendrePhotoAgrandissable` (affichage). Jamais de nouvelle animation `infinite`.
- Transcription ajoutée aux textes contractuels (validé par Léandre) : CGU art. 10.5 + paragraphe Mémoire du village,
  DPA (tableau des traitements et ligne Workers AI, version HTML et Markdown), fiche registre (AIPD). CGU en
  version du 15 décembre 2026 et `VERSION_CGU = '2026-12-15'` : chaque compte mairie ré-accepte une fois
  (fenêtre « Avant de continuer »), ce qui vaut information des communes (RGPD art. 28.2), sans email.

---

## 2026-12-15 — Accessibilité (RGAA) lot 2 : formulaires (noms des champs, erreurs lisibles et rattachées)

**Gravité :** importante (RGAA 11.1, 11.10, 11.11, 11.13). Il y avait aussi une gêne pour tous : des erreurs
affichées en JSON brut.
**Fichiers :** `frontend/js/utils.js` (filet des champs, `texteErreur`, `signalerChampInvalide`),
`frontend/css/dashboard.css`, 15 fichiers `frontend/js/*.js`, `frontend/index.html`, `connexion.html`,
`rejoindre.html`, `reinitialiser.html`, `jouer.html`, `accueil.html`, `accessibilite.html`

### Symptôme
- Sur 279 champs de formulaire, 183 n'avaient aucun nom lu par un lecteur d'écran. L'étiquette était
  placée à côté du champ sans lui être rattachée, ou le champ n'avait qu'un texte d'exemple.
- Quand le Worker refusait une saisie (validation Zod, 112 routes), l'app affichait à 23 endroits
  `{"fieldErrors":{"titre":["String must contain at least 3 character(s)"]}}`, et ailleurs
  « [object Object] ».
- Les erreurs n'étaient ni rattachées au champ, ni annoncées, et le toast d'erreur disparaissait en 2,6 s.
- Aucun champ de connexion ou d'inscription n'était rempli automatiquement par le navigateur.

### Correction
- **Filet** (`utils.js`, même observateur que les émojis) :
  - chaque champ sans nom est rattaché à l'étiquette la plus proche placée avant lui, si aucun autre champ
    ne s'intercale ;
  - sinon, il prend son texte d'indication comme nom, répété en infobulle (RGAA 11.1.3) ;
  - jamais un exemple (« Ex. : … ») : ces champs-là sont nommés à la main (une trentaine, dont les menus
    déroulants et les champs de fichier).
- **`texteErreur(data, défaut)`** :
  - traduit en français l'erreur du Worker, quelle que soit sa forme (« Titre du signalement : au moins
    3 caractères ») ;
  - le nom du champ est celui affiché à l'écran ;
  - les champs concernés de la fenêtre ouverte sont marqués : bordure rouge, message dessous,
    `aria-invalid` et `aria-describedby`, curseur sur le premier ; tout s'efface dès qu'on corrige ;
  - il remplace les 23 `JSON.stringify(data.erreur)` et 11 `data.erreur || …`.
- `afficherToastMessage` accepte un objet d'erreur ; une erreur reste affichée 7 s.
- **`signalerChampInvalide(champ, message)`** pour les vérifications faites dans l'app (sondage sans
  2 choix, souvenir sans récit).
- **Pages publiques** (connexion, inscription, réinitialisation, jouer, vitrine) : noms des champs,
  `autocomplete` (email, given-name, family-name, current/new-password, one-time-code) et zones d'erreur
  en `role="alert"`. Profil : `autocomplete` sur prénom et nom.
- **Déclaration** : la ligne « champs sans étiquette » est retirée ; la ligne « erreurs » ne vaut plus
  que pour le formulaire de demande du site vitrine (lot 4).

### Vérification
Test dans Chrome sur la démo Bonvivre (habitants fictifs, front local, toute écriture bloquée), 14 points OK :
- les 32 champs de la page et les champs de 18 fenêtres (alerte, agenda, actu, chasse avec une étape,
  bulletin, coup de main, énigme, mur, photo, conseil, sondage, souvenir, badge, annuaire…) ont tous un nom ;
- l'erreur Zod est traduite, et le champ marqué, focalisé puis effacé à la correction ;
- les pages publiques sont nommées, avec le remplissage automatique.

Les 22 points des lots 0 et 1 restent OK.

### À retenir
- Erreur du Worker → toujours `texteErreur(data, 'message par défaut')`, jamais `JSON.stringify`.
- Vérification dans l'app → `signalerChampInvalide(champ, message)` plutôt qu'un `alert`.
- Nouveau champ : une `<label>` juste avant suffit (le filet fait le lien). Un champ sans étiquette visible
  prend `aria-label` et `title` identiques. Un exemple dans `placeholder` ne compte pas comme nom.

---

## 2026-12-15 — Accessibilité (RGAA) : déclaration et fondations (lots 0 et 1)

**Gravité :** importante (obligation légale : art. 47 de la loi du 11 février 2005, décret 2019-768. Les
communes doivent publier une déclaration d'accessibilité et afficher « Accessibilité : non conforme » tant
qu'aucun audit n'a été fait)
**Fichiers :** `frontend/accessibilite.html` (nouveau), `frontend/js/utils.js`, `frontend/js/navigation.js`,
`frontend/js/moderation.js`, `frontend/js/profil.js`, `frontend/js/config.js`, `frontend/css/base.css`,
`frontend/css/dashboard.css`, `frontend/index.html`, `frontend/functions/[[path]].js`, et la mention sur
connexion, rejoindre, accueil et jouer

### Symptôme
- Il n'y avait aucune déclaration d'accessibilité ni aucune mention de l'état de conformité.
- On ne pouvait pas utiliser l'app au clavier ni au lecteur d'écran :
  - aucun contour de focus visible (`outline: none` à plusieurs endroits) ;
  - les fenêtres n'étaient ni annoncées ni fermables avec Échap, et le focus s'en échappait ;
  - le changement d'onglet n'était pas annoncé ;
  - le lecteur d'écran lisait les messages éphémères (toasts) en silence, et les émojis décoratifs à voix haute.
- Le texte « roseau » (#8B7355) et certaines couleurs choisies par les mairies avaient un contraste
  inférieur à 4,5:1.

### Correction
- **Déclaration** : page `/accessibilite`, et `/<slug>/accessibilite` pour une commune.
  - Version « commune » : au nom de la mairie, avec son contact.
  - Version « site » : au nom de Léandre Sallé, EI.
  - Liste des non-conformités connues et voies de recours (Défenseur des droits).
  - Lien « Accessibilité : non conforme » en bas de l'accueil, dans Mon profil et sur les pages publiques.
  - Le téléphone de la mairie (texte libre, parfois sur plusieurs lignes) est affiché tel quel.
- **Clavier et lecteur d'écran** :
  - lien d'évitement « Aller au contenu » et `<main>` atteignable ;
  - contour de focus de 3 px ;
  - `aria-current="page"` sur l'onglet actif ;
  - titre de page « Onglet · Commune », et focus envoyé sur le titre de la section ouverte ;
  - fenêtres (formulaires, image agrandie, feuille « Plus ») en `role="dialog"` : nommées, focus à
    l'intérieur, Tab captif, Échap pour fermer, focus rendu au bouton d'origine ;
  - zones d'annonce (polie et urgente) pour les toasts ;
  - émojis décoratifs masqués automatiquement (`aria-hidden`), y compris dans le contenu chargé après coup ;
  - titres hiérarchisés : les bandeaux de section passent en h2.
- **Contrastes** :
  - roseau passé à #7D6750 (au moins 4,7:1 sur tous les fonds clairs ; le #856E52 de la maquette ne
    donnait que 4,3:1 sur fond teinté) ;
  - couleur de la commune foncée automatiquement par `couleurLisible()` jusqu'à 4,6:1, la mairie voyant
    un avis avec la teinte retenue (Réglages) ;
  - texte d'exemple (placeholders) à pleine opacité.

### Vérification
Test dans Chrome, sur la démo Bonvivre (habitants fictifs) avec le front local et toute écriture bloquée :
22 points vérifiés, tous OK (titre, focus, Tab captif, Échap, annonces, émojis, déclarations commune et site).
Le seul message d'erreur, « manifest.json 404 » sur Bonvivre, est voulu : les communes de démo en accès
libre n'ont pas de manifeste (`functions/[[path]].js`).

### À retenir
- Toute nouvelle fenêtre doit passer par `ouvrirModaleFormulaire` ou porter `role="dialog"`,
  `aria-modal="true"` et une méthode `fermerDialogue()` : Échap et Tab captif sont alors automatiques
  (`utils.js`).
- Message à faire entendre au lecteur d'écran : `annoncer(texte, urgent)`.
- Toute couleur de commune utilisée pour du texte passe par `couleurLisible()`.
- Lots suivants : 2 formulaires, 3 médias et jeux, 4 pages publiques, 5 filet axe-core, 6 audit interne.
  La mention ne passera à « partiellement conforme » qu'après l'audit.

---

## 2026-12-15 — « Mes données » des habitants incomplet (droit d'accès et de portabilité RGPD)

**Gravité :** importante (obligation légale : art. 15 et 20 du RGPD ; la politique de confidentialité
promettait un « export complet »)
**Fichiers :** `worker/src/lib/export-personnel.ts` (nouveau), `worker/src/auth.ts` (`GET /mes-donnees`),
`worker/test/export-personnel.test.ts`

### Symptôme
Le fichier « Télécharger mes données » (Mon profil) ne couvrait que 19 tables. Il manquait notamment les
messages de l'Entraide, le quiz, la question du jour, les commentaires et votes sur les lois, la Mémoire du
village, les « J'aime », les signalements, les décisions de modération et les acceptations des CGU. Les
actualités rédigées revenaient toujours vides (cherchées par `user_id` au lieu de `auteur_id`). Une table
supprimée (`votes_deliberation`) était encore interrogée. Chaque table en erreur revenait vide sans le dire.

### Cause
Export écrit en août, jamais tenu à jour au fil des modules ; aucun test ne le reliait aux migrations.

### Correction
- 57 tables, rangées en 6 thèmes avec une légende en clair. Colonnes reprises de l'export de commune
  (jamais `select=*`), sans celles qui désignent une autre personne (élu qui a répondu, validé, modéré).
- Entraide : seulement les messages envoyés. Parrainage : jamais le proche invité. Les jeux joués dans
  d'autres communes sont inclus, avec le nom du village.
- 8 sous-requêtes au lieu de 21 : une requête par thème, tables embarquées depuis le compte par leur clé
  étrangère (`table!colonne(…)`).
- Si un thème échoue, ses tables sont relues une à une, dans un budget. Ce qui reste illisible est nommé
  dans `incomplet`.
- `non_inclus` explique ce qui n'est pas remis, et pourquoi.

### Vérification
- 12 tests, 798 au total.
- Le test d'inventaire lit toutes les colonnes `REFERENCES users` des migrations : chacune est remise ou
  écartée avec sa raison.
- Les 7 requêtes et les 57 relectures de secours ont été validées sur la vraie base avec un identifiant
  qui ne correspond à aucun compte : zéro ligne lue.
- Contre-épreuve : une colonne inventée, un embarquement ambigu et une table inexistante sont bien refusés.

### À retenir
Toute nouvelle table reliée à un compte doit entrer dans `SOURCES`, sinon le test d'inventaire bloque le
déploiement.

---

## 2026-12-14 — Migration 110 jamais passée : export des données en 500, anonymisation des inactifs muette

**Gravité :** moyenne (aucun compte n'a encore 3 ans d'inactivité : personne n'a été affecté)
**Fichiers :** aucun (base de données) ; requête de contrôle `Claude outputs/controle-migrations.sql`

### Symptôme
Restitution des données d'une commune en 500. Le nouveau message d'erreur du bouton affichait :
« column users_1.avertissement_inactivite_le does not exist ».

### Cause
La migration 110 (comptes habitants inactifs, 2026-11-20) n'avait jamais été lancée sur la base. Depuis,
la purge nocturne des comptes inactifs (`purgerHabitantsInactifs`) échouait chaque nuit sans bruit, car
chaque tâche du cron est isolée.

### Correction
Migration 110 lancée par Léandre.

### Vérification
Comparaison de la structure de la base (description OpenAPI de PostgREST : tables et colonnes, aucune
donnée) avec les 137 migrations : 1 035 tables et colonnes attendues, aucune manquante. Export réussi.

### À retenir
Une migration oubliée ne se voit pas : le code qui en dépend échoue, et rien ne le signale. En cas de
doute, relancer la requête de contrôle des migrations, qui ne lit que la structure.

---

## 2026-12-14 — « Aujourd'hui » du backoffice : deux blocs en erreur 500 (limite de sous-requêtes)

**Gravité :** importante (suivi des communes et statistiques des emails invisibles ; reste du backoffice intact)
**Fichiers :** `worker/src/db.ts` (`supabaseSelectParIds`), `worker/src/backoffice/suivi-communes.ts`,
`worker/src/backoffice/facturation.ts` (`infosContratDpaPlusieurs`), `worker/src/backoffice/prospection.ts`,
`worker/src/lib/eveil-village.ts`, `worker/test/aujourdhui-sous-requetes.test.ts`

### Symptôme
Console du navigateur sur « Aujourd'hui » : `/api/backoffice/suivi/communes-suivies` et
`/api/backoffice/prospection/stats-variantes` en 500.

### Cause (probable : journaux Cloudflare non consultés)
La limite de 50 sous-requêtes par appel du Worker, déjà rencontrée avec l'export du 2026-10-26 :
- **Suivi des communes** : la liste de démarrage était calculée commune par commune. Cela coûtait
  7 requêtes par commune gratuite et 16 par fondatrice (dont 6 pour le contrat DPA). Le seuil saute
  dès quelques communes, et les habitants inscrits partout en France depuis novembre en ajoutent.
- **Statistiques des variantes** : relecture complète, par pages de 1000, des ~14 000 comptes génériques
  et des prospects activés de la prospection d'août.
- Même défaut latent dans « Mairie à présenter » : une requête par village, jusqu'à 100 villages.
  Il ne cassait pas encore.

Le test reproduit le dépassement : 20 communes avec l'ancienne boucle = plus de 50 requêtes.

### Correction
- Les données de toutes les communes sont lues d'un coup, en un nombre fixe de requêtes : un filtre
  `commune_id=in.(…)` par lot de 100, avec `supabaseSelectParIds`.
- Les règles sont partagées entre la fiche (une commune) et la liste (toutes) : `construireDemarrage` et
  `construireInfosDpa`, sans aucun changement de règle.
- Variantes : on ne lit plus que les comptes mairie réellement connectés (filtre côté serveur), puis
  les prospects de ces seules communes.
- La route « Anomalies » profite aussi du contrat DPA groupé.

### Vérification
Nouveau test : le calcul groupé donne exactement le même résultat que commune par commune (liste de
démarrage, contrat DPA, habitants), et le nombre de requêtes reste fixe, à 16 au plus pour 20 communes.
Le test confirme que l'ancienne boucle dépassait 50 requêtes. 785 tests verts. Le résultat en
production n'a pas été vérifié depuis ce poste : il le sera à la prochaine ouverture d'« Aujourd'hui ».

### À retenir
Jamais de requête Supabase dans une boucle sur des communes : lire toutes les lignes d'un coup avec
`supabaseSelectParIds`, puis compter en mémoire. L'offre gratuite Cloudflare plafonne à 50 sous-requêtes
par appel, et une liste de communes ne fait que grandir.

---

## 2026-12-14 — L'export des données d'une commune oubliait 22 tables

**Gravité :** importante (engagement contractuel : convention art. 5, DPA art. 15.1), sans incident connu
**Fichiers :** `worker/src/backoffice/export-commune.ts`, `worker/src/lib/zip.ts`,
`worker/test/export-commune.test.ts`, `frontend/backoffice/vues/fiche/commune-rgpd.html`

### Symptôme
Repéré en relisant le cadrage API : la restitution des données d'une commune (fiche commune → Dossier →
Vie privée) ne contenait ni les décisions de modération, ni les responsables de fiches d'annuaire, ni la
question du jour, le quiz, les parrainages, les badges de parcours, etc. Elle ne citait pas non plus ces
tables parmi les données « non incluses ».

### Cause
L'inventaire des tables portant `commune_id` datait du 2026-10-26. Les migrations 093 à 135 ont ajouté 22 tables
(et des colonnes à des tables déjà exportées) sans que la liste soit mise à jour : rien ne le vérifiait.

### Correction
- 11 tables ajoutées à l'export et les nouvelles colonnes reprises (statut des publications, objets
  perdus/trouvés, suspensions du Mur, etc.).
- Les 11 autres sont nommées dans « non inclus » avec leur raison : secrets, données commerciales,
  copies de sources publiques, et **conversations privées de l'Entraide, jamais remises à la mairie**.
- Parrainages exportés sans l'identité ni la commune du proche invité (exception de la règle 2).
- Nouveau format « Dossier pour tableur » (ZIP) : un CSV par table, un LISEZ-MOI en français et le JSON
  complet. Les cellules commençant par `= + - @` sont neutralisées (injection de formule Excel).

### Vérification
Test d'inventaire : il lit `db/migrations` et échoue si une table avec `commune_id` n'est ni exportée ni
exclue. Tests du ZIP (lecture de l'archive, CRC, contenu) et des deux exclusions. ZIP de contrôle ouvert
par l'Explorateur Windows, accents corrects. Filet du backoffice : 38 écrans sans erreur.

### À retenir
Toute nouvelle table liée à une commune doit être ajoutée à `TABLES` ou à `NON_INCLUS` de
`export-commune.ts`. Le test le rappelle désormais en bloquant le déploiement.

---

## 2026-12-14 — Le déploiement du Worker était bloqué par un test périmé

**Gravité :** importante (tout déploiement du Worker bloqué à partir du 2026-12-14, aucun en production touché)
**Fichiers :** `worker/test/agenda-tourisme.test.ts`

### Symptôme
`npm test` : 2 échecs dans `agenda-tourisme.test.ts` (« expected [] to have a length of 1 »). Le déploiement
du Worker lance les tests et s'arrête au premier échec.

### Cause
L'API DATAtourisme simulée renvoyait un marché de Noël daté en dur du 12 au 13 décembre 2026. Les tests
d'appel utilisent la vraie date du jour : à partir du 14, l'événement est filtré comme terminé.

### Correction
L'API simulée renvoie le même événement, mais toujours daté de dans 10 jours.

### Vérification
Échec reproduit sans le correctif ; 92 fichiers de test et 779 tests verts avec.

### À retenir
Un test qui passe par la date du jour ne doit jamais s'appuyer sur une date écrite en dur : la calculer à
partir d'aujourd'hui.

---

## 2026-12-07 — L'accueil de l'app restait vide pour tout le monde (nom déclaré deux fois)

**Gravité :** critique (l'app ne démarrait plus, toutes communes, entre le déploiement 052e870 et ce correctif)
**Fichiers :** `frontend/js/chasse-tresor.js`, `frontend/index.html` (`?v=`), `frontend/sw.js` (`CACHE_NAME`)

### Symptôme
Accueil figé : titres « En un coup d'œil » et « À la une » affichés, mais ni bonjour, ni date, ni
« Chargement… ». Léandre l'a remarqué juste après avoir publié un « Le saviez-vous ? » depuis le backoffice :
pure coïncidence, l'annonce n'y était pour rien.

### Cause
La refonte de l'Explorer a ajouté `const pluriel = …` en tête de `chasse-tresor.js`, alors que `dashboard.js`
(chargé avant) déclare déjà `const pluriel` au niveau global. Deux `const` du même nom entre scripts classiques
= le navigateur refuse TOUT le second fichier (« Identifier 'pluriel' has already been declared »). Ensuite,
`initApp` (navigation.js) construit sa liste d'étapes avec `initFormulaireChasse`, devenu inexistant : erreur
avant `activerOnglet('accueil')`, donc l'accueil ne se charge jamais. L'aperçu de l'Explorer avait été vérifié
dans un banc de test qui ne chargeait pas `dashboard.js` : le doublon n'y apparaissait pas.

### Correction
Suppression du doublon dans `chasse-tresor.js` (la fonction de `dashboard.js` est identique), `?v=` de
`chasse-tresor.js` et `CACHE_NAME` passés à `20261207-2`.

### Vérification
App entière rejouée dans Chrome sans écran (index.html complet, API simulée, l'annonce exacte) : erreur
reproduite avant, bonjour + annonce affichés après. Recherche des noms déclarés deux fois au niveau global
dans tous les scripts chargés par index.html : plus aucun.

### À retenir
Tous les `frontend/js/*.js` partagent le même espace de noms global. Avant d'ajouter une fonction ou une
constante au niveau d'un fichier, vérifier que le nom n'existe pas déjà ailleurs, et tester une retouche
dans l'app complète (tous les scripts de index.html), pas dans un banc qui n'en charge qu'une partie.

---

## 2026-12-07 — Explorer : les boutons de la carte d'une balade passaient au-dessus de la barre du bas

**Gravité :** faible (gêne visuelle, boutons de la carte cliquables à travers la barre de navigation)
**Fichiers :** `frontend/css/dashboard.css`

### Symptôme
En faisant défiler l'écran d'une balade, les boutons 📍 et ⛶ de la carte restaient visibles par-dessus la barre
d'onglets du bas (repéré sur la capture d'écran envoyée par Léandre).

### Cause
`.boutons-carte-balade` a un `z-index: 500` (pour passer devant la carte Leaflet), mais son cadre
`.cadre-carte-balade` ne créait pas de contexte d'empilement : le 500 était donc comparé directement au
`z-index: 100` de la barre du bas.

### Correction
`isolation: isolate` sur `.cadre-carte-balade` (même solution que `.leaflet-container`, voir le commentaire
« isolation » plus haut dans `dashboard.css`). Le mode plein écran garde son `z-index: 2000`.

### Vérification
Rendu headless (390 px, API simulée, données fictives) : la barre du bas recouvre bien la carte et ses boutons.

### À retenir
Tout bouton posé en `position: absolute` avec un `z-index` élevé au-dessus d'une carte doit être dans un parent
`isolation: isolate`, sinon il passe devant la barre du bas et les fenêtres.

---

## 2026-12-03 — Fiche commune (backoffice) : payer une prestation ponctuelle faisait sauter un an d'abonnement

**Gravité :** élevée (échéance d'abonnement faussée d'un an, sans signal) — repéré lors de la revue de la fiche commune
**Fichiers :** `worker/src/backoffice/facturation.ts`, `frontend/backoffice/js/espaces/dossier.js`, `vues/fiche/commune-dossier.html`

### Symptôme
Aucun constaté en production, mais : passer à « payée » N'IMPORTE QUELLE facture d'une commune (option patrimoine,
prestation) avançait sa prochaine échéance d'abonnement de 12 mois ; le bloc « 💶 Abonnement » prenait aussi cette
facture pour celle de l'abonnement.

### Cause
`PATCH /factures/:id` avançait l'échéance dès qu'une facture avait une commune, en retombant sur 12 mois par défaut ;
le formulaire de devis de la fiche envoyait en plus toujours une durée d'engagement de 12 mois.

### Correction
Seule une facture d'abonnement (durée d'engagement renseignée) avance l'échéance au paiement, ou la recule par un
avoir. Les devis « Autres devis et factures » de la fiche partent sans durée d'engagement ; le bloc Abonnement ne
suit que les factures d'abonnement ; chaque ligne indique « 💶 abonnement » ou « prestation ponctuelle ».
Revue de la fiche dans le même commit : statut Suspendue/Résiliée confirmé (l'app fermait à tous les habitants sur un
clic), forfait en menu validé par le serveur, email de présentation Resend retiré (brouillons Outlook), chargement
en parallèle sans mélange entre deux fiches.

### Vérification
`worker/test/avoirs.test.ts` (prestation ponctuelle payée puis annulée : échéance intacte), `forfait-commune.test.ts`,
filet du backoffice (38 écrans).

### À retenir
Les factures d'abonnement émises avant ce correctif portent bien une durée (12 mois) : aucun changement pour elles.

---

## 2026-12-03 — Actus : impossible de cocher un 2e choix dans un sondage, la carte se refermait

**Gravité :** moyenne (votes perdus ou faussés, pas de fuite de données)
**Fichiers :** `worker/src/routes/actus.ts` (POST `/:id/vote`), `frontend/js/articles.js`, `frontend/js/utils.js`

### Symptôme
Dans une actu avec un sondage à plusieurs réponses, toucher un 2e choix ne l'enregistrait pas et refermait la
carte de l'actu (signalé par Léandre).

### Cause
Deux défauts cumulés :
1. L'app envoie la liste COMPLÈTE des choix cochés, mais le serveur se contentait de les AJOUTER : au 2e choix,
   le 1er était réinséré, refusé par la contrainte UNIQUE (déjà voté), et tout l'envoi échouait. Sur un sondage
   à réponse unique, changer d'avis ajoutait au contraire un 2e vote (deux réponses au lieu d'une). Le serveur
   acceptait aussi l'identifiant d'un choix d'un autre sondage et ignorait la date de clôture.
2. Après chaque vote, l'app rechargeait toute la liste des actus : la carte repartait repliée.

### Correction
- Serveur : le vote REMPLACE les votes précédents de la personne (comme au Thermomètre), refuse un choix
  étranger au sondage et un sondage clôturé, et renvoie les résultats à jour.
- App : le sondage est remplacé sur place avec ces résultats (la carte reste ouverte) ; un seul envoi à la fois
  (un 2e toucher rapide partait avec des choix périmés) ; message d'erreur si le vote échoue.

### Vérification
`worker/test/vote-sondage-actu.test.ts` (5 tests) : 4 en échec sur l'ancienne version, tous verts sur la nouvelle.

### À retenir
Les votes multi-choix déjà faussés avant ce correctif (doubles réponses sur un sondage à réponse unique) restent
en base ; ils se corrigent d'eux-mêmes au prochain vote de la personne.

---

## 2026-12-02 — Backoffice : « ← Retour à la commune » menait à un écran vide

**Gravité :** faible (navigation, aucune donnée touchée)
**Fichiers :** `frontend/backoffice/vues/utilisateurs-commune.html`

### Symptôme
Depuis la liste des utilisateurs d'une commune, le lien « ← Retour à la commune » affichait une page vide.

### Cause
Il renvoyait vers la vue `fiche`, renommée `fiche_unifiee` lors de l'unification de la fiche commune/prospect :
plus aucun écran ne correspondait à `fiche`.

### Correction
Le lien rouvre la fiche (`fiche_unifiee`), directement sur l'onglet Utilisateurs.

### Vérification
Nouvel écran du filet `outils/verifier-backoffice/verifier.cjs` : il clique sur le lien et exige la vue
`fiche_unifiee` (option « vue attendue » ajoutée au filet) — en échec sur l'ancienne version, vert sur la nouvelle.

### À retenir
Après un renommage de vue, chercher toutes les affectations `vue = '…'` ; le filet sait maintenant vérifier
la vue obtenue après un clic.

---

## 2026-12-02 — Backoffice : message de signature affiché au mauvais endroit (Réglages)

**Gravité :** faible (message trompeur, aucune donnée touchée)
**Fichiers :** `frontend/backoffice/js/espaces/reglages.js`, `frontend/backoffice/index.html`

### Symptôme
Dans Réglages, le message de la photo de signature des emails (« Photo enregistrée. ») pouvait
s'afficher aussi sous la signature manuscrite du Prestataire, et inversement (« Signature
enregistrée : elle apparaîtra sur les conventions… » sous la photo des emails).

### Cause
Les deux blocs partageaient la même propriété `signatureMsg`, déclarée deux fois dans l'objet Alpine
de `app.js` (la seconde déclaration écrasait silencieusement la première).

### Correction
La signature du Prestataire a son propre message, `signaturePrestataireMsg`. Découvert en découpant
le backoffice par espace (même jour) : `app.js` → cœur + `js/espaces/*.js`.

### Vérification
`node outils/verifier-backoffice/verifier.cjs` : 21 écrans sans erreur, et contrôle « aucune
propriété définie deux fois » ajouté au filet ; comparaison membre par membre de l'objet avant/après
découpage : seuls changent ce message, ses deux fonctions et `libelleTranche` (jamais appelée, retirée).

### À retenir
Un objet littéral JavaScript accepte deux fois la même clé sans erreur : le filet du backoffice
refuse désormais tout doublon entre `app.js` et `js/espaces/*.js`.

---

## 2026-11-30 — Démo Bonvivre cassée pour une personne connectée à sa commune

**Gravité :** moyenne (démo de la page d'accueil et démonstration en rendez-vous)
**Fichiers :** `worker/src/auth.ts`, `worker/src/middleware/tenant.ts`, `frontend/js/api.js`

### Symptôme
Connecté à Eaucourt, les téléphones de démo de la page d'accueil n'affichaient pas Bonvivre (ou
renvoyaient vers sa propre commune). Impossible de montrer Bonvivre sur son téléphone en rendez-vous
sans se déconnecter.

### Cause
Les cookies de session valent pour tout le site (`path=/`) : la session d'Eaucourt était envoyée à
Bonvivre, le serveur répondait 403 « pas votre commune », et l'appli n'ouvrait jamais de session de
démo (elle ne le fait que sur un 401).

### Correction
- Sur une commune de démo (`acces_libre`), les cookies de session sont posés sur `/api/<slug>` :
  le navigateur envoie ce cookie plus précis en premier, Hono garde le premier, la vraie session
  reste intacte ailleurs.
- `/refresh` sur une commune de démo ne renouvelle ni ne révoque la session d'une autre commune
  (401 sans toucher aux cookies) ; `/logout` n'efface que les cookies de la démo.
- `api.js` : sur un 403 « pas votre commune », tentative `entrer-demo` (refusée hors démo → 403
  rendu tel quel, plus de nouvelle tentative).

### Vérification
`worker/test/demo-session-separee.test.ts` (5 tests). En réel : ouvrir plateforme-agora.fr en étant
connecté à sa commune.

### À retenir
Toute session « de passage » doit avoir des cookies limités à son périmètre, jamais `path=/`.

---

## 2026-11-29 — Notifications : rien n'arrive sur le téléphone, et aucune alerte aux habitants

**Gravité :** haute (une alerte de la mairie, ex. coupure d'eau, n'atteignait personne)
**Fichiers :** `worker/src/lib/push.ts`, `worker/src/routes/push.ts`, `worker/src/routes/alertes.ts`,
`frontend/js/notifications.js`, `frontend/js/alertes.js`

### Symptôme
Léandre ne recevait plus de notifications sur son téléphone, et aucune alerte n'arrivait en
notification aux habitants.

### Cause
1. Une alerte créée (même par la mairie) ne prévenait que les gestionnaires abonnés aux
   signalements : les habitants n'en recevaient jamais, contrairement à ce que promet le site.
2. Trois échecs silencieux : un abonnement effacé côté serveur (déclaré expiré, changement de
   compte) n'était jamais renvoyé alors que l'appli affichait « activées » ; l'enregistrement
   à l'activation n'était pas vérifié ; un refus du service de notification autre que 404/410
   (ex. 403 clé VAPID) ne laissait aucune trace.

### Correction
- Case « 📢 Prévenir tous les habitants » (gestionnaires seulement) dans le formulaire d'alerte ;
  envoi aux habitants ayant la préférence `notif_vigilance`, renommée « Alertes de la mairie et
  vigilance météo » (pas de migration).
- Abonnement renvoyé au serveur à chaque ouverture de l'appli si la permission est accordée.
- Activation : erreur affichée si le serveur refuse l'abonnement.
- Refus du service de notification tracés dans les journaux du Worker (code + domaine, jamais
  l'adresse d'abonnement) ; `envoyerNotificationAUtilisateurs` renvoie un bilan.
- Bouton « 🔔 Envoyer une notification de test » (Mon profil) : `POST /push/test` dit si
  l'appareil est abonné, si l'envoi a été refusé (code) ou s'il est parti.

### Vérification
`worker/test/alertes-notifications.test.ts` (5 tests) : destinataires de l'alerte de la mairie,
habitant qui ne peut pas prévenir tout le village, bilan de `/push/test`. Diagnostic réel du
téléphone de Léandre à faire avec le bouton de test (aucun accès aux abonnements en production).

### À retenir
Un envoi de notification ne doit jamais échouer en silence : toujours tracer le code de refus.

---

## 2026-11-27 — Mur des voisins : la réponse en cours se ferme toute seule

**Gravité :** moyenne (texte perdu en écrivant un commentaire)
**Fichiers :** `frontend/js/mur.js`

### Symptôme
En écrivant un commentaire sous un message du mur, la zone de réponse se refermait au bout de
quelques mots et le texte tapé disparaissait.

### Cause
Le mur se recharge tout seul toutes les 30 secondes (`setInterval(chargerMur, 30_000)`) pour
afficher les nouveaux messages. `chargerMur()` vidait la liste et la redessinait entièrement :
zones de commentaires refermées, champs recréés vides. Même effet juste après l'envoi d'un
commentaire (la discussion se refermait).

### Correction
- Le rechargement automatique est sauté quand un champ de commentaire a le curseur ou contient
  du texte, et quand l'appli est en arrière-plan.
- Tout rechargement remet ce que l'habitant avait sous les yeux : discussions ouvertes,
  brouillons, curseur dans le champ (`lireEtatMur` / `restaurerEtatMur`).

### Vérification
Chrome headless, fausse API : rechargement automatique pendant l'écriture → aucune requête, zone
ouverte, texte intact ; rechargement forcé → zone ouverte, texte et curseur conservés ;
rechargement sans écriture en cours → discussion toujours ouverte.

### À retenir
Toute liste rechargée périodiquement qui contient un champ de saisie doit soit sauter le
rechargement pendant la saisie, soit restaurer l'état (ouvert, brouillon, curseur).

---

## 2026-11-26 — Backoffice : « 📘 Plaquette » ouvre l'accueil du backoffice au lieu de la plaquette

**Gravité :** moyenne (la plaquette jointe en PDF aux brouillons Outlook était aussi un écran du backoffice)
**Fichiers :** `frontend/functions/[[path]].js`

### Symptôme
Le bouton « 📘 Plaquette » (fiche d'une commune, onglet Échanges) ouvrait un écran du backoffice,
pas la plaquette personnalisée de la commune.

### Cause
La Pages Function ne sert que les pages du backoffice d'une liste fermée ; `plaquette` n'y avait
jamais été ajoutée lors de la création de `frontend/backoffice/plaquette.html` (2026-11-23).
`/backoffice/plaquette?…` retombait donc sur `index.html`. Le navigateur Cloudflare qui fabrique
le PDF joint (`worker/src/backoffice/documents-pdf.ts`) utilisant la même adresse, le PDF était
faux lui aussi.

### Correction
`plaquette` ajoutée à la liste, avec un commentaire qui rappelle d'y inscrire toute nouvelle page.

### Vérification
Après déploiement : ouvrir « 📘 Plaquette » depuis la fiche d'une commune, et préparer un brouillon
Outlook avec la plaquette jointe.

### À retenir
Nouvelle page `frontend/backoffice/<nom>.html` = l'ajouter à la liste de `frontend/functions/[[path]].js`.

---

## 2026-11-26 — Appli : la page du dessous défile quand on glisse le doigt sur une fenêtre

**Gravité :** faible (gêne visuelle, aucune donnée perdue)
**Fichiers :** `frontend/js/utils.js`, `frontend/css/dashboard.css`

### Symptôme
Sur Android, dans Annuaire → « Créer ma fiche », glisser le doigt sur la fenêtre faisait défiler
la page de l'annuaire derrière elle.

### Cause
Quand le formulaire tient entièrement dans l'écran, la fenêtre n'a rien à faire défiler : le
navigateur transmet alors le geste à la page du dessous (« scroll chaining »).

### Correction
Tant qu'une fenêtre est ouverte, `html.modale-ouverte` bloque le défilement de la page
(`majVerrouDefilementModale()`, appelée à l'ouverture, à la fermeture et au bouton retour), et
`overscroll-behavior: contain` sur la fenêtre. Vaut pour toutes les fenêtres de l'appli.

### Vérification
Chrome headless en mode mobile, page de 5 000 px : fenêtre ouverte, défilement de la page = 0 ;
fenêtre fermée, la page défile de nouveau.

### À retenir
Toute nouvelle fenêtre doit passer par `ouvrirModaleFormulaire()` / `fermerModaleFormulaire()`,
sinon le verrou n'est ni posé ni levé.

---

## 2026-11-26 — Backoffice : le code de double authentification arrive deux fois

**Gravité :** faible (deux emails au lieu d'un ; le premier code devenait invalide)
**Fichiers :** `frontend/backoffice/connexion.html`, `frontend/backoffice/index.html`

### Symptôme
En se reconnectant au backoffice le matin (session encore valide, code du jour expiré),
Léandre recevait deux emails de code.

### Cause
Les deux pages déclaraient `x-data="…()" x-init="init()"` alors que l'objet a déjà une méthode
`init()`. Alpine 3 appelle **automatiquement** la méthode `init()` : avec `x-init="init()"` en
plus, elle tournait deux fois. Sur la page de connexion ouverte avec `?code=1`, chaque passage
appelle `/auth/demander-code` → deux codes envoyés. Sur la page principale, toutes les données
étaient chargées deux fois à chaque ouverture (plus lent, sans erreur visible).

### Correction
`x-init="init()"` retiré des deux pages : Alpine appelle `init()` une seule fois.

### Vérification
Page de connexion ouverte dans Chrome (local, API simulée) avec `?code=1` : 2 demandes de code
avant le correctif, 1 après.

### À retenir
Avec Alpine 3, une méthode nommée `init()` dans `x-data` se lance seule : ne jamais ajouter
`x-init="init()"` en plus.

---

## 2026-11-22 — QR des présences citoyennes : « Non authentifié » puis s'affiche finalement

**Gravité :** moyenne (organisateur bloqué sur place au moment de faire scanner)
**Fichiers :** `frontend/js/utils.js` (`ouvrirQrPleinEcran`), `frontend/js/agenda.js`,
`frontend/js/chasse-tresor.js`, `frontend/css/dashboard.css` (+ lien `.ics` iPhone dans `agenda.js`)

### Symptôme
Le 2026-11-21, « Voir le QR à afficher sur place » renvoyait une erreur, puis la page a fini
par s'afficher après quelques essais.

### Cause
Le bouton était un lien direct `target="_blank"` vers `/api/.../qr-page`. Le jeton d'accès ne
dure que 15 min ; seul `appelApi` sait le renouveler (POST /auth/refresh). Un lien direct
ne le fait pas : appli inactive depuis plus de 15 min → 401 brut. Une fois l'appli réutilisée
(jeton renouvelé), le lien marchait. Sur iPhone en appli installée, le nouvel onglet s'ouvre
en plus dans Safari, sans la session de l'appli. Même défaut sur les QR d'étapes de chasse.

### Correction
QR ouvert DANS l'appli via `appelApi` (session renouvelée si besoin), en plein écran fond
blanc, avec Imprimer (iframe invisible) et Fermer, écran maintenu allumé (Wake Lock si dispo).
Tout bouton `data-qr-page="/<slug>/.../qr-page"` l'utilise (délégation globale).
Même défaut corrigé sur « Ajouter à mon calendrier » (iPhone, lien `.ics` protégé) : session
renouvelée via `appelApi` avant d’ouvrir le fichier.

### Vérification
50 QR générés par `qrcode.ts` décodés à 100 % par jsQR (le décodeur de l'appli) ; rendu
plein écran contrôlé en capture Chrome headless.

### À retenir
Jamais de lien direct (`<a href>` / nouvel onglet) vers une route API protégée par JWT : passer
par `appelApi`, sinon ça casse dès que le jeton de 15 min a expiré.

---

## 2026-11-19 — Contrat de protection des données : base située à Francfort au lieu de Paris

**Gravité :** faible (texte légal inexact, aucune donnée concernée)
**Fichiers :** `worker/src/backoffice/contrat-dpa.ts`, `docs/dpa-contrat-sous-traitance.md`

### Symptôme
En préparant le mémo d'appel, deux versions se contredisaient : Claude desktop disait « Paris »,
le DPA disait « Francfort, Allemagne » (article 8.1, annexe 2, tableau des sous-traitants).

### Cause
Région Supabase écrite de mémoire à la rédaction du DPA, jamais revérifiée.

### Correction
Léandre a confirmé la région dans Supabase : West EU (Paris). Les 3 mentions sont passées à
« France, Paris » dans le modèle du contrat et dans sa version de référence.

### Vérification
Plus aucune occurrence de « Francfort » dans le code ni dans les docs ; 497 tests verts.

### À retenir
Les contrats déjà signés et figés (empreinte SHA-256) gardent leur texte d'origine : seuls les
prochains contrats portent « Paris ». Toute localisation citée dans un texte légal se vérifie
dans la console de l'hébergeur, jamais de mémoire.

---

## 2026-11-19 — Vigilances : les espaces créés par la prospection n'en recevaient jamais

**Gravité :** moyenne (4 communes avec des abonnés aux notifications privées d'alertes, dont
Canenx-et-Réaut et Motteville le jour même, sous vigilance orange pluie-inondation)
**Fichiers :** `worker/src/backoffice/prospection.ts`, `worker/test/prospection-activation.test.ts`,
`worker/test/vigilance-notifications.test.ts`

### Symptôme
Constaté en vérifiant que les notifications de vigilance arrivent bien : 13 942 communes sans
département ni coordonnées, dont des communes réellement utilisées (abonnés aux notifications).
La synchro Météo-France (`lib/vigilance-meteofrance.ts`) ne traite que les communes qui ont un
département : ni bandeau, ni notification. La météo y retombait aussi sur une position par défaut.

### Cause
`activerCommuneGratuite` (espace gratuit préparé à l'envoi d'une présentation) recopiait les
coordonnées du prospect, nulles à l'époque (août-octobre), mais jamais son département. Le filet
de la synchro déduit le département depuis les coordonnées : sans coordonnées, il ne sert à rien.
L'inscription libre (`routes/decouverte.ts`, depuis le 06/11) recopiait déjà le département.

### Correction
Code : le département du prospect est recopié à la création (et lu dans les 4 requêtes qui
chargent le prospect). Données : département + coordonnées recopiés depuis la fiche prospect,
**uniquement pour les 48 communes ayant un compte réellement utilisé** (compte non provisionné,
déjà connecté, ou abonné aux notifications) — choix de Léandre. Les 13 889 autres sont restées
sans département (écrites puis remises à vide le même jour). Listes :
`Claude outputs/sauvegardes/communes-departement-avant-2026-11-19.json` (13 937, valeurs avant
/ après) et `communes-departement-gardees-2026-11-19.json` (48 gardées).

### Vérification
Nouveaux tests : envoi aux seuls abonnés du département avec le texte exact du téléphone, une
seule notification par vigilance, rien en jaune, commune sans département ignorée ; département
recopié à l'activation (le test échoue sans la correction). Suite complète verte (490 tests).
Base : 13 894 communes sans département après l'opération (attendu), aucune alerte parasite.

### À retenir
Une commune sans département est invisible pour la vigilance. Les espaces de prospection
restés vides sont complétés au premier vrai usage : inscription, connexion ou lien de connexion
appellent `completerLocalisationCommune` (`lib/localisation-commune.ts`) en arrière-plan, qui
recopie la fiche prospect sans jamais écraser un département existant.

---

## 2026-11-16 — Démo Bonvivre : les inscriptions y étaient possibles

**Gravité :** faible (préventif : aucune inscription par erreur constatée)
**Fichiers :** `worker/src/auth.ts`, `frontend/connexion.html`, `frontend/js/notifications.js`,
`worker/test/demo-inscription.test.ts`

### Symptôme
Léandre craignait que des visiteurs se soient inscrits sur Bonvivre, la commune de
démonstration (`acces_libre`). Vérification faite, ce n'était pas le cas : la liste ne
contient que les habitants fictifs `@habitants.bonvivre.demo`, le compte visiteur partagé, le
superadmin et la mairie de Tourly (compte connu). Mais rien ne l'empêchait.

### Cause
`POST /:slug/auth/register` ne vérifiait pas `acces_libre`. Dans la démo, « Se déconnecter »
(Mon profil) mène à `connexion.html` → « Créer un compte » ; la rubrique « Installer
l'application » restait aussi proposée, de quoi prendre Bonvivre pour l'appli de son village.

### Correction
Serveur : inscription refusée (403) sur toute commune `acces_libre`, avec un lien vers
`/rejoindre.html`, affiché cliquable par `connexion.html`. Démo : rubrique « Installer
l'application » retirée, lien « Trouver ma commune → » dans le
bandeau de démonstration.
**Complément 2026-11-17 (« vitrine »)** : le manifest de toute commune `acces_libre` répond 404
(`functions/[[path]].js`) → Chrome/Android ne propose plus d'installer l'appli ; `connexion.html`
y masque « Créer un compte » (connexion conservée pour le staff). « Se déconnecter », retiré par
erreur le 16 (Léandre ne pouvait plus quitter le compte visiteur), est remis.
Limite connue : sur iPhone, « Sur l'écran d'accueil » de Safari ne peut pas être empêché (simple
raccourci vers la page, qui reste une vitrine).

### Vérification
`worker/test/demo-inscription.test.ts` (refus + aucun compte créé ; commune normale non
bloquée) ; suite complète verte (451 tests).

### À retenir
Toute commune `acces_libre` est une vitrine : jamais de vrai compte. L'inscription ne stocke
aucune donnée de localisation : on ne peut pas déduire la vraie commune d'un compte mal placé.

## 2026-11-15 — Parcours : les sauts de ligne de la fiche Découverte disparaissaient

**Gravité :** faible (lisibilité)
**Fichiers :** `frontend/js/chasse-tresor.js`, `frontend/css/dashboard.css`

### Symptôme
Signalé par Léandre (capture sur téléphone) : à la validation d'une étape, le texte de la fiche
« Découverte » s'affiche d'un seul bloc, alors que des lignes avaient été sautées à la création.

### Cause
Le texte (enregistré tel quel, sauts de ligne compris) était inséré dans un simple `<p>` : le
HTML ignore les retours à la ligne. Même défaut sur la description du parcours.

### Correction
Classe `.texte-multiligne` (`white-space: pre-line`) sur le texte de la découverte, la
description du parcours et celle du brouillon.

### Vérification
Code relu ; serveur vérifié (Zod garde la chaîne brute, aucun nettoyage des `
`). À confirmer
sur téléphone après déploiement.

### À retenir
Tout texte saisi dans un `<textarea>` et réaffiché hors de l'éditeur riche doit porter
`.texte-multiligne`.

## 2026-11-14 — iPhone : accueil vide au démarrage, photos de profil, notifications

**Gravité :** haute (accueil vide pour tout iPhone dont l'appli installée n'a pas les notifications)
**Fichiers :** `frontend/js/notifications.js`, `frontend/js/navigation.js`, `frontend/js/profil.js`

### Symptôme
Signalé par Léandre sur iPhone :
- à l'ouverture de l'appli installée, l'accueil est vide jusqu'au premier appui sur un onglet ;
- le 📷 du profil n'ouvre pas le choix de photo ;
- le menu « Mon nom sur mes publications » ne se déroule pas ;
- « Activer les notifications » affiche une erreur.

### Cause
`initOnboardingPwa` testait `Notification?.permission`. Sur un iPhone où l'appli installée
n'a pas les notifications web (iOS < 16.4), `Notification` n'existe pas du tout : le `?.` ne
protège pas d'une variable inexistante, d'où une ReferenceError. Elle interrompait `initApp()`
avant `activerOnglet('accueil')`, et toutes les étapes suivantes. Reproduit dans WebKit
(Playwright, iPhone 13, appli « installée » sans `Notification`). Le 📷 passait par
`input.click()` sur un champ `hidden`, réputé ignoré par l'appli installée sur iPhone.

### Correction
- `typeof Notification !== 'undefined'` à la place de `Notification?.`.
- `initApp()` : chaque étape dans un try/catch, `initServiceWorker()` lancé sans être attendu,
  l'accueil s'ouvre quoi qu'il arrive.
- Profil : 📷 devenus des `<label for>` (geste natif), champs fichier invisibles mais pas `display:none`.
- Notifications : sur iPhone installé sans support, message « iOS 16.4 ou plus récent » au
  lieu de « non supportées ».

### Vérification
Même simulation WebKit : plus d'erreur, accueil chargé, sélecteur de photo ouvert, menu visible,
message iOS affiché. À confirmer sur le vrai iPhone de Léandre (le menu déroulant n'a pas pu
être reproduit en simulation).

### À retenir
Jamais `Notification?.`, `PushManager?.` ou toute API absente sur certains navigateurs sans
`typeof`. Le démarrage de l'appli ne doit jamais dépendre d'une seule étape.

---

## 2026-11-14 — Conseil : comptes rendus inconsultables (erreur 401)

**Gravité :** moyenne (documents publics officiels inaccessibles aux habitants)
**Fichiers :** `worker/src/backoffice/administration.ts` (`TABLES_URLS_R2`)

### Symptôme
Signalé par Léandre : certains comptes rendus de l'onglet Conseil renvoient une erreur 401 à
l'ouverture.

### Cause
L'URL du fichier (`articles.fichier_pv_url`) est figée à l'upload. Les comptes rendus envoyés
entre le 30 juillet et le 27 août 2026 pointent encore vers l'ancienne adresse `.r2.dev`,
désactivée après la migration de bucket du 2026-10-10. Le script de rattrapage
`reparer-anciennes-urls-r2` ne listait pas cette colonne : elle avait échappé aux deux
recensements (10/10 et 12/10).

### Correction
`{ table: 'articles', colonnes: ['fichier_pv_url'] }` ajouté à `TABLES_URLS_R2`, puis exécution
de `GET compter-anciennes-urls-r2` → `POST reparer-anciennes-urls-r2` → recomptage à 0.

### Vérification
Ouvrir un compte rendu qui était cassé après la réparation.

### À retenir
Toute colonne qui stocke une URL R2 doit figurer dans `TABLES_URLS_R2`. Pour les recenser, il
faut chercher toutes les colonnes `*_url` écrites après un `uploaderFichier()`, pas seulement
les fichiers qui mentionnent `R2_PUBLIC_BASE`.

---

## 2026-11-13 — Parcours : la consigne d'un point de passage effacée à chaque « Modifier »

**Gravité :** faible (perte silencieuse de contenu saisi par la mairie)
**Fichiers :** `frontend/js/chasse-tresor.js` (`soumettreEditionChasse`)

### Symptôme
Aucun signalement. Repéré en relisant le formulaire pendant le chantier « brouillon de parcours ».

### Cause
La modification d'un parcours publié renvoie chaque étape au serveur, mais la branche du type
« point de passage » manquait : le champ `contenu` (la consigne « Prenez à gauche… ») n'était pas
envoyé, et le serveur l'enregistrait vide. La création, elle, l'envoyait (en double, branche copiée).

### Correction
Branche ajoutée à la modification, doublon retiré à la création.

### Vérification
Relecture du code (pas de test automatisé côté front dans le projet).

### À retenir
Un formulaire qui renvoie l'objet entier doit renvoyer chaque champ de chaque type, sinon le
serveur l'efface.

---

## 2026-11-13 — Énigmes de chasse/balade : « pont-levis » refusé si la réponse attendue est « pont levis »

**Gravité :** faible (frustration des joueurs, aucune donnée en jeu)
**Fichiers :** `worker/src/routes/chasses_tresor.ts` (`normaliserReponse`)

### Symptôme
Repéré en préparant les parcours d'Eaucourt : une réponse juste, mais saisie avec un tiret, une
apostrophe courbe (clavier iPhone : « l’église ») ou un point final, était refusée.

### Cause
La comparaison ignorait la casse, les accents et les espaces, mais pas la ponctuation.

### Correction
Tout ce qui n'est ni lettre ni chiffre compte comme un espace, des deux côtés (saisie et réponse
attendue) ; « œ »/« æ » valent « oe »/« ae ». S'applique aussi aux jeux joués depuis une autre
commune (`jeux_ailleurs.ts` réutilise la même validation).

### Vérification
`worker/test/reponse-enigme.test.ts` (tirets, apostrophes droites/courbes, guillemets, ligatures,
et cas qui doivent rester refusés) ; suite complète verte (418 tests).

### À retenir
Une réponse saisie au clavier de téléphone contient des apostrophes typographiques : toujours
normaliser la ponctuation, pas seulement les accents.

---

## 2026-11-10 — Nettoyeur HTML des articles : attributs d'événement non retirés

**Gravité :** haute (injection de script stockée, élargie par l'espace associations)
**Fichiers :** `worker/src/lib/sanitize.ts`, `worker/src/routes/actus.ts`, `worker/src/routes/decouverte.ts`

### Symptôme
Aucun incident constaté. Repéré en relisant le code avant d'exposer le HTML des articles sur la
page publique `/lire/<id>`.

### Cause
`sanitizeHtml` supprimait les balises interdites mais gardait les balises autorisées telles
quelles : `<b onmouseover=…>`, `<p onclick=…>`, `<span/onclick=…>` (sans espace) passaient, et un
`<img … onerror=…` sans « > » final restait dans le texte. Avant le lot 2 des associations, seule
la mairie écrivait des articles ; depuis, un responsable d'association le peut aussi.

### Correction
- Chaque balise est reconstruite depuis une liste blanche (b, i, u, s, br, p sans attribut ; a avec
  `href` http(s) seulement ; span avec quatre propriétés de style) ; tout « < » orphelin est échappé.
- Le HTML est re-nettoyé à la lecture (`GET /actus`, `GET /decouverte/articles/:id`) pour couvrir
  ce qui a été enregistré avant le correctif.
- La page publique `/lire/<id>` n'exécute aucun script (CSP `default-src 'none'`).

### Vérification
`worker/test/article-public.test.ts` (attributs collés au nom de balise, `javascript:`, « < »
orphelin, mise en forme de l'éditeur conservée, dont `color: rgb(…)`) ; suite complète verte.

### À retenir
Un nettoyeur ne « laisse passer » jamais une balise : il la reconstruit.

---

## 2026-11-06 — Pages légales inaccessibles depuis l'accueil, éditeur erroné des espaces citoyens

**Gravité :** haute (conformité légale : LCEN et RGPD)
**Fichiers :** `frontend/js/config.js`, `frontend/mentions-legales.html`, `frontend/confidentialite.html`,
`frontend/conditions-utilisation.html`, `frontend/accueil.html`, `frontend/guide-communes.html`

### Symptôme
- Un visiteur nouveau qui cliquait « Mentions légales », « Confidentialité » ou « CGU » en bas de
  la page d'accueil était renvoyé vers « Rejoindre ma commune » : les pages légales du site
  étaient inaccessibles.
- Les mentions légales affirmaient partout « éditée par la mairie, directeur de la publication :
  le maire », y compris pour les 34 821 espaces citoyens ouverts le jour même, que la mairie n'a
  jamais adoptés.
- Confidentialité : Turnstile, les transferts hors UE et le formulaire de demande des mairies
  n'étaient pas mentionnés ; « contacter la mairie » même pour un espace citoyen.

### Cause
`config.js` redirige vers `/rejoindre.html` toute page sans commune déterminable, y compris les
pages légales ouvertes à la racine. Les textes dataient d'avant les espaces citoyens (migration 100).

### Correction
- `config.js` : pages légales à la racine → `COMMUNE_SLUG = null`, aucune redirection, aucune
  commune mémorisée ; elles affichent la version « plateforme » et un retour vers l'accueil.
- Mentions légales : éditeur de la plateforme (Juicy Solutions, adresse, SIREN, téléphone) toujours
  affiché ; éditeur de l'espace selon son statut (mairie si officiel, Juicy si citoyen ou Explorateurs).
- Confidentialité : responsable selon l'espace, Turnstile (intérêt légitime, art. 6.1.f),
  transferts (chapitre V : DPF et/ou clauses types), demandes des mairies (conservation 3 ans),
  droits de limitation, d'opposition et de retrait du consentement.
- Accueil : FAQ « Des habitants utilisent déjà l'espace de notre commune ? », réponse RGPD nuancée,
  mention d'information sous le formulaire. Guide : section « Espace citoyen ou officiel ».

### Vérification
Chrome headless sans historique, en production : `/confidentialite`, `/conditions-utilisation`,
`/mentions-legales` restent sur leur page ; Adon (citoyen) → Juicy ; Eaucourt (officiel) → mairie ;
Explorateurs → Juicy.

### À retenir
Toute nouvelle page légale ou à la racine doit figurer dans la liste de `config.js` ; à chaque
changement du statut juridique d'un espace, relire mentions légales, confidentialité et CGU ensemble.

---

## 2026-11-05 — Relances automatiques arrêtées, email de Bienvenue corrigé

**Gravité :** faible (décision de prudence et qualité des textes)
**Fichier :** `worker/src/index.ts` (cron) ; texte du modèle « Bienvenue » en base (`modeles_email`)

### Décision
Plus aucune relance email automatique, pour protéger la réputation du domaine (sorti de la liste
noire Spamhaus le jour même) : relance d'inactivité et séquence J+3 / J+7 / encouragement /
proposition payante retirées du cron quotidien. Léandre appelle lui-même les mairies qui se
connectent. Restent : Bienvenue (1er habitant inscrit), bilan mensuel (communes payantes), emails
de service.

### Constat au passage
- La séquence n'avait envoyé que 2 emails depuis sa création (août) : aucun risque de volume.
- Elle pouvait écrire à un **simple habitant** (premier compte d'une commune créée via « Rejoindre »,
  sans compte mairie), avec un texte destiné au maire. À corriger avant toute réactivation
  (`inclureCitoyen=false`, commentaire laissé dans `index.ts`).

### Email de Bienvenue (texte en base, sauvegarde de l'ancien faite)
- Objet : « Merci d'avoir **choisit Pateforme**-Agora » → « Merci d'avoir **choisi Plateforme**-Agora ».
- « Quatre idées » → « Cinq idées » (cinq étaient listées).
- Calendrier des déchets : « dans l'onglet Modération » → « dans l'onglet Ma commune ».

---

## 2026-11-05 — Lien de désinscription dans les emails de suivi

**Gravité :** moyenne (obligation CNIL pour la prospection, exigence Gmail/Yahoo, engagement pris
auprès de Spamhaus)
**Fichiers :** `worker/src/lib/desinscription.ts` et `worker/src/routes/desinscription.ts`
(nouveaux), `email-commune.ts`, `bilan-mensuel.ts`, `prospection.ts`, `onboarding-drip.ts`,
`administration.ts`, `db/migrations/100_desinscriptions_email.sql`

### Constat
Aucun email automatique de l'application ne proposait de se désinscrire, y compris la prospection.

### Correction
- **Emails de suivi** (bienvenue à la 1re inscription, relance d'inactivité, séquence d'onboarding,
  bilan mensuel, présentation et email libre de prospection) : lien « Ne plus recevoir ces emails »
  en bas, et en-têtes `List-Unsubscribe` + `List-Unsubscribe-Post` (bouton « Se désabonner » de
  Gmail/Outlook/Yahoo).
- **Emails de service** (connexion, mot de passe, accès, convention, échéance) : inchangés.
- Le lien ouvre une page de confirmation avec un bouton (les antivirus « cliquent » les liens) ;
  le bouton des messageries enregistre directement (RFC 8058).
- Lien signé (HMAC de l'adresse) : impossible de désinscrire quelqu'un d'autre.
- Une adresse désinscrite ne reçoit plus aucun email de suivi ; la prospection et la séquence le
  signalent clairement au lieu d'un faux « échec d'envoi ». Fiche commune du backoffice :
  « ✉ N'accepte plus les emails de suivi ».

### Vérification
- 358 tests passent, dont 7 nouveaux (signature, lien et en-têtes ajoutés, adresse désinscrite
  ignorée, GET sans effet, POST qui enregistre, lien bricolé refusé).

### À retenir
- Tout nouvel email **non indispensable au service** doit passer par `envoyerEmailSuivi`, jamais
  `envoyerEmail` directement.
- Une réinscription ne se fait que sur demande expresse de la personne (suppression de sa ligne
  dans `desinscriptions_email`).

---

## 2026-11-05 — Domaine plateforme-agora.fr sur la liste noire Spamhaus (DBL)

**Gravité :** haute (emails vers les mairies refusés : liens de connexion, conventions, réponses)
**Hors code** : réputation du domaine, aucun fichier modifié.

### Symptôme
Les emails envoyés aux mairies depuis Roundcube (OVH) étaient rejetés, alors que ceux vers Gmail
passaient. Rejet de la mairie de Tourly : `554 5.7.1 … blocked using dbl.spamhaus.org`.

### Cause
La campagne de prospection d'août-septembre 2026 : environ 13 900 emails à froid, 23 % de rejets,
et aucun lien de désinscription. Spamhaus a inscrit le **domaine**, ce qui bloque tout ce qui
l'utilise : boîte OVH, emails de l'application (Resend), et même les liens vers le site placés
dans un email envoyé d'ailleurs.

### Correction
- Whois rendu public, au nom du titulaire.
- 1er ticket (ST7327062) fermé sans examen : il avait été ouvert depuis une adresse Gmail, que
  Spamhaus refuse pour vérifier l'autorité sur un domaine.
- 2e ticket ouvert depuis `contact@plateforme-agora.fr`, sans VPN, en citant le premier :
  **domaine retiré le jour même** (score de réputation remis à zéro, sans liste blanche).

### Vérification
`nslookup plateforme-agora.fr.dbl.spamhaus.org` → « domaine inexistant » (= non listé), alors que
le domaine de test `dbltest.com` reste trouvé (le contrôle est donc fiable).

### À retenir
- **Plus jamais de prospection en masse depuis plateforme-agora.fr** (engagement pris auprès de
  Spamhaus) : domaine séparé, faible volume, lien de désinscription dans chaque message.
- Le domaine sera **réinscrit** si sa réputation rechute.
- Si une mairie « ne reçoit pas » un email : vérifier d'abord la commande ci-dessus
  (une réponse en `127.0.1.x` = inscrit).
- Demande de retrait : toujours depuis une adresse **du domaine concerné**, jamais Gmail/Outlook.

---

## 2026-11-05 — Chasse au trésor : 8 étapes saisies, 3 enregistrées

**Gravité :** moyenne (travail de saisie perdu sans avertissement, aucune donnée exposée)
**Fichier :** `frontend/js/chasse-tresor.js` (`verifierEtapesChasse`)

### Symptôme
Léandre crée « visite d'eaucourt sur somme » (balade) avec 8 étapes ; au moment de jouer, il n'y
en a que 3. En base, seules 3 étapes existent : la perte a eu lieu à la création.

### Cause
`soumettreChasse` sautait EN SILENCE (`continue`) toute étape sans titre, sans indice ou sans
position sur la carte, puis créait la chasse avec les seules étapes complètes et affichait
« Chasse créée ! ». La modale d'édition faisait de même (comptée en « échec » après coup).

### Correction et vérification
Avant tout envoi, chaque étape est vérifiée : titre, indice, position, et selon le type le texte,
la question et la réponse, ou la photo. Une étape incomplète bloque l'enregistrement : cadre rouge
et message « Étape N : il manque … » au-dessus du bouton. En création, seule une ligne restée
entièrement vide est ignorée. Un échec d'envoi de photo bloque aussi la création, au lieu de faire
échouer la chasse entière côté serveur. Vérifié dans Chrome (sans interface) : une étape sans
indice est refusée sans aucune requête, puis acceptée une fois l'indice saisi, la ligne vide ignorée.

### À retenir
Un formulaire ne doit jamais écarter en silence une partie de la saisie : soit il l'enregistre,
soit il dit précisément ce qui manque.

---

## 2026-11-05 — Chasse au trésor : la cachette de l'étape suivante lisible dans les réponses réseau

**Gravité :** faible (triche possible au jeu, aucune donnée personnelle exposée)
**Fichiers :** `worker/src/routes/chasses_tresor.ts`, `worker/src/routes/jeux_ailleurs.ts`, `frontend/js/chasse-tresor.js`

### Symptôme
Aucun signalé : repéré en relisant la logique des jeux avant l'ouverture aux touristes.

### Cause
En mode « chasse » (QR codes), la liste des chasses renvoyait l'étape suivante en entier : titre
(« Le lavoir ») et coordonnées GPS, alors que l'écran n'affiche que l'indice. Quiconque ouvrait les
outils du navigateur allait droit au QR. Par ailleurs, scanner un QR ne vérifiait pas la position :
une photo du QR partagée en ligne suffisait à valider l'étape depuis chez soi.

### Correction et vérification
L'étape suivante ne contient plus que `id`, `ordre`, `indice` et `type_contenu` en mode chasse (la
balade garde ses points, nécessaires à la carte). Le scan d'un QR exige désormais la position du
joueur, à 200 m au plus de l'étape (`erreurDistanceQr`), chez soi comme dans un autre village.
Tests ajoutés dans `worker/test/jeux-ailleurs.test.ts` (QR scanné depuis Paris refusé, pas de titre
ni de coordonnées en mode chasse).

### À retenir
Toute donnée envoyée au téléphone est lisible par le joueur, même si l'écran ne l'affiche pas : un
secret de jeu ne sort jamais du Worker avant d'être gagné (même règle que la position des énigmes photo).

---

## 2026-10-27 — Backoffice : « Voir la convention » affichait « Devis introuvable »

**Gravité :** faible (document de convention inaccessible, aucune donnée touchée)
**Fichiers :** `frontend/backoffice/js/document.js`, `frontend/backoffice/document.html`

### Cause
La page des documents n'accepte que les types de sa liste blanche (`facture`, `contrat-dpa`) et
retombe sur `devis` sinon. `convention` y avait été oublié lors de l'ajout de la convention : la page
cherchait un devis avec l'identifiant de la convention (404).

### Correction et vérification
`convention` ajouté à la liste. Vérifié dans Chrome (sans interface) : la page appelle bien
`/conventions/:id/document` et affiche la convention.

### À retenir
Tout nouveau type de document se déclare à DEUX endroits de `document.js` : la liste blanche
(ligne `const type = …`) et sa branche de rendu.

---

## 2026-10-26 — Backoffice : l'export des données d'une commune ne se téléchargeait pas

**Gravité :** moyenne (restitution DPA art. 15.1 impossible, aucune donnée exposée)
**Fichiers :** `worker/src/backoffice/export-commune.ts`, `worker/test/export-commune.test.ts`

### Symptôme
Le bouton « ⬇ Exporter les données » donnait un téléchargement en échec (« Site non disponible »),
nommé d'après l'identifiant de la commune au lieu de `donnees-<slug>-<date>.json`.

### Cause
Une requête Supabase par table (60 tables + pagination) : au-delà de la limite Cloudflare de
50 sous-requêtes par invocation Worker, l'appel plantait avant de répondre. Invisible en tests
(le faux Supabase n'a pas cette limite).

### Correction
Une seule requête : les 60 tables sont embarquées depuis `communes` via leur clé étrangère
`commune_id` (`communes?select=...,users(...),articles(...)`). Colonnes toujours listées une à une.

### Vérification
- Requête testée sur la base réelle (Eaucourt) : 200 en 0,8 s, 382 Ko, aucun plafond sur les
  embarqués (457 lignes de `connexions_journalieres`, comme le comptage direct). 283 tests passent.

### À retenir
Toute route qui boucle sur des tables ou des lignes compte ses sous-requêtes : rester bien sous 50,
sinon regrouper (embarquement PostgREST, filtre `in.(...)`, upsert en masse).

---

## 2026-10-24 — Sécurité : blocage d'un compte après 10 échecs de mot de passe

**Gravité :** moyenne (le limiteur Cloudflare ne freinait pas un essai de mots de passe à petit rythme)
**Fichiers :** `worker/src/lib/securite.ts`, `worker/src/auth.ts`, `worker/src/backoffice/auth.ts`,
`worker/src/cron.ts`, `db/migrations/083_tentatives_connexion.sql`

### Pourquoi
Mesuré en production le 2026-10-23 : le limiteur Cloudflare par IP est approximatif (premier blocage
vers la 47e tentative en rafale). Il fallait un plafond strict, par compte.

### Correction
- Chaque échec de mot de passe est enregistré (table `tentatives_connexion` : commune, email, date ;
  commune vide = backoffice). **10 échecs en 15 minutes** sur un compte → connexion par mot de passe
  refusée (429) pendant 15 minutes. Une connexion réussie remet le compteur à zéro.
- Habitants **et** backoffice.
- Échecs comptés que l'email existe ou non : n'indique jamais si un compte existe.
- Lien de connexion et « Mot de passe oublié » restent utilisables : provoquer le blocage d'un compte
  n'empêche pas son titulaire d'entrer.
- **Fail-open** : table absente ou Supabase injoignable → la connexion fonctionne (verrou inactif,
  erreur dans les logs). Purge quotidienne des échecs de plus de 24 h.

### Vérification
- 251 tests passent, dont 5 nouveaux (seuil, filtres, email en minuscules, fail-open table absente et
  réseau coupé).

- **Testé en production le 2026-10-24** (migration 083 appliquée) : 10 échecs → « mot de passe
  incorrect », 11e → bloqué (429, bon message) ; un autre compte depuis la même IP n'est pas affecté.
  Lignes de test supprimées ensuite.

### À retenir
- Un compte bloqué se débloque seul au bout de 15 minutes ; en urgence, supprimer ses lignes dans
  `tentatives_connexion` (filtre sur l'email).

---

## 2026-10-23 — Page « Rejoindre » : recherche par code postal

**Gravité :** faible (gêne utilisateur, fausses demandes d'activation)
**Fichiers :** `worker/src/routes/decouverte.ts`, `frontend/rejoindre.html`

### Symptôme
Un habitant de Montluçon a tapé « 03100 » : aucun résultat (la recherche ne portait que sur le nom), il
a donc envoyé une « demande d'activation » alors que sa commune était déjà disponible.

### Correction
Saisie composée uniquement de 2 à 5 chiffres → recherche sur le code postal, en préfixe (« 03100 » →
Montluçon et Lavault-Sainte-Anne ; « 80132 » → 19 communes). Sinon, recherche par nom comme avant.
Aucune API externe : les 17 079 prospects ont déjà leur code postal en base.

### À retenir
Seul le code postal **principal** de chaque commune est enregistré : une ville à plusieurs codes postaux
n'est trouvée que par le principal ou par son nom.

---

## 2026-10-23 — Backoffice : « Comptes liés » créait des comptes admin trop facilement

**Gravité :** haute (une habitante s'est retrouvée admin de 3 communes, dont 2 sans rapport avec elle)
**Fichiers :** `worker/src/backoffice/administration.ts`, `frontend/backoffice/*`, `docs/sop-virtual-assistants.md`

### Incident
Le 12 octobre, pour rattacher une habitante (Fisli Aya) inscrite par erreur à Eaucourt, l'écran
« Comptes liés » a été utilisé avec 3 communes sélectionnées : 3 comptes **admin** créés en 1,4 s (rôle
par défaut de l'écran). Deux ont été « déliés » aussitôt, mais délier ne supprime pas le compte : ils
sont restés admin. Découvert le 23 octobre ; corrigé à la main (2 comptes anonymisés, Salouël repassé
citoyen — ce dernier changement bloqué un temps par le bug des menus déroulants ci-dessous).

### Correction
- **Plus de rôle par défaut** (côté écran ET côté serveur, qui refuse une demande sans rôle).
- **Confirmation** avant de lier : liste des communes, rôle des comptes qui seront créés, avertissement
  si ce rôle donne des droits de gestion.
- **Rôle affiché** pour chaque compte lié.
- **Délier** propose ensuite de supprimer le compte (qui sinon garde ses droits).
- Consigne VA : cet outil ne sert jamais à corriger la commune d'un habitant.

### À retenir
Il n'existe pas d'action « changer la commune d'un habitant ». Si le besoin revient, en faire une vraie
action plutôt que de détourner « Comptes liés ».

---

## 2026-10-23 — Backoffice : menus déroulants qui affichaient une mauvaise valeur

**Gravité :** moyenne (modifications ignorées sans message, affichage trompeur)
**Fichier :** `frontend/backoffice/index.html`

### Symptôme
Impossible de passer un compte d'**Admin à Citoyen** depuis la fiche utilisateur : après « Enregistrer »,
le compte restait admin (cas de Fisli Aya, Salouël).

### Cause
Les menus déroulants dont les options sont générées par une boucle Alpine (`x-for`) recevaient leur
valeur **avant** que les options existent : ils affichaient alors leur **première option**, quelle que soit
la vraie valeur. Un compte admin apparaissait « Citoyen » ; choisir « Citoyen » ne changeait rien à
l'écran, donc aucune modification n'était détectée, et l'enregistrement renvoyait « admin ».
Reproduit dans Chrome sans interface avec la même version d'Alpine (3.14.9) : affiché `citoyen`,
valeur réelle `admin`.

### Portée
10 menus touchés : rôle (fiche utilisateur, création, comptes liés), **statut des devis, des factures
(3 écrans) et des prospects**, type d'interaction. Ils pouvaient afficher un statut faux (ex. une facture
payée affichée « émise »). **Les données en base n'ont jamais été faussées** : seul l'affichage l'était,
et un changement vers la valeur affichée par erreur était ignoré.

### Correction
Chaque option indique explicitement si elle est la valeur courante (`:selected`). Vérifié en
navigateur : le menu affiche bien `admin`.

### À retenir
Tout nouveau `<select x-model>` du backoffice dont les options viennent d'un `x-for` doit porter
`:selected="valeur === modele"` sur l'option (inutile si la première option est une option vide « Tous… »).

---

## 2026-10-23 — Backoffice : onglet Utilisateurs (+ deux failles corrigées au passage)

**Gravité :** faible (accès réservé au staff), corrigé à l'occasion de la nouvelle fonctionnalité
**Fichiers :** `worker/src/backoffice/administration.ts`, `worker/src/auth.ts`,
`worker/src/backoffice/email-commune.ts`, `db/migrations/082_blocage_comptes.sql`, `frontend/backoffice/*`

### Constats
1. **Recherche d'utilisateurs** : le texte tapé était inséré tel quel dans le filtre Supabase. Une
   virgule ou une parenthèse (« Dupont, Jean ») cassait la requête, ou pouvait y ajouter un filtre.
2. **Comptes superadmin** : modifiables depuis le backoffice (identité, email, rôle, mot de passe,
   comptes liés), alors que la règle du projet l'interdit. Seule la suppression était refusée.

### Correction
- Recherche nettoyée (`nettoyerRecherche`) : les caractères qui structurent le filtre sont retirés.
- Toute action du staff sur un compte passe par `chargerCompteGerable` : refus si superadmin ou anonymisé.

### Nouveautés de sécurité livrées avec l'onglet
- **Blocage de compte** réversible, contrôlé à **chaque** ouverture de session : connexion, lien de
  connexion, rafraîchissement de session, bascule entre comptes liés. Au blocage, les sessions longues
  sont révoquées et les liens de connexion encore valides supprimés ; le jeton court (15 min) expire seul.
- **Lien de connexion de dépannage** : envoyé uniquement à l'adresse du compte, jamais montré au staff
  (un VA ne peut donc pas s'en servir pour se connecter à la place d'un habitant), valable 24 h.
- Blocage, déblocage et envoi de lien inscrits au journal d'activité.

### À retenir
- La migration 082 doit être appliquée **avant** le déploiement du Worker (sinon la connexion échoue
  sur une colonne inconnue).
- Limite connue, inchangée : « Réinitialiser le mot de passe » affiche le mot de passe au staff, donc un
  VA peut techniquement se connecter à la place d'un habitant. Préférer le lien de connexion.

---

## 2026-10-23 — Sécurité : limite de tentatives (connexion, formulaires)

**Gravité :** moyenne (rien ne freinait les essais de mots de passe ni l'envoi massif de formulaires)
**Statut :** **actif en production** depuis le 2026-10-23 (secret `RELAIS_SECRET` posé sur Pages puis
sur le Worker)
**Fichiers :** `worker/src/lib/securite.ts`, `worker/src/index.ts`, `worker/wrangler.toml`,
`frontend/functions/[[path]].js`, `worker/test/securite-limite.test.ts` (nouveau)

### Problème de fond
Derrière le relais `/api`, le Worker ne voit pas l'IP du visiteur mais l'IP de sortie de Cloudflare,
**la même pour tout le monde**. Une limite par IP naïve aurait bloqué toute la plateforme au bout de
5 connexions par minute.

### Correction
- Le relais (Pages Function) transmet l'IP réelle dans `X-Agora-Client-IP`, prouvée par un secret
  partagé `RELAIS_SECRET`. Sans ce secret, une IP envoyée par un tiers est ignorée.
- Deux limiteurs Cloudflare (`wrangler.toml`) : **strict 5/min** et **large 20/min**.

| Route | Limite |
|---|---|
| Connexion habitant / backoffice | 5/min par **IP + email** (acharnement sur un compte) et 20/min par IP |
| Mot de passe oublié, demande de contact, découverte (demande d'accès…) | 5/min par IP (protège aussi le quota Resend) |
| Inscription, réinitialisation, lien de connexion, démo | 20/min par IP (plusieurs habitants sur un même Wi-Fi) |

- Au-delà : réponse 429 « Trop de tentatives, réessayez dans une minute ».
- **Garde-fous** : inactive sans binding ou sans `RELAIS_SECRET` ; les lectures (GET) ne sont jamais limitées.

### Vérification
- 237 tests passent, dont 9 nouveaux (6e tentative bloquée, autre habitant sur la même IP non
  pénalisé, IP inventée ignorée, inactive sans secret).

### Constaté en production (wrangler tail, 2026-10-23)
- Le relais fonctionne : le Worker reçoit l'IP réelle. Sans lui, il voit `2a06:98c0:3600::103`
  (IP de sortie de Cloudflare) pour **tous** les visiteurs — l'hypothèse de départ était juste.
- Le limiteur Cloudflare est **approximatif par conception** (compteurs locaux synchronisés en
  différé, cf. documentation) : sur une rafale de 60 tentatives, le premier blocage est arrivé vers la
  47e, puis de façon intermittente. Il freine une attaque massive, **pas** un essai lent de mots de passe.
- Pour un plafond strict, il faudrait un compteur d'échecs par compte (en base) ou un Durable Object.

### À retenir
- Ordre d'activation : secret côté **Pages d'abord** (puis redéploiement Pages), **Worker ensuite**.
  L'inverse bloquerait tout le monde pendant l'intervalle.
- Limite connue : 5/min reste 300/heure — un acharné peut encore épuiser le quota Resend gratuit
  (100/jour). Acceptable au volume actuel.

---

## 2026-10-23 — Sécurité : CORS trop permissif, CSRF, cookies SameSite=None

**Gravité :** critique (lecture possible des données d'un utilisateur connecté depuis un site tiers)
**Statut :** en production (commit `38adb92`)
**Fichiers :** `worker/src/lib/securite.ts` (nouveau), `worker/src/index.ts`, `worker/src/auth.ts`,
`worker/src/backoffice/auth.ts`, `worker/src/backoffice/administration.ts`, `worker/src/routes/decouverte.ts`,
`worker/test/securite.test.ts` (nouveau)

### Constat (audit externe, vérifié dans le code)
1. **CORS** : l'API acceptait, avec les cookies, toute origine qui *finit par* `.pages.dev` ou qui
   *contient* `localhost` ou `192.168.`. Un site `pirate.pages.dev` pouvait appeler
   `plateforme-agora.fr/api/...` au nom d'un habitant connecté et **lire la réponse**
   (profil, export RGPD…).
2. **CSRF** : rien n'empêchait un site tiers d'envoyer une écriture (POST…) avec les cookies de
   l'utilisateur.
3. **Cookies** en `SameSite=None` : envoyés par le navigateur même depuis un site tiers. Ce réglage
   datait de l'époque où l'API était sur un autre domaine ; depuis le relais same-origin `/api`
   (app citoyenne ET backoffice), il n'est plus nécessaire.

### Correction
- **Liste d'origines exacte** (regex ancrées, jamais « finit par » / « contient ») :
  `plateforme-agora.fr` et ses sous-domaines, `newappcitoyenne.pages.dev` (secours + aperçus).
  `localhost` / `127.0.0.1` / `192.168.x.x` seulement si `ENVIRONNEMENT=dev` (fichier local `.dev.vars`).
- **Anti-CSRF** : toute écriture avec une origine inconnue → 403. Sans en-tête Origin (appel serveur à
  serveur, ex. webhook Resend protégé par sa signature) → accepté, sauf si le navigateur signale une
  requête inter-sites.
- **Cookies `SameSite=Lax`** partout, via une constante unique `OPTIONS_COOKIE` (17 occurrences remplacées).
- Les lectures (GET) ne sont jamais bloquées par l'anti-CSRF.

### Vérification
- 228 tests passent, dont 11 nouveaux (origines pirates refusées, connexion depuis le vrai site acceptée,
  webhook Resend non bloqué, localhost refusé hors dev).
- Vérifié en production : écriture depuis `pirate.pages.dev` → 403, aucun en-tête CORS pour une origine
  pirate ; connexion habitant et backoffice depuis `plateforme-agora.fr` et `newappcitoyenne.pages.dev`
  → acceptées (réponse « mot de passe incorrect » avec de faux identifiants, donc non bloquées).
- Confirmé par Léandre : vraies connexions habitant, mairie et backoffice fonctionnelles (cookies Lax acceptés).

### À retenir
- Toute nouvelle origine légitime (ex. un futur domaine) s'ajoute dans `worker/src/lib/securite.ts`, sinon
  ses écritures seront refusées (403).
- Les sessions ouvertes avant le déploiement gardent leurs anciens cookies jusqu'au prochain
  rafraîchissement (15 min max) : aucune déconnexion attendue.
- Reste à traiter : limite de tentatives sur la connexion — vérifier d'abord quelle IP le Worker voit
  derrière le relais (sinon tous les habitants partageraient le même compteur).

---

## 2026-10-23 — Vigilance météo automatique : communes non alertées

**Gravité :** haute (information de sécurité non affichée, échec silencieux)
**Commits :** `f539ee1` (correctif) + commit suivant (optimisation)
**Fichiers :** `worker/src/lib/vigilance-meteofrance.ts`, `worker/src/lib/notification-meteo.ts`

### Symptôme
Le 23 octobre, la Somme était en vigilance **orange vent** (10h–20h, heure de Paris).
Seules 4 communes ont reçu l'alerte (nibas, plateforme-agora, argoules, abbecourt).
**Eaucourt et les 86 autres communes de la Somme : rien**, ni bandeau, ni notification.
Aucune erreur visible : les jours sans vigilance, le problème était invisible.

### Cause
- La table `communes` est passée à **14 347 lignes** avec l'import des prospects
  (405 avec un département renseigné).
- La synchro (cron horaire) faisait plusieurs requêtes **par commune**, l'une après l'autre.
- Cloudflare limite le nombre de requêtes sortantes par exécution (50 sur le plan gratuit).
  Le compte (15 pages de communes + 15 appels Météo + 1 à 4 requêtes par commune) atteignait
  la limite après la 4e commune : exécution coupée net, les suivantes jamais traitées.
- Diagnostic déduit des horodatages en base (coupure pile au moment de la 5e commune concernée).
  Les logs Cloudflare passés ne sont pas consultables.

**Défauts secondaires trouvés au passage :**
1. Une erreur sur une commune interrompait aussi toutes les suivantes.
2. Le bandeau affichait l'heure du passage du cron au lieu des horaires officiels, sans heure de fin
   (« Depuis le 23 oct. 10:00 » au lieu de « Du 23 oct. 10:00 au 23 oct. 20:00 »).
3. Quand une vigilance revenait, sa date de début restait celle de l'épisode précédent.
4. Le résumé météo du matin avait le même défaut (une requête par commune sur 14 000 lignes).

### Correction
- **Requêtes groupées** : une lecture des alertes en cours, une mise à jour groupée, une fermeture
  groupée, une lecture des abonnés. Le coût ne dépend plus du nombre de communes.
- **Un seul appel Météo pour toute la France** (au lieu d'un par département), tri en mémoire.
- **Sortie anticipée** : si rien n'est actif en France et aucune alerte n'est ouverte, la synchro
  s'arrête après 2 requêtes. C'est le cas la plupart des heures.
- **Horaires officiels** Météo-France enregistrés (début et fin) ; les tranches qui s'enchaînent
  (ex. orange 10h–18h puis 18h–22h) sont fusionnées pour que le bandeau ne clignote pas.
- **Source en panne = on ne touche à rien** : avant, une panne d'Opendatasoft aurait refermé à tort
  les vigilances en cours.
- Notifications envoyées **après** l'enregistrement des alertes : l'affichage ne dépend jamais d'elles.
- Résumé du matin : abonnés lus en une seule requête, seules les communes avec abonnés sont traitées.

### Coût en requêtes (par passage horaire)

| | Avant | Après |
|---|---|---|
| Jour calme | ~435 (coupé à 50) | **2** |
| Jour de vigilance | plusieurs centaines (coupé à 50) | **~8** + envois push |

### Vérification
- 217 tests passent.
- Lecture de la source testée sur les données réelles du jour : un seul appel, 15 départements en
  orange vent, Somme = orange de 10h à 20h (heure de Paris).
- **Confirmé en production** au passage du cron de 11h00 (heure de Paris) : Eaucourt reçoit l'alerte
  orange vent avec les horaires officiels (10h → 20h), et **175 communes** au total sont servies en
  une seule exécution (Somme, Oise, Calvados, Seine-Maritime…), contre 4 avant le correctif.

### À retenir
- **Jamais de boucle de requêtes par commune dans un cron** : la table `communes` contient des
  milliers de prospects. Toujours grouper.
- **Limite restante, hors code** : chaque notification push compte comme une requête et coûte du
  CPU (chiffrement). Sur le plan Workers gratuit (50 requêtes, 10 ms CPU), une commune avec
  quelques dizaines d'abonnés peut encore faire couper un envoi — vigilance comme actus ou autres.
  **Recommandation : plan Workers payant (5 $/mois)**, seule vraie protection pour les notifications.
- À ne pas faire pour économiser : espacer le cron (une vigilance pourrait arriver avec 3 h de retard).
