// worker/src/index.ts
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { origineAutorisee, protectionCsrf, limiterDebit } from './lib/securite';
import { tenantMiddleware } from './middleware/tenant';
import { jwtMiddleware } from './middleware/jwt';
import { requireOngletActif } from './middleware/onglet';
import { gardeEspaceExplorateurs } from './middleware/explorateurs';
import { transcrireSouvenirsEnAttente } from './lib/transcription';
import { nettoyerCoupsDeMainExpires, purgerPhotosDuJour, purgerEnigmes, purgerMur, cloturerActionsCiviques, purgerOrphelinsMemoire, relancerEcheancesFacturation, corrigerEmailsProspectsInvalides, verifierRelancesInactiviteProspection, verifierSequenceOnboardingCommunes, synchroniserEmailsRecusProspection, rafraichirContenuDemoBonvivre, envoyerBilansMensuelsCommunes, purgerTentativesConnexion, purgerExplorateursInactifs, purgerEchangesProspection, fermerOngletsOfferts, purgerJournalActivite, purgerDecisionsModeration } from './cron';
import { rappelerObjetsDansLesSacs } from './lib/geocachettes-objets';
import { synchroniserVigilanceMeteoFrance } from './lib/vigilance-meteofrance';
import { envoyerResumeMeteoMatinal } from './lib/notification-meteo';
import { envoyerRappelsDechets } from './lib/rappel-dechets';
import { purgerHabitantsInactifs } from './lib/comptes-inactifs';
import { purgerDoubleAuthentification } from './lib/double-authentification';

import auth from './auth';
import commune from './routes/commune';
import actus from './routes/actus';
import alertes from './routes/alertes';
import alertesMeteo from './routes/alertes_meteo';
import sondages from './routes/sondages';
import mur from './routes/mur';
import agenda from './routes/agenda';
import coupsDeMain from './routes/coups_de_main';
import chassesTresor from './routes/chasses_tresor';
import moderation from './routes/moderation';
import dechets from './routes/dechets';
import messagesMairie from './routes/messages_mairie';
import annoncesPlateforme from './routes/annonces_plateforme';
import profil from './routes/profil';
import rituels from './routes/rituels';
import push from './routes/push';
import enigmes from './routes/enigmes';
import geocachettes from './routes/geocachettes';
import jeuxAilleurs from './routes/jeux_ailleurs';
import conseilMembres from './routes/conseil_membres';
import annuaire from './routes/annuaire';
import bulletin from './routes/bulletin';
import journal from './routes/journal';
import photoDuJour from './routes/photo_du_jour';
import memoire from './routes/memoire';
import decouverte from './routes/decouverte';
import desinscription from './routes/desinscription';
import accordMaire from './routes/accord-maire';
import lois from './routes/lois';
import backoffice from './backoffice';
import liensCourts from './routes/liens_courts';
import { synchroniserToutesLesLois } from './lib/sync-lois';

const app = new Hono();

// CORS + CSRF : liste d'origines EXACTE, voir lib/securite.ts (jamais de endsWith/includes).
app.use('*', cors({
  origin: (origin, c) => (origineAutorisee(origin, c.env) ? origin : ''),
  credentials: true,
  maxAge: 600,
}));
app.use('*', protectionCsrf);

// Limite de tentatives (voir lib/securite.ts) — AVANT les app.route() concernés, sinon le
// handler répond avant que le middleware ne s'exécute. Strict = 5/min, large = 20/min, par IP.
for (const chemin of ['/backoffice/auth/login', '/:slug/auth/login']) {
  app.use(chemin, limiterDebit('LIMITEUR_STRICT', { parEmail: true }), limiterDebit('LIMITEUR_LARGE'));
}
// Formulaires qui envoient un email : stricts (protège aussi le quota Resend).
for (const chemin of ['/:slug/auth/mot-de-passe-oublie', '/backoffice/demande-contact', '/decouverte/communes/*', '/:slug/auth/login/*', '/backoffice/auth/login/*', '/backoffice/auth/demander-code']) {
  app.use(chemin, limiterDebit('LIMITEUR_STRICT'));
}
// Inscription et liens à jeton : larges (plusieurs habitants peuvent partager une connexion).
for (const chemin of ['/:slug/auth/register', '/:slug/auth/reinitialiser-mot-de-passe', '/:slug/auth/lien-connexion/*', '/:slug/auth/entrer-demo', '/:slug/jeux-ailleurs/communes', '/desinscription', '/accord-maire/*']) {
  app.use(chemin, limiterDebit('LIMITEUR_LARGE'));
}

// Découverte régionale — route publique, AVANT la résolution de tenant, sinon
// "decouverte" serait interprété à tort comme un slug de commune.
app.route('/decouverte', decouverte);

