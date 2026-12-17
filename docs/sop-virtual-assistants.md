# Mode d'emploi du backoffice Agora — SOP Virtual Assistants

> Document vivant : à mettre à jour à chaque nouveauté livrée sur le backoffice. Dernière mise à jour : **2026-11-26**.
> Destiné aux Virtual Assistants (VA) de Juicy Solutions qui opèrent le backoffice au quotidien (prospection, onboarding, facturation, support). Version "grand public" (mairies) : voir `guide-communes.md`.

## ⚠️ Règle d'or à lire avant tout

**Il n'existe qu'un seul niveau d'accès staff.** La table des comptes backoffice n'a pas de notion de rôle : un compte VA a un accès **strictement identique et complet** à tout le backoffice — prospection, fiches communes, devis/facturation, ET les réglages tarifaires globaux qui s'appliquent à toute la plateforme. Il n'y a **aucune restriction technique** possible.

Concrètement :
- Le périmètre d'un VA se définit **par consigne humaine**, jamais par un réglage. Ce document sert justement à fixer ce périmètre.
- **Ne jamais toucher aux Réglages** (barème tarifaire, palier gratuit, comptes staff, informations légales de l'entreprise) sans validation explicite de Léandre — un changement là-bas est **global et rétroactif** sur toutes les communes.
- Un compte staff **ne peut pas être créé depuis l'interface** — demander à Léandre.

## Se connecter

- URL : `/backoffice/connexion` (email + mot de passe fournis par Léandre).
- Session courte (15 min) mais renouvelée automatiquement tant que tu restes actif — pas besoin de te reconnecter en cours de journée.
- Déconnexion : lien en bas du menu de gauche.
- **Ctrl/Cmd+K** ouvre une recherche rapide (communes + prospects) — plus rapide que de naviguer dans les listes.

---

## 1. Routine quotidienne : le tableau de bord "🎯 Aujourd'hui"

C'est l'écran par lequel commencer chaque journée. Il regroupe tout ce qui attend une action, en 6 blocs toujours dépliés (pas de clic pour les ouvrir).

| Bloc | Ce que c'est | Comment le traiter |
|---|---|---|
| 📞 Appels du jour (en tête) | Communes à moins de 30 km d'Eaucourt (rayon réglable : 10 à 100 km) dont la relance est due, en retard ou jamais programmée. Téléphone cliquable, mairie ouverte ou fermée, heure du rappel convenu. Ordre : mairie ouverte maintenant, puis 🔑, puis la plus proche. 15 affichées, « Voir la suite » pour le reste | Appeler dans l'ordre. Toucher une commune ouvre sa fiche directement sur « Échanges », où se trouve le bloc « Appel » : y noter chaque appel (§2.4 bis). Seules ces 15 comptent dans le badge « Aujourd'hui » |
| ✉ Relances par email en retard | Arriéré des envois par email (toute la France, 200 lignes au plus) | Plus traité en priorité : les relances se font par téléphone. Le bouton **"Tout traiter"** (max 40 par clic) envoie le bon email (présentation si jamais activé, relance J+3 si déjà activé) — **jamais sans l'accord de Léandre** (relances par email suspendues depuis le 5 novembre 2026) |
| 🕓 Refus à relancer | Prospects "perdus" dont la relance (~10 mois après refus) arrive à échéance | **Jamais en lot.** Ouvre chaque fiche individuellement, retravaille le contact à la main |
| 📥 Réponses reçues à traiter | Emails entrants des mairies non encore traités | Voir §3 ci-dessous |
| 💰 Facturation à traiter | Échéances d'abonnement à 60 jours + factures non soldées | Voir §6.4 (Abonnement, autres devis et factures) |
| ⚠ Onboarding bloqué | Communes actives avec de l'activité mais aucun contact joignable par email | Va dans "Gérer les utilisateurs" de la commune et promeus le bon citoyen en admin/élu (voir §6.5) |
| ✉ Emails rejetés (bounces) | Adresses ayant rejeté un envoi (non compté dans le badge « Aujourd'hui » depuis le 19 novembre 2026 : ce sont surtout les rejets des envois d'août) | Bouton **"Corriger via l'annuaire"** relance l'enrichissement officiel (service-public.fr) pour tenter de réparer l'adresse automatiquement |

---

## 2. Prospection commerciale

### 2.1 Importer de nouvelles communes

Formulaire "Département" (ex. `80`) + "Population max" (optionnel) → source officielle `geo.api.gouv.fr`. **Sans risque à relancer** : un prospect déjà travaillé (statut, notes, relances) n'est jamais écrasé, seuls les codes INSEE absents sont ajoutés.

### 2.2 Synchroniser les noms des maires

Bouton **"👤 Synchroniser les noms des maires"** — télécharge le Répertoire National des Élus (RNE, data.gouv.fr) et met à jour le nom du maire affiché sur la fiche prospect (champ "Contact mairie"). Ne touche plus aux comptes de connexion depuis le 2026-10-06 (voir ci-dessous).

### 2.3 Filtrer et trier la liste

Filtres disponibles : statut, département, recherche texte, tri (nom/département/population), et deux signaux d'intérêt à surveiller en priorité :
- 🔥 **"S'est inscrit"** — un citoyen s'est inscrit lui-même (signal fort).
- 🔑 **"Quelqu'un s'est connecté"** — le signal le plus fiable de tous, à privilégier pour prioriser les relances (pas forcément le maire en personne — voir §2.4).

Trois vues : **Liste** (tableau), **Carte** (Leaflet, prospects géolocalisés), **Réponses reçues** (voir §3).

### 2.4 Envoyer une présentation

- **Unitaire** (fiche prospect) : bouton **"✉ Envoyer la présentation"** — active automatiquement une commune gratuite si elle n'existe pas encore (crée la commune + un compte de connexion provisoire, nom générique "Administration" — **pas** un compte "maire" : en pratique c'est quasi toujours le secrétariat qui lit cet email en premier), envoie l'email avec identifiants, passe le statut en "contacté", programme une relance à +7 jours.
- **En lot** (sélection multiple dans la liste) : **max 40 par envoi**, traités un par un pour qu'un échec isolé n'interrompe pas les suivants. ⚠️ Aucun renvoi automatique aux prospects déjà contactés — utilise plutôt le bouton unitaire ✉ ou "Activer et renvoyer" (§2.6) pour ceux-là.
- En cas d'échecs sur un envoi groupé : bouton **"↻ Relancer les échecs"** ne reprend que les échecs.