// Désinscription des emails de suivi (lien en bas des emails + bouton des messageries) — publique,
// hors commune, voir routes/desinscription.ts et lib/desinscription.ts.
app.route('/desinscription', desinscription);

// Accord du maire sur l'accord de sous-traitance RGPD, par lien personnel envoyé à la mairie —
// public, hors commune (la commune vient du jeton), voir routes/accord-maire.ts.
app.route('/accord-maire', accordMaire);

// Backoffice interne Juicy Solutions — transverse, hors résolution de tenant (mêmes raisons
// que /decouverte). Sa propre garde d'accès (scope 'backoffice') est appliquée dans ses routes.
app.route('/backoffice', backoffice);

// Liens courts pour QR code (voir liens_courts.ts) — "q" n'est pas un slug de commune, mêmes
// raisons que /decouverte et /backoffice ci-dessus.
app.route('/q', liensCourts);

// Résolution tenant : chaque route commence par /:slug/...
app.use('/:slug/*', tenantMiddleware);
// Espace Explorateurs (gens de passage) : rien d'autre que le compte et les jeux des villages.
app.use('/:slug/*', gardeEspaceExplorateurs);

// Auth (pas de JWT requis pour login, mais tenant résolu pour retrouver commune_id)
app.route('/:slug/auth', auth);

// Config commune (lecture publique, écriture admin)
app.route('/:slug/commune', commune);

// Modules métier — JWT vérifié AVANT le contrôle d'onglet (commune_id doit être défini)
app.use('/:slug/actus/*', jwtMiddleware);
app.route('/:slug/actus', actus);

app.use('/:slug/alertes/*', jwtMiddleware, requireOngletActif('alertes'));
app.route('/:slug/alertes', alertes);
app.route('/:slug/alertes-meteo', alertesMeteo);

app.use('/:slug/sondages/*', jwtMiddleware, requireOngletActif('thermometre'));
app.route('/:slug/sondages', sondages);

app.use('/:slug/mur/*', jwtMiddleware, requireOngletActif('mur'));
app.route('/:slug/mur', mur);

app.use('/:slug/agenda/*', jwtMiddleware, requireOngletActif('agenda'));
app.route('/:slug/agenda', agenda);

app.use('/:slug/coups-de-main/*', jwtMiddleware, requireOngletActif('coups_de_main'));
app.route('/:slug/coups-de-main', coupsDeMain);

app.use('/:slug/chasses-tresor/*', jwtMiddleware, requireOngletActif('chasse_tresor'));
app.route('/:slug/chasses-tresor', chassesTresor);

// Géocachettes (migration 138) : jeu de l'onglet Explorer, comme les chasses (même clé d'onglet).
app.use('/:slug/geocachettes/*', jwtMiddleware, requireOngletActif('chasse_tresor'));
app.route('/:slug/geocachettes', geocachettes);

// Modération : jamais désactivable, accès filtré par rôle dans la route elle-même
app.route('/:slug/moderation', moderation);

// Déchets : alimente le dashboard, pas d'onglet désactivable dédié
app.route('/:slug/dechets', dechets);

// Bandeau "Message de la mairie" de l'accueil : pas d'onglet désactivable dédié
app.route('/:slug/messages-mairie', messagesMairie);

// Annonces de Plateforme-Agora (nouveautés, maintenance, astuces), publiées depuis le backoffice
app.route('/:slug/annonces-plateforme', annoncesPlateforme);

// Mon profil (statistiques gamification)
app.use('/:slug/profil/*', jwtMiddleware, requireOngletActif('profil'));
app.route('/:slug/profil', profil);

// Rituels de l'accueil (question du jour, quiz du village — migration 129) : gratuits, pas d'onglet.
app.route('/:slug/rituels', rituels);

// Notifications push — pas de gating par onglet, l'utilisateur doit toujours pouvoir gérer ses abonnements
app.route('/:slug/push', push);

// Énigme photo (énigmes géolocalisées)
app.use('/:slug/enigmes/*', jwtMiddleware, requireOngletActif('enigmes'));
app.route('/:slug/enigmes', enigmes);

// Chasses et énigmes d'une AUTRE commune, avec son propre compte — seule exception encadrée à la
// règle « commune_id toujours extrait du JWT », voir l'en-tête de routes/jeux_ailleurs.ts.
app.use('/:slug/jeux-ailleurs/*', jwtMiddleware);
app.route('/:slug/jeux-ailleurs', jeuxAilleurs);

// Trombinoscope du conseil municipal (maire, adjoints, conseillers)
app.use('/:slug/conseil-membres/*', jwtMiddleware, requireOngletActif('conseil'));
app.route('/:slug/conseil-membres', conseilMembres);

// Lois & Projets de loi (national/européen, ajout manuel par la mairie)
app.use('/:slug/lois/*', jwtMiddleware, requireOngletActif('lois'));
app.route('/:slug/lois', lois);