### 2.4 bis Prospecter par téléphone

Sur la fiche prospect :
- **Téléphone** : cliquer sur le numéro lance l'appel.
- **Mairie** : 🟢 « Ouverte jusqu'à 12 h » ou 🔴 « Fermée · ouvre jeudi à 14 h », avec les horaires de la semaine. Ils viennent de l'annuaire service-public et sont revérifiés tous les 6 mois. Appeler pendant les heures d'ouverture : c'est la secrétaire qui décroche.
- **📋 Mémo d'appel** (tiroir en haut du bloc « Appel », à ouvrir avant de composer le numéro) : l'accroche de 30 secondes, les rebonds selon l'outil de la mairie, les réponses aux objections et **le prix de cette commune** (calculé depuis le barème des Réglages : ne jamais annoncer un autre chiffre).
- **Appel → Résultat de l'appel** : après chaque appel, choisir le résultat, ajouter une note si besoin (ses mots à elle, si possible) puis cliquer sur **« Enregistrer l'appel »**. L'appel est noté dans l'historique et la suite se programme toute seule :

| Résultat | Suite programmée |
|---|---|
| Pas de réponse / répondeur | Rappel au prochain créneau d'ouverture de la mairie (ou au prochain jour ouvré si les horaires ne sont pas connus). Statut inchangé |
| « Envoyez-moi un mail » | Statut « contacté », rappel à J+3. L'email libre s'ouvre avec le modèle « Suite à l'appel » (démo + espace de la commune + date du rappel) : **relire et adapter avant d'envoyer** |
| À rappeler le… | Statut « contacté », rappel à la date et à l'heure convenues |
| Démo fixée | Statut « RDV » à la date de la démo. L'email libre s'ouvre avec le modèle « Confirmation de démo » : relire avant d'envoyer |
| Pas intéressé | Statut « Perdu » : la note devient la raison du refus, nouvelle tentative dans 10 mois |

⚠️ Si la mairie demande à ne **plus jamais** être contactée, ne pas choisir « Pas intéressé » : mettre le statut sur **« Ne plus contacter »** (§2.6).

L'heure de rappel peut aussi se régler à la main à côté de la date de prochaine relance. Elle s'efface dès que la date change.

- **Qualification** (sous le bloc « Appel ») : 5 menus déroulants à remplir pendant ou juste après l'appel : interlocuteur, outil actuel, ce qui lui pèse, qui décide, nombre de communes gérées. Chaque choix s'enregistre tout seul. Choisir l'outil actuel ne garde que le bon rebond dans le mémo.
- **Modèles de mail** (menu « Modèle » en haut de « ✍️ Email libre ») : « Suite à l'appel », « Confirmation de démo », « Pour convaincre le maire » (démo, espace de la commune, trois arguments et le prix fondateur de la commune). Choisir un modèle remplace l'objet et le message. **Rien ne part sans clic sur « Envoyer »** : un envoi individuel, jamais en lot.
- **📝 Préparer dans Outlook** (onglet Échanges, recommandé à la place de l'envoi direct) : choisir « Présentation » ou « Email libre », cocher les pièces jointes (plaquette, dossier conseil, fiche + QR, affiches, stickers, en PDF), puis « 📥 Télécharger le brouillon Outlook ». Ouvrir le fichier téléchargé : Outlook l'affiche prêt à envoyer depuis le compte contact@plateforme-agora.fr. Relire, puis Envoyer. La préparation est notée dans l'historique. Depuis le 25 novembre 2026, la présentation (directe ou dans Outlook) ne crée plus d'espace ni de mot de passe : le lien mène à l'espace de la commune s'il existe, sinon à la démo Bonvivre. Environ 5 s par pièce jointe ; quota du navigateur Cloudflare : 10 min par jour.
- **📘 Plaquette** (à côté de « 📜 Dossier conseil », et sur la fiche commune) : plaquette de 4 pages au nom de la commune, à ses couleurs et avec son logo, prix calculés pour SA population et offre fondatrice en avant (places restantes à jour). « 🖨 Imprimer / Enregistrer en PDF », puis joindre le PDF au mail. Les prix et les textes des offres suivent les Réglages (Tarification) : ne jamais retoucher un prix à la main dans le PDF. ⚠️ Avant le 26 novembre 2026 (après-midi), ce bouton et la plaquette jointe aux brouillons Outlook ouvraient par erreur l'accueil du backoffice : un brouillon préparé avant cette date avec la plaquette jointe est à refaire.

### 2.5 Cycle de vie d'un prospect

```
à contacter → contacté → relance → rdv → gagné
                                        ↘ perdu
                                        ↘ ne plus contacter
```

- Passage à "contacté" automatique dès le premier envoi.
- Passage à "gagné" automatique quand l'abonnement est activé (bloc « 💶 Abonnement », §4), ou via la conversion manuelle en commune cliente.
- Un prospect "gagné", "perdu" ou "ne plus contacter" ne peut plus recevoir d'envoi automatique **ni** de relance manuelle (bouton "🔁 Relancer" désactivé sur sa fiche).

### 2.6 Gérer un refus — deux statuts, pas un seul

⚠️ Deux cas bien différents, à ne pas confondre :

| Le prospect dit... | Statut à utiliser | Effet |
|---|---|---|
| "Pas maintenant", "on n'a pas le budget cette année", pas de réponse claire | **Perdu** | Date du refus posée automatiquement, relance reprogrammée à ~10 mois (ajustable). **Précise toujours la raison invoquée** sur la fiche — utile dans 10 mois. Visible dans le tiroir "🕓 Pipeline de refus". |
| "Nous ne sommes pas intéressés, merci de ne plus nous relancer" (demande explicite) | **Ne plus contacter** | **Aucune relance, jamais** — ni automatique ni manuelle. Note le contexte de la demande (qui, quand, comment) dans les Notes de la fiche. |

Passer par erreur un refus définitif en "Perdu" au lieu de "Ne plus contacter" reprogrammerait une relance dans 10 mois — à éviter, la demande de ne plus être contacté doit être respectée durablement.

### 2.7 Rattrapage

Prospects déjà contactés (statut contacté/relancé/rdv) mais sans commune réellement activée (reliquat d'avant le 2026-08-17). Bouton **"Activer et renvoyer"** — traite **un par un**, jamais en lot (volontaire, plus fiable).

### 2.8 Lire les statistiques de prospection

Tiroir "Entonnoir de prospection (par variante)" : envoyés → ouverts → cliqués → rejetés → **connectés** (le signal le plus fiable — le maire s'est réellement connecté, contrairement à "ouvert" qui peut être faussé par Apple Mail).

---

## 3. Traiter une réponse reçue

La boîte "Réponses reçues" trie automatiquement par mots-clés (pas d'IA — décision volontaire, aucune action n'est jamais prise automatiquement sur le prospect). 4 catégories :

| Catégorie | Action prioritaire |
|---|---|
| 🔒 Vérification anti-spam | **La plus urgente** — la vraie présentation n'est pas encore délivrée tant que le lien de déblocage (type Mailinblack) n'est pas ouvert |
| 🏛 Fermeture (mairie fermée/absente) | Utilise le raccourci qui reprogramme automatiquement la relance |
| 📧 Changement d'adresse | Enregistre la nouvelle adresse directement depuis l'email |
| ❓ Autre | À traiter au cas par cas |

Actions disponibles : **"✉️ Répondre"** (réponse threadée, apparaît comme une vraie réponse dans la boîte du destinataire), **"✓ Marquer traité"**, lien direct vers la fiche prospect. Bouton **"🔄 Synchroniser avec Resend"** si un email semble manquant (comble les trous quand le webhook ne s'est pas déclenché).

---

## 4. Le parcours d'une commune, du premier appel au paiement

**Tronc commun (toutes les formules)**
1. **Appel** depuis « 📞 Appels du jour » (§2.4 bis).
2. **L'espace existe déjà** : toutes les communes de France ont un espace citoyen depuis le 6 novembre 2026. Rien à créer.
3. **La mairie prend la main** : lien de connexion reçu avec la présentation (✉). Dès qu'un compte admin, élu ou maire ouvre l'app, l'espace devient « officiel » tout seul.
4. **Accord RGPD** : la mairie accepte les CGU (article 10) à sa première connexion. Si ni le maire ni un élu ne l'a fait : onglet Dossier → « Demander l'accord du maire » (lien en un clic, sans compte).

**🆓 Gratuit** : le parcours s'arrête là. Pour passer au payant, la mairie clique sur « Demander à changer de formule » (Ma commune → Votre formule) : la demande arrive dans « Aujourd'hui → Anomalies », on la rappelle.

**💶 Autonomie, Accompagné et 🏅 Commune fondatrice** : tout se fait dans le bloc **« 💶 Abonnement »**, en haut de l'onglet **Dossier** de la fiche commune. Il n'affiche qu'une action à la fois :

| Étape | Geste |
|---|---|
| 1. Devis | Choisir la formule, cocher « Commune fondatrice » si besoin : le prix se calcule depuis le barème (fondatrice : −35 % au centime), modifiable. **« Créer le devis »**, ouvrir le PDF, l'envoyer à la mairie |
| 2. Bon de commande | Quand la mairie renvoie le devis signé ou un bon de commande : **« ✅ Bon de commande reçu »** (référence facultative). « Abandonner » si elle renonce |
| 3. Activation | **« 🚀 Activer l'abonnement et facturer »** : tous les onglets s'ouvrent, forfait, formule, prix et échéance sont enregistrés, la demande de la mairie est close et la facture est émise. **Réservé à Léandre** |
| 4. Paiement | Déposer le PDF de la facture sur **Chorus Pro** (manuel), cliquer « Déposée sur Chorus Pro », puis **« 💶 Payée »** à réception du paiement : l'échéance avance d'un an |

- **Commune fondatrice** : faire signer la **convention** (§6.11) avant l'étape 3. 10 places, jusqu'au 31 mars 2027. La « première année offerte » est réservée à Fay-les-Étangs et Tourly : ne jamais la proposer.
- **Renouvellement** : 60 jours avant l'échéance, un rappel part tout seul à la mairie et la commune apparaît dans « Aujourd'hui ». Le bloc propose alors « Créer le devis de renouvellement » avec la même formule et le même prix ; la date anniversaire ne bouge pas.
- Le bouton « 🌟 Fondateur, accès offert » (onglet Configuration) sert uniquement aux accès offerts : il **efface** prix et échéance. Une fondatrice qui paie passe toujours par « 💶 Abonnement ».
- « Convertir en commune cliente » (fiche prospect) ne sert plus que pour une commune sans espace, cas devenu exceptionnel.
- **Facture erronée ou à réduire : l'avoir** (depuis le 2026-11-22, **réservé à Léandre**). Une facture émise ne se supprime JAMAIS. Bouton « Avoir… » à côté de la facture (listes de factures et bloc Abonnement) :
  - *Total* : annule tout ce qui reste dû, la facture passe « Annulée (avoir) » et son statut ne bouge plus. *Partiel* : un montant (geste commercial, erreur de prix) ; plusieurs avoirs possibles, jamais plus que la facture.
  - Numéros dédiés A-AAAA-NNNN ; motif obligatoire ; PDF « Facture d'avoir » qui cite la facture d'origine.
  - Si la facture était sur Chorus Pro : y déposer aussi l'avoir, puis « Déposé sur Chorus Pro ». Si elle était déjà payée : rembourser par virement, puis « Remboursé » ; pour une annulation totale, cocher « Reculer l'échéance » (le paiement l'avait avancée).
  - L'abonnement de la commune (formule, onglets) n'est pas modifié par un avoir : l'ajuster à part si besoin.

---

## 5. Séquence d'onboarding automatique — à connaître, jamais à casser

> ⚠️ **Relances automatiques désactivées depuis le 5 novembre 2026** (décision de Léandre, pour protéger la réputation du domaine) : la relance d'inactivité et la séquence J+3 / J+7 / encouragement / proposition payante ne partent plus, et l'email de **Bienvenue** (1er habitant inscrit) est coupé aussi depuis le 2 décembre 2026 : la 1re inscription est seulement notée (pastille 🔥 en Prospection + note dans l'historique du prospect, à évoquer au prochain appel). Quand une mairie se connecte, **Léandre l'appelle** : aucune relance par email, ni automatique ni en lot. Il n'existe plus aucun bouton pour relancer la séquence.

Pour mémoire, la séquence (à l'arrêt) prévoyait jusqu'à 5 emails par commune gratuite active éligible :

1. **Bienvenue** — 1ère inscription citoyenne.
2. **Relance douce** — inscrit puis inactif 5 à 9 jours.
3. **Relance J+3** — commune créée depuis 3 jours, aucune activité.
4. **Check-in humain J+7** — 7 jours, toujours aucune activité (volontairement sans bouton — l'objectif est une réponse humaine, pas un clic).
5. **Encouragement J+7** — 7 jours, au moins une activité détectée.
6. **Upsell** — **règle dure : jamais sur un critère de date**, uniquement quand la commune a réalisé 3 types d'événements distincts (article + calendrier déchets + clic module verrouillé). Jamais envoyé à un simple citoyen.

(L'ancien bouton « ▶ Lancer la séquence maintenant » a été retiré le 2 décembre 2026.)

---

## 6. Gérer une commune cliente

### 6.1 Ouvrir une fiche

Depuis "Communes clientes" ou Ctrl/Cmd+K.

"Communes clientes" n'affiche que les communes ayant **au moins un vrai compte** (citoyen, admin ou élu — le compte générique créé à l'activation ne compte pas) **ou un forfait payant**. Les ~14 000 communes activées par la prospection sans aucune inscription n'y figurent pas : pour elles, passer par Ctrl/Cmd+K ou l'onglet Prospection.

### 6.1 bis Configurer la commune à sa place

Section **« ⚙️ Configurer la commune »** de la fiche : logo, couleurs, horaires, permanences, téléphone et email de la mairie — les mêmes réglages que l'onglet « Ma commune » de l'application, sans se connecter à son compte. Chaque modification est inscrite au journal d'activité. Pour les déchets : « Se connecter en tant que ». Vigilance météo : automatique, d'après le département affiché dans la carte « Coordonnées GPS et département » (onglet Configuration) ; s'il manque ou semble faux, bouton « Récupérer les coordonnées » (source officielle geo.api.gouv.fr). Il n'y a plus de « contact RGPD » à régler (retiré le 2026-12-17) : les pages légales affichent l'email de la mairie (« Infos mairie »), et l'adresse « Contact » de la fiche reste privée.

Juste en dessous, **« 👤 Référent·e de la commune »** (depuis le 2026-12-17) : nom, fonction, email et téléphone de la personne qui suit Plateforme-Agora à la mairie (souvent la secrétaire). Bouton « Enregistrer le référent ». Il s'affiche dans l'en-tête de la fiche (email et téléphone cliquables) et n'apparaît jamais dans l'application. Le mettre à jour dès qu'un changement d'interlocuteur est connu.

### 6.2 Forfait et modules

Boutons rapides "🆓 Passer en Gratuit" / "💶 Passer en Version complète", ou case par case (14 modules). Passer en Gratuit vide automatiquement le prix et l'échéance.

### 6.3 Abonnement et formule tarifaire

Choisis une formule (Autonomie/Accompagné/Premium) → le prix suggéré se calcule en direct selon la population de la commune → **"Appliquer ce tarif"** ne fait que préremplir le champ, le prix réellement facturé (`Prix TTC/an`) reste **toujours modifiable à la main**. Pour Premium, coche "1re année" seulement si c'est une création (chasse au trésor incluse) — décoche pour un renouvellement.

**Moins de 100 habitants (depuis le 2026-11-20)** : Autonomie est **gratuite à vie** (seuil réglable dans Réglages → Tarification). Le site, le volet « Votre formule » et le mémo d'appel l'affichent tout seuls. Pas de devis ni de facture : passer la commune en version complète et enregistrer la formule Autonomie (pour la modération automatique des photos). Accompagné reste payant (le supplément seul).

**Communes fondatrices au renouvellement** : le prix proposé est le plus bas entre le prix de la convention et le barème du moment −35 % (Fay-les-Étangs et Tourly : 162,50 € au lieu de 188,50 €).

⚠️ **La formule enregistrée active des services, ce n'est pas qu'une étiquette de prix** : la **modération automatique des photos** ne tourne que pour Autonomie, Accompagné et Premium, et le **bilan mensuel** par email que pour Accompagné et Premium. Une commune payante sans formule choisie n'a ni l'un ni l'autre — toujours choisir et enregistrer la formule sur la fiche d'une commune qui paie (ou fondatrice).

### 6.4 Abonnement, autres devis et factures

Pour un abonnement, utiliser **uniquement** le bloc **« 💶 Abonnement »** (§4) : il fait tout en quatre gestes, et seul son paiement avance l'échéance d'abonnement. La section **« 🧾 Autres devis et factures »** plus bas dans l'onglet Dossier sert aux **prestations ponctuelles** (option patrimoine, accompagnement sur place…) : leur paiement ne touche jamais l'échéance (depuis le 3 décembre 2026 ; avant, payer une telle facture faisait sauter un an d'abonnement).

Cycle complet, intégré dans la fiche commune :

```
Devis : envoyé → accepté → (bon de commande reçu) → Facturer
Facture : émise → déposée sur Chorus Pro → payée
```

1. **Créer un devis** : objet et montant libres (l'ancien « Préremplir depuis une formule » est retiré : un abonnement passe par « 💶 Abonnement »).
2. Une fois le devis **accepté**, marque le **bon de commande comme reçu** avant de pouvoir facturer.
3. **"Facturer"** n'apparaît que si : accepté + bon de commande reçu + pas déjà facturé.
4. Une facture d'**abonnement** "**payée**" avance automatiquement la prochaine échéance de la commune (pas besoin de le refaire à la main) ; une prestation ponctuelle, jamais. Les tableaux indiquent « 💶 abonnement » ou « prestation ponctuelle » sous chaque objet.
5. **Le dépôt du PDF sur Chorus Pro reste entièrement manuel** — aucune intégration automatique (obligatoire pour toute administration publique depuis 2020).

### 6.5 Gérer les utilisateurs d'une commune

Bouton "👥 Gérer les utilisateurs" sur la fiche.

- **+ Ajouter un utilisateur** : rôles possibles = citoyen / admin / élu / maire (jamais superadmin, exclu du formulaire).
- **Réinitialiser le mot de passe** : affiché une seule fois à l'écran, jamais envoyé par email — à communiquer toi-même à la personne.
- **Envoyer un lien de connexion** : envoie à la personne, **dans sa propre boîte mail**, un lien pour se connecter sans mot de passe, valable 24 h. Tu ne vois jamais le lien, c'est voulu. À préférer à la réinitialisation quand quelqu'un « n'arrive plus à se connecter ».
  - Si la personne voit « Trop de tentatives » : après **10 mots de passe erronés en 15 minutes**, la connexion par mot de passe de ce compte est suspendue 15 minutes (protection contre les attaques). Le lien de connexion et « Mot de passe oublié » fonctionnent toujours : c'est la solution à lui proposer.
- **⛔ Bloquer le compte** : la personne ne peut plus se connecter, ses sessions sont coupées (sous 15 min au plus). **Réversible** avec « Débloquer le compte ». Indique un motif (visible du staff uniquement). À utiliser en cas d'abus, à la place de la suppression.
- **Comptes liés** : uniquement pour une personne qui **administre plusieurs communes** (ex. secrétaire mutualisée). Le rôle des comptes créés se choisit à chaque fois (aucun par défaut) et une confirmation liste les communes concernées. **Ne jamais s'en servir pour corriger la commune d'un habitant** — demander à Léandre. « Délier » ne supprime pas le compte : la confirmation qui suit propose de le supprimer.
- **🗑 Supprimer un compte** : ceci **anonymise** le compte (RGPD), ce n'est **pas réversible**. Le contenu déjà publié reste, mais l'identité est effacée.
- Les comptes **superadmin** ne sont modifiables par aucune de ces actions (refusé par le serveur).

### 6.5 ter Avis sur l'application — onglet « ⭐ Avis »

Tous les avis déposés par les habitants depuis **Mon profil** (note de 1 à 5 + commentaire facultatif), toutes communes confondues, du plus récent au plus ancien.

- En haut : note moyenne, nombre d'avis, répartition par étoiles.
- Filtres : commune, note, « avec commentaire uniquement ».
- Clic sur le nom de l'auteur → sa fiche utilisateur (pour le recontacter). Lecture seule : un avis ne se modifie ni ne se supprime depuis le backoffice — c'est l'habitant qui le change depuis son profil.
- Un avis négatif avec commentaire mérite une réponse rapide : c'est souvent un bug ou une incompréhension à remonter à Léandre.

### 6.5 bis Retrouver n'importe quel utilisateur — onglet « 👥 Utilisateurs »

Entrée **"👥 Utilisateurs"** du menu : tous les comptes, **toutes communes confondues**, quand tu ne sais pas de quelle commune est une personne.

- **Recherche** par nom, prénom ou email ; **filtres** commune, rôle et statut (en service / bloqués / anonymisés).
- **Tri** : clic sur un en-tête de colonne (Nom, Email, Commune, Rôle, Inscrit le, Dernière connexion) ; second clic = sens inverse (▲/▼).
- Les **comptes techniques** (compte générique créé à l'activation, visiteurs de la démo) sont masqués par défaut — case « Comptes techniques » pour les voir.
- En haut : nombre de comptes, inscrits sur 7 jours, actifs sur 30 jours.
- **Clic sur une ligne** → la même fiche que dans « Gérer les utilisateurs » (§6.5), avec toutes ses actions. Les lignes superadmin et anonymisées sont en lecture seule.
- Chaque blocage, déblocage et envoi de lien est inscrit au **journal d'activité**.

### 6.6 Les trois façons d'accéder au compte d'une commune — ne pas les confondre

| Action | Effet | Quand l'utiliser |
|---|---|---|
| 🔑 Se connecter en tant que | Ouvre une session sans toucher au mot de passe du compte principal de la commune | Cas général, réutilisable à volonté |
| Renvoyer les accès | **Écrase le mot de passe actuel** du compte principal | Uniquement si la personne a vraiment perdu ses accès |
| 🔗 Lien de connexion directe | Lien à usage unique, valable 48h | Pour l'envoyer par email à quelqu'un qui n'a pas encore de mot de passe en tête |

### 6.7 Statut client

`active` / `suspendue` / `résiliée` (onglet Configuration). ⚠️ « Suspendue » et « Résiliée » **ferment l'application à tous les habitants** de la commune : une confirmation est demandée. Résilier une commune qui payait réellement génère un événement de churn suivi dans les stats — jamais si elle était déjà gratuite. Le **forfait** se corrige dans un menu (Gratuit, Version complète, Fondateur) ; pour changer d'offre, utiliser les préréglages ou « 💶 Abonnement ».

### 6.8 RGPD

Section dédiée sur la fiche : nombre d'exports de données demandés, comptes anonymisés, détail des 8 derniers exports.

Si une commune demande ses données (fin de contrat ou simple demande) : fiche commune, section « 🔒 Vie privée (RGPD) », bouton « ⬇ Exporter les données ». Le fichier JSON contient habitants, contenus et réglages, sans aucun secret ni donnée commerciale ; l'export est noté au journal. L'envoyer à l'adresse officielle de la mairie, jamais à un particulier.

Si un habitant demande à ne plus voir son nom affiché : il le règle lui-même dans Mon profil → 🔒 Confidentialité → « Mon nom sur mes publications » (choisir « Anonyme »). Par défaut, l'app n'affiche plus que le prénom et l'initiale du nom. Le vrai nom reste visible dans le backoffice et dans les outils de modération de la mairie.

### 6.9 Stickers à coller dans la commune

Entrée **"🏷 Stickers"** du menu (s'ouvre dans un nouvel onglet), ou bouton **"🏷 Stickers"** sur une fiche commune (pré-remplit toutes les cases avec cette commune).

- Choisir le format : **1, 2, 6 ou 9 stickers par page A4**.
- **Une liste déroulante au-dessus de chaque sticker** pour lui attribuer une commune cliente : QR code, lien et nom s'adaptent à chacun — une même planche peut donc servir à 9 communes différentes. "— Sticker vierge —" laisse le lien à compléter à la main.
- **"Remplir toutes les cases avec…"** : remplit toute la planche d'un coup avec une seule commune.
- **Impression** : bouton "Imprimer / PDF", format A4, marges "Aucune", échelle 100 %, **graphiques d'arrière-plan activés** (sinon le fond bleu disparaît). Les listes déroulantes ne s'impriment pas.

---

### 6.10 Annonces aux habitants (bandeau Plateforme-Agora)

Entrée « 📣 Annonces » du menu : un bandeau en haut de l'accueil de l'app pour informer les habitants (✨ nouveauté, 🔧 maintenance, ℹ️ information, 💡 « Le saviez-vous ? »). Un bouton d'action facultatif : « Partager l'application » ou « Donner mon avis » (pas montré à qui a déjà noté l'app). Ciblage : toutes les communes, certaines communes (seulement celles qui ont de vrais utilisateurs ou un forfait payant) ou certaines régions ; destinataires : tout le monde ou seulement les mairies. Une seule annonce s'affiche à la fois, la plus importante (maintenance > nouveauté > information > astuce), et une annonce fermée ou dont on a cliqué le bouton ne revient jamais pour cette personne, sur aucun appareil. Le tableau indique combien de personnes l'ont lue. À n'utiliser qu'avec l'accord de Léandre : c'est la voix de Plateforme-Agora auprès de tous les habitants.

### 6.11 Convention « Commune fondatrice »

1. Fiche commune, section « 📝 Convention Commune fondatrice » → « Préparer la convention » : le premier numéro de commune fondatrice libre (sur 10) et le nom du maire connu sont repris automatiquement.
2. « Copier le lien » et l'envoyer à la secrétaire de mairie : elle remplit elle-même, sans compte, le signataire, la délibération, l'option de reconduction (tacite recommandée, ou annuelle), le SIRET, le code service Chorus Pro et le contact de facturation, ainsi que (depuis le 2026-12-17) l’adresse de la mairie, le téléphone d’alerte et le DPO du contrat DPA (préremplis s’ils sont déjà connus ; ce qu’elle change remplace la saisie du panneau du DPA). Elle peut revenir autant de fois que nécessaire.
3. La liste « Informations à réunir » se coche toute seule ; la date des réponses de la mairie s'affiche sous le lien et dans le journal d'activité.
4. « 📄 Voir la convention » : le document est prérempli avec tout ce qui est connu ; ce qui manque apparaît en orange. Imprimer ou enregistrer en PDF depuis le navigateur.
5. Mettre à jour le statut (Envoyée, puis Signée avec sa date) dans « Modifier les informations et le statut ». Une fois signée ou annulée, le lien de la secrétaire ne fonctionne plus.

⚠️ Le texte de la convention est celui validé par Léandre. Depuis le 2026-11-20, **seul Léandre** (compte administrateur) peut le réécrire pour une commune : « ✏️ Modifier le texte » dans l'aperçu, avant signature (le bloc des signatures et le DPA restent automatiques). Depuis le 2026-12-17, les informations de la mairie (signataire, délibération, SIRET, contact de facturation, code Chorus, date souhaitée…) restent **reliées** dans un texte réécrit : surlignées en bleu pendant la modification, elles se mettent à jour quand la secrétaire remplit le lien du formulaire, jusqu’à la signature. Un texte réécrit avant cette date n’a pas ces liens : prévenir Léandre (il faut « Revenir au texte automatique » une fois puis refaire ses retouches). Le contrat DPA se réécrit de la même façon depuis sa propre page (fiche commune → « 📄 Générer le contrat DPA » → « ✏️ Modifier le texte », Léandre seulement) : contrat et annexes sont modifiables, le bloc des signatures reste automatique ; les champs du panneau « Informations à compléter » (et ceux transmis par la mairie) restent reliés dans le texte réécrit : un clic sur une zone bleue ouvre sa saisie dans le panneau. Une fois la convention signée par Léandre, le DPA est figé. Joindre le contrat DPA (annexe 1). Ne jamais attribuer un numéro de commune fondatrice ni marquer une convention signée sans l'accord de Léandre.

**Formule de la convention** (depuis le 2026-11-23) : « Gratuit + onglets offerts », « Autonomie » ou « Accompagné », dans « Modifier les informations ». En Gratuit (Fay-les-Étangs et Tourly uniquement), les onglets payants cochés sont offerts 12 mois, reconduits tacitement 3 fois (4 ans au maximum), sans aucune facture ; la convention le dit d'elle-même. « 🎁 Mettre en service » (Léandre seulement) ouvre ces onglets avec leur date de fin, visible dans « Forfait & stockage » (« 🎁 offert jusqu’au … »). Entre 90 et 60 jours avant chaque échéance, un rappel apparaît dans Aujourd'hui → Anomalies : sans action, l'offre est reconduite seule. Pour l'arrêter, la mairie doit être prévenue par mail au moins 2 mois avant, puis « ⏹ Ne pas reconduire » : les onglets offerts se fermeront le lendemain de la date de fin et la commune repassera au forfait Gratuit. Toujours prévenir Léandre. En Autonomie ou Accompagné, « Première année offerte » ouvre tous les onglets 12 mois, puis rappel 30 jours avant la fin. Un préréglage d'onglets ou un abonnement activé efface les dates : plus rien ne se ferme seul.

**Offre jusqu'au terme du mandat** (depuis le 2026-12-17, ex. Tourly, dont la délibération dit « gratuitement jusqu'au terme du mandat municipal en cours ») : case « Offre jusqu'au terme du mandat municipal en cours (31 mars 2032 inclus) » dans « Modifier les informations », visible en Gratuit ou avec « Première année offerte ». La convention remplace alors les 12 mois par cette date, sans reconduction ; « 🎁 Mettre en service » date les onglets offerts du 31 mars 2032, ils se ferment seuls le 1er avril 2032 (rappel dans Anomalies 30 jours avant). Pas de bouton « Ne pas reconduire » dans ce cas. Comme le reste de la convention, la case ne change plus après la signature de Léandre.

### 6.12 Contrat DPA (sous-traitance RGPD)

1. Fiche commune → « 📄 Générer le contrat DPA ». Le panneau de droite liste les informations à compléter ; chaque trou du contrat est en rouge avec son nom (ex. « [● DPO de la commune] ») et un clic dessus ouvre le bon champ.
2. Ce qui est déjà connu est repris tout seul, avec sa provenance (« repris : convention », « repris : annuaire ») : signataire, SIRET, délibération, adresse et téléphone de la mairie. Vérifier, ne retaper que si c'est faux.
3. À demander à la mairie : le DPO (souvent celui du centre de gestion du département), le téléphone à appeler en cas de fuite de données, et ce qui autorise le maire à signer (délibération ou délégation).
4. « Enregistrer » : le compteur passe à « ✓ Contrat complet ». Puis « Imprimer / PDF ».

⚠️ La section « Vous (Prestataire) » (plafond de responsabilité, assurance, SIRET, adresse) vaut pour TOUTES les communes : ne jamais la modifier sans l'accord de Léandre.

### 6.13 Support : publications des associations et commerces, modération (depuis le 2026-11-26)

À connaître pour répondre au téléphone. **Rien de tout ça ne se fait depuis le backoffice** : c'est la mairie qui décide, dans l'application.

- **Qui publie** : avec l'annuaire actif (offre payante), une association, un commerce ou un artisan publie par un **responsable** que la mairie a validé (« 🙋 Je gère ce commerce » sur sa fiche, puis « Valider » côté mairie). Associations : 3 publications / 24 h ; commerces et artisans : **2 / 7 jours**, sans notification.
- **Charte de publication** : https://plateforme-agora.fr/charte-publication.html. Chaque responsable et la mairie confirment l'avoir lue avant de publier (« ✅ J'ai lu la charte ») ; la mairie voit qui l'a lue dans « 👥 Responsables ».
- **« On m'a retiré ma publication »** : c'est la mairie qui l'a fait, pas Plateforme-Agora. L'auteur a reçu un email avec le motif et l'article de la charte : lui dire de **répondre à cet email** (la réponse arrive à la mairie) ou d'appeler sa mairie. Ne jamais rétablir quoi que ce soit soi-même.
- **« Je ne peux plus publier »** : soit le quota est atteint (le message le dit), soit la mairie a **suspendu** la fiche 7, 30 ou 90 jours (email reçu avec le motif). Renvoyer vers la mairie.
- **« Je ne peux pas créer ma fiche, on me dit que j'en ai une ailleurs »** : une personne (même email) n'a de fiche que dans un seul village. Elle supprime sa fiche dans l'autre village (bouton « Supprimer » de sa fiche), puis la recrée.
- **Une mairie demande comment modérer** : renvoyer au guide, section B.8 (https://plateforme-agora.fr/guide-communes#b8) : « 🚫 Retirer… », « ⏸️ Suspendre… », « 🙈 Masquer chez nous », « 🛡️ Décisions de modération ».
- **Mur des voisins (depuis le 2026-11-29)** : « Mon message est en attente » = le filtre automatique l'a jugé possiblement haineux, violent ou sexuel ; la mairie le vérifie, rien à faire de notre côté. « Je ne peux plus écrire sur le mur » = soit la limite de 5 messages par jour, soit une suspension décidée par la mairie (email reçu avec le motif) : renvoyer vers la mairie.
- **Actualités des villages voisins** : case « 🗺️ Partager avec les communes voisines » à la publication, menu « Autour de nous » des Actualités pour les lire.

## 7. Suivi commercial (lecture seule pour un VA sauf instruction contraire)

- **Activité** : flux de toutes les inscriptions/publications citoyennes, toutes communes confondues (15 types depuis le 2 décembre 2026, dont perdu/trouvé, énigmes, chasses, annuaire, parrainages et rituels du jour ; filtre « 🏷 Tous les types ▾ »).
- **🌱 Vie de la plateforme** : ce qui se passe entre les communes — parrainages (un parrain au plafond de 10 en 30 jours est signalé), décisions de modération des mairies, associations et commerces tenus par des habitants (demandes en attente, publications masquées à revoir), abonnés aux notifications par commune, comptes Explorateurs. Lecture seule, uniquement des chiffres.
- **☀️ Rituels du jour** (menu Communication) : la question du jour et le quiz, **les mêmes partout en France le même jour**. En tête, ce qui est posé aujourd'hui (🔒 verrouillé) et l'aperçu de demain. ❌ **Ajouter, modifier ou masquer : compte administrateur uniquement (Léandre)** — un VA consulte seulement. Règles : on ne supprime jamais (on masque : des réponses d'habitants y sont rattachées) ; ce qui est posé aujourd'hui ne bouge pas avant demain ; une question déjà posée se corrige sans changer l'ordre de ses choix ; « Poser dès demain » sert aux questions d'actualité.
- **Chiffre d'affaires** : distingue strictement le **Réel encaissé** (factures payées) de la **Projection** (abonnements actifs théoriques) — jamais additionnés. Le **Churn** ne suit que les vraies pertes (communes qui payaient avant).
- **🧾 Facturation libre** : ❌ **Usage personnel de Léandre uniquement** — sert à facturer des prestations sans rapport avec Agora sous sa même entité (EI). Ne jamais y créer de devis/facture sans instruction explicite.

---

## 8. Réglages — ce qui est routine vs ce qui nécessite validation de Léandre

Depuis le 4 novembre 2026, ton compte peut avoir le rôle **assistant** (Réglages → Comptes staff, choisi par Léandre) : tout ce qui est marqué ❌ ci-dessous t'est alors **techniquement impossible** (le backoffice le masque et le serveur le refuse), de même que la facturation libre, les informations prestataire du contrat DPA et l'activation d'une variante d'email. Les autres consignes de ce document restent valables telles quelles.

| Tiroir | Peut être touché en routine ? |
|---|---|
| 🔧 Diagnostic email (tests d'envoi) | ✅ Oui, sans risque (marqué "test", exclu des stats) |
| 📝 Textes de l'app (popup module verrouillé, checklist) | ✅ Oui si demandé |
| ✉️ Modèles d'email (A/B testing) | ⚠️ Modifier le texte oui, mais **ne jamais changer la variante active** sans validation |
| 🆓 Palier gratuit | ❌ **Jamais sans validation** — s'applique aux communes gratuites existantes : un module ajouté est activé pour toutes, un module retiré n'est désactivé que pour celles jamais utilisées (on ne retire jamais un acquis) |
| 💶 Mois offerts / grille legacy | ❌ Jamais sans validation |
| 📐 Tarification de la landing (barème + textes des offres) | ❌ Jamais sans validation — visible publiquement |
| 🧾 Informations légales entreprise | ❌ Jamais sans validation — apparaît sur chaque facture |
| 🧑‍💼 Comptes staff | ❌ Jamais — demande à Léandre |

---

## 9. Les règles à ne jamais enfreindre — checklist condensée

- ☐ Jamais de relance en lot pour un prospect "perdu" — toujours en direct, personnalisé.
- ☐ Une demande explicite de "ne plus être contacté" va au statut **"Ne plus contacter"**, pas "Perdu" (qui reprogrammerait une relance dans 10 mois).
- ☐ Jamais "Lancer la séquence maintenant" hors test, sauf instruction explicite.
- ☐ "Renvoyer les accès" écrase le mot de passe — vérifier que c'est vraiment nécessaire avant de cliquer.
- ☐ « Comptes liés » = personnes qui administrent plusieurs communes, jamais pour déplacer un habitant.
- ☐ Une fiche marquée « ✉ N'accepte plus les emails de suivi » : ne jamais relancer cette adresse (ni email libre, ni séquence) — elle s'est désinscrite. Les emails de service (connexion, convention) lui parviennent toujours.
- ☐ Jamais toucher au Palier gratuit / à la Tarification / aux Comptes staff sans validation de Léandre.
- ☐ Un bounce générique (souvent un filtrage anti-spam ponctuel, ex. Orange/Wanadoo) n'est pas forcément une adresse morte — ne pas la considérer comme définitivement invalide sans vérifier.
- ☐ La suppression d'un utilisateur est une anonymisation **irréversible** — en cas d'abus, **bloquer** d'abord (réversible).
- ☐ Le prix suggéré par une formule tarifaire n'est qu'indicatif — toujours vérifier le prix réellement enregistré avant de facturer.

---

## Glossaire des statuts

**Prospect** : à_contacter · contacté · relance · rdv · gagné · perdu · ne_plus_contacter
**Devis** : envoyé · accepté · refusé · expiré
**Facture** : émise · déposée_chorus · payée
**Commune** : statut client = active · suspendue · résiliée ; forfait = Gratuit · Version complète (ou personnalisé module par module)