// Annuaire citoyen
app.use('/:slug/annuaire/*', jwtMiddleware, requireOngletActif('annuaire'));
app.route('/:slug/annuaire', annuaire);

// Bulletin municipal
app.use('/:slug/bulletin/*', jwtMiddleware, requireOngletActif('bulletin'));
app.route('/:slug/bulletin', bulletin);

// Journal papier — ESSAI réservé au superadmin (contrôle dans la route), rien n'est écrit en base.
app.route('/:slug/journal', journal);

// Photo du jour
app.use('/:slug/photo-du-jour/*', jwtMiddleware, requireOngletActif('photo_du_jour'));
app.route('/:slug/photo-du-jour', photoDuJour);

// La mémoire du village (récits patrimoniaux : texte + photos + audio)
app.use('/:slug/memoire/*', jwtMiddleware, requireOngletActif('memoire'));
app.route('/:slug/memoire', memoire);

// Filet de sécurité : sans ça, toute exception non rattrapée dans une route (ex: colonne
// manquante en base, jamais migrée) remonte en 500 brut non-JSON — le frontend plante alors
// sur `res.json()` avant même de pouvoir afficher une erreur lisible.
app.onError((err, c) => {
  console.error(`Erreur non gérée sur ${c.req.method} ${c.req.path} :`, err);
  return c.json({ erreur: 'Erreur interne du serveur, réessaie dans un instant.' }, 500);
});

// Chaque tâche est isolée : une purge qui plante ne doit pas priver les communes de leurs relances.
async function executerIsolement(env: any, taches: ((env: any) => Promise<unknown>)[]) {
  for (const tache of taches) {
    try { await tache(env); } catch (e) { console.error(`Cron : échec de ${tache.name}`, e); }
  }
}

export default {
  fetch: app.fetch,
  async scheduled(event: any, env: any) {
    if (event.cron === '0 4 * * *') {
      await executerIsolement(env, [
        purgerPhotosDuJour, purgerEnigmes, purgerMur, cloturerActionsCiviques, purgerOrphelinsMemoire,
        relancerEcheancesFacturation, corrigerEmailsProspectsInvalides,
        synchroniserEmailsRecusProspection, purgerTentativesConnexion, purgerDoubleAuthentification,
        fermerOngletsOfferts, purgerJournalActivite,
      ]);
      // rafraichirContenuDemoBonvivre(env) désactivé le 2026-10-07 sur demande explicite — voir
      // la mémoire "Cron dates démo bonvivre" pour le pourquoi et comment le réactiver proprement.
      // Tri automatique des variantes A/B de l'email de prospection retiré le 2026-12-02 : plus
      // d'envoi de prospection en lot depuis le domaine (risque Spamhaus), donc plus rien à départager.
      // verifierRelancesInactiviteProspection et verifierSequenceOnboardingCommunes (relance
      // d'inactivité, séquence J+3/J+7/encouragement/proposition payante) désactivés le 2026-11-05 sur
      // demande explicite de Léandre : aucune relance automatique, pour protéger la réputation du
      // domaine (sorti de la liste noire Spamhaus le même jour) — il appelle lui-même les mairies qui
      // se connectent. Avant de les réactiver : réserver la séquence aux comptes de la mairie
      // (inclureCitoyen=false dans onboarding-drip.ts), sinon elle peut écrire à un simple habitant.
    } else if (event.cron === '0 */6 * * *') {
      await synchroniserToutesLesLois(env);
    } else if (event.cron === '0 6 * * *') {
      await envoyerResumeMeteoMatinal(env);
    } else if (event.cron === '0 * * * *') {
      // Purges des Explorateurs et des habitants inactifs (3 ans, lib/comptes-inactifs.ts) ici plutôt
      // qu'à 4 h, créneau déjà chargé : petits lots, une quinzaine de requêtes chacune au plus.
      // envoyerRappelsDechets n'agit qu'à 19 h heure de Paris (rappel des poubelles, migration 128).
      // transcrireSouvenirsEnAttente : souvenirs audio pas encore transcrits (accessibilité, migration 137),
      // 2 par passage au plus (lib/transcription.ts).
      // rappelerObjetsDansLesSacs : objets voyageurs restés 30 jours dans un sac (migration 139), 5 par passage.
      await executerIsolement(env, [synchroniserVigilanceMeteoFrance, purgerExplorateursInactifs, purgerHabitantsInactifs, envoyerRappelsDechets, transcrireSouvenirsEnAttente, rappelerObjetsDansLesSacs]);
    } else if (event.cron === '0 3 1 * *') {
      await executerIsolement(env, [purgerEchangesProspection, purgerDecisionsModeration, nettoyerCoupsDeMainExpires, envoyerBilansMensuelsCommunes]);
    } else {
      await nettoyerCoupsDeMainExpires(env);
    }
  },
};
