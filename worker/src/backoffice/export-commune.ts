// worker/src/backoffice/export-commune.ts
// Restitution des données d'une commune (DPA article 15.1, convention article 5 « export de ses
// données » avant l'arrêt du service) : tout ce que la commune a confié à la plateforme en tant que
// responsable du traitement, en deux formats :
//   - JSON (par défaut) : un seul fichier structuré, pour la portabilité vers un autre logiciel ;
//   - ZIP (?format=zip) : un CSV par table (lisible dans Excel), un LISEZ-MOI et le même JSON.
// Colonnes listées UNE PAR UNE (jamais select=*) : une colonne ajoutée plus tard n'est exportée
// que si on l'ajoute ici, donc jamais un secret par accident.
// Inventaire : toute table portant commune_id doit figurer dans TABLES, TABLES_A_PART ou
// NON_INCLUS — vérifié par worker/test/export-commune.test.ts, qui lit db/migrations et bloque le
// déploiement si une nouvelle table est oubliée (inventaire complété le 2026-12-14 : 22 tables
// apparues depuis celui du 2026-10-26 n'y figuraient pas).
// UNE SEULE requête Supabase pour TABLES (tables embarquées depuis communes via leur clé étrangère
// commune_id) : une requête par table dépassait la limite de 50 sous-requêtes par invocation
// Worker et l'export échouait en production (vécu le 2026-10-26). Les embarqués ne sont pas
// plafonnés par PostgREST (vérifié : 457 lignes d'une même table, toutes présentes).
import { Hono } from 'hono';
import { supabaseSelect, supabaseSelectTout, journaliser } from '../db';
import { backofficeMiddleware } from '../middleware/backoffice';
import { versCsv } from '../lib/csv';
import { creerZip } from '../lib/zip';

const app = new Hono();
app.use('*', backofficeMiddleware);

const COLONNES_COMMUNE = 'id,slug,nom,population,departement,lat,lng,couleur_theme,couleur_accent,logo_url,horaires_ouverture,permanences,'
  + 'telephone_mairie,email_mairie,contact_email,prochain_conseil_date,partage_regional,photo_jour_seuil_validations,'
  + 'photo_jour_max_par_jour,photo_jour_duree,rayon_validation_enigme,enigme_duree,mur_duree,espace_officiel,essai_mur_ouvert_le,created_at,'
  + 'referent_nom,referent_fonction,referent_email,referent_telephone';

export const TABLES: Record<string, string> = {
  users: 'id,nom,prenom,email,role,affichage_nom,avatar_url,photo_profil_url,banniere_url,created_at,consentement_rgpd_le,'
    + 'cgu_sous_traitance_acceptee_le,compte_supprime_le,avertissement_inactivite_le,bloque_le,bloque_motif,suspendu_jusqu_au,'
    + 'mur_suspendu_jusqu,mur_suspension_motif,personne_id,xp,niveau,'
    + 'streak_actuel,streak_record,derniere_connexion_streak,validations_donnees,signalements_confirmes,enigmes_trouvees,'
    + 'etapes_chasse_validees,chasses_terminees,streak_exploration_actuel,streak_exploration_record,derniere_action_exploration,'
    + 'articles_lus,evenements_crees,evenements_reussis,score_citoyen,streak_participation_actuel,streak_participation_record,'
    + 'streak_mensuel_citoyen_actuel,dernier_mois_action_citoyenne,parrainages_valides,parrainages_communes,quiz_serie,'
    + 'quiz_dernier_jour,appli_installee_le,notif_articles,notif_chasses,notif_enigmes,notif_mur,'
    + 'notif_thermo,notif_agenda,notif_entraide,notif_meteo,notif_signalements,notif_vigilance,notif_dechets,notif_perdus',
  onglets_config: 'id,cle,actif,offert_jusqu_au,created_at',
  dechets_config: 'id,type,jour_semaine,frequence,couleur,created_at',
  dechets_exceptions: 'id,date,libelle,couleur,created_at',
  conseil_membres: 'id,nom,prenom,fonction,profession,contact,photo_url,ordre,created_at',
  messages_mairie: 'id,auteur_id,texte,fin_le,created_at',
  articles: 'id,auteur_id,section,titre,contenu_html,categorie,fichier_pv_url,fichier_pv_type,archive,fiche_id,statut,partage_autour,'
    + 'created_at,updated_at',
  article_images: 'id,article_id,url,ordre,texte_alternatif,created_at',
  article_sondages: 'id,article_id,question,multi_choix,closes_at,created_at',
  article_sondage_choix: 'id,sondage_id,label,ordre',
  article_sondage_votes: 'id,sondage_id,choix_id,user_id,created_at',
  articles_lus_par_utilisateur: 'id,article_id,user_id,created_at',
  sondages: 'id,user_id,question,type,closes_at,created_at',
  choix_sondage: 'id,sondage_id,label,ordre',
  votes: 'id,sondage_id,choix_id,user_id,created_at',
  alertes: 'id,user_id,nature,titre,description,lat,lng,statut,urgent,reponse_officielle,reponse_par,reponse_le,archive,created_at',
  alerte_images: 'id,alerte_id,url,ordre,texte_alternatif,created_at',
  alerte_soutiens: 'id,alerte_id,user_id,created_at',
  alertes_meteo: 'id,type,niveau,debut,fin,origine,created_at',
  posts: 'id,user_id,contenu,photo_url,statut,masque_auto,created_at',
  comments: 'id,post_id,user_id,contenu,statut,masque_auto,created_at',
  reactions: 'id,post_id,user_id,type,created_at',
  mur_signalements: 'id,post_id,user_id,created_at',
  mur_commentaires_signalements: 'id,comment_id,user_id,created_at',
  mur_activite_jour: 'id,user_id,jour,nb_messages,xp_attribue,created_at',
  coups_de_main: 'id,user_id,type,titre,description,categorie,contact,prix,disponibilites,pourvu,photo_url,photo_texte_alternatif,expires_at,created_at',
  coups_de_main_interets: 'id,annonce_id,user_id,message,conversation_fermee,created_at',
  coups_de_main_reactions: 'id,annonce_id,user_id,emoji,created_at',
  events: 'id,user_id,titre,description,lieu,lat,lng,date_debut,date_fin,photo_url,photo_texte_alternatif,officiel,type_action,necessite_validation_presence,'
    + 'seuil_succes_atteint,partage_autour,fiche_id,statut,created_at',
  event_attendees: 'id,event_id,user_id,actif,contact_telephone,contact_email,created_at',
  participations_citoyennes: 'id,event_id,user_id,statut,scan_le,scan_lat,scan_lng,hors_geofence,valide_par,valide_le,contestee_le,'
    + 'points_attribues,celebration_vue_le,created_at',
  points_citoyens_history: 'id,user_id,event_id,alerte_id,type_mouvement,type_action,montant,raison,valide_par,created_at',
  paliers_citoyens: 'id,seuil,nom,ordre,created_at',
  badges_citoyens: 'id,cle,nom,description,type,declencheur,valeur_seuil,visuel_url,actif,ordre,cree_par,created_at',
  user_badges_citoyens: 'id,user_id,badge_id,debloque_le',
  badges_obtenus: 'id,user_id,cle_badge,obtenu_at',
  chasses_tresor: 'id,user_id,titre,description,actif,brouillon,mode,rayon_metres,couverture_url,badge_nom,badge_icone,badge_metal,'
    + 'badge_phrase,created_at',
  etapes_chasse: 'id,chasse_id,ordre,titre,indice,lat,lng,type_contenu,contenu,photo_url,photo_texte_alternatif,enigme_reponse,created_at',
  progressions_chasse: 'id,chasse_id,etape_id,user_id,validee_at',
  photos_enigmes: 'id,user_id,url,lat,lng,indice,statut,created_at',
  enigme_reussites: 'id,enigme_id,user_id,distance_metres,created_at',
  enigme_signalements: 'id,enigme_id,user_id,created_at',
  // Géocachettes (migration 138) : jamais le code de l'étiquette (il prouve la trouvaille, comme un QR de validation).
  geocachettes: 'id,user_id,nom,histoire,indice,taille,difficulte,en_famille,accessible,courte,badge_emoji,lat,lng,releve_lat,releve_lng,precision_metres,'
    + 'photo_url,photo_description,statut,validation,motif_refus,decide_le,engagement_le,created_at,updated_at',
  photos_du_jour: 'id,user_id,url,legende,date_publication,statut,libre_de_droit,force_deflout,created_at',
  photo_jour_publications: 'id,user_id,date_publication,created_at',
  photo_likes: 'id,photo_id,user_id,created_at',
  photo_validations: 'id,photo_id,user_id,created_at',
  photo_signalements: 'id,photo_id,user_id,created_at',
  souvenirs: 'id,user_id,titre,recit,theme,audio_url,transcription,transcription_statut,statut,personne_nom,personne_date_naissance,personne_date_deces,created_at',
  souvenir_images: 'id,souvenir_id,url,ordre,texte_alternatif,created_at',
  souvenir_signalements: 'id,souvenir_id,user_id,created_at',
  annuaire: 'id,user_id,nom,categorie,description,telephone,email,site_web,logo_url,publications_suspendues_jusqu,'
    + 'publications_suspension_motif,created_at',
  annuaire_documents: 'id,fiche_id,url,type,nom_original,ordre,created_at',
  annuaire_responsables: 'id,fiche_id,user_id,statut,valide_par,valide_le,created_at',
  publications_signalements: 'id,article_id,event_id,user_id,created_at',
  moderation_decisions: 'id,type,article_id,event_id,fiche_id,post_id,comment_id,habitant_id,motif,precision,extrait,jusqu_au,'
    + 'decide_par,auteur_prevenu,created_at',
  partages_masques: 'id,article_id,event_id,masque_par,created_at',
  chartes_lues: 'id,user_id,version,created_at',
  bulletin_municipal: 'id,auteur_id,titre,contenu_html,statut,publie_at,created_at',
  bulletin_propositions: 'id,bulletin_id,auteur_id,titre,contenu_html,created_at',
  bulletin_proposition_soutiens: 'id,proposition_id,user_id,created_at',
  bulletin_rubriques: 'id,auteur_id,nom_auteur,titre,contenu_html,statut,created_at',
  lois_commentaires: 'id,loi_id,user_id,contenu,masque,created_at',
  lois_votes: 'id,loi_id,user_id,position,created_at',
  lois_lues_par_utilisateur: 'id,loi_id,user_id,created_at',
  lois_signalements: 'id,commentaire_id,user_id,created_at',
  reponses_question_jour: 'id,user_id,jour,choix,created_at',
  quiz_parties: 'id,user_id,jour,reponses,score,created_at',
  avis_application: 'id,user_id,note,commentaire,created_at,updated_at',
  connexions_journalieres: 'id,user_id,jour,created_at',
  exports_rgpd_donnees: 'id,user_id,created_at',
  acceptations_cgu: 'id,user_id,version,canal,empreinte_sha256,nom_affiche,email,role,ip,user_agent,accuse_envoye_a,accuse_email_id,'
    + 'created_at',
};

// Tables reliées DEUX fois à communes (leur embarquement depuis communes serait ambigu et ferait
// échouer TOUTE la requête unique ci-dessus) : lues à part, filtrées sur commune_id.
//   - parrainages : commune du parrain ; JAMAIS filleul_id ni filleul_commune_id (CLAUDE.md, règle 2,
//     exception parrainage : on ne révèle ni le nom ni la commune du proche invité) ;
//   - badges_parcours : commune du joueur ; commune_parcours_id = le village du parcours joué ;
//   - geocachettes_trouvailles / _signalements : commune de la cachette ; commune_joueur_id = celle du joueur.
export const TABLES_A_PART: Record<string, string> = {
  parrainages: 'id,parrain_id,meme_commune,premier_habitant,statut,xp_attribue,xp_parrain,rang,created_at,valide_le',
  badges_parcours: 'id,user_id,type,chasse_id,nom,icone,metal,phrase,village_nom,parcours_titre,rang,niveau,ameliore_le,created_at',
  // Géocachettes (migration 138) : commune de la cachette ; commune_joueur_id (village du joueur venu
  // d'ailleurs) n'est pas remis : c'est une donnée d'une autre commune.
  geocachettes_trouvailles: 'id,geocachette_id,user_id,nom_registre,distance_metres,premier,created_at',
  geocachettes_signalements: 'id,geocachette_id,user_id,type,created_at',
  // Objets voyageurs (migration 139). Objets : commune de la personne qui les a créés, jamais le code de
  // l'étiquette ni le porteur du moment (souvent le compte d'une autre commune). Étapes et
  // signalements : commune de la cachette (étapes) ou de l'objet (signalements) ; commune_joueur_id
  // n'est pas remis.
  geocachettes_objets: 'id,user_id,nom,mission,emoji,statut,geocachette_id,distance_metres,nb_depots,created_at,updated_at',
  geocachettes_objets_etapes: 'id,objet_id,geocachette_id,user_id,depart,nom_porteur,nom_cachette,commune_nom,lat,lng,distance_metres,recompense,created_at',
  geocachettes_objets_signalements: 'id,objet_id,user_id,created_at',
};

// Chaque table liée à une commune et non exportée y est NOMMÉE (le test d'inventaire le vérifie).
export const NON_INCLUS: Record<string, string> = {
  'secrets de sécurité': 'mots de passe chiffrés, jetons de connexion et de réinitialisation (login_tokens, password_reset_tokens, '
    + 'refresh_tokens, activations_libres), codes de double authentification et appareils de confiance (codes_connexion, '
    + "appareils_confiance), liens d'accord du maire (demandes_accord_maire), abonnements aux notifications (push_subscriptions), "
    + "codes des QR de validation, codes d'invitation personnels",
  'journaux de sécurité': 'tentatives de connexion (tentatives_connexion), conservées brièvement pour la protection des comptes',
  'correspondance privée entre habitants': "conversations de l'Entraide (coups_de_main_messages) : visibles des deux seules "
    + "personnes concernées, jamais remises à la mairie ; la mairie ne voit qu'un message signalé, dans l'application",
  'données commerciales du Prestataire': 'prospection, devis, factures, avoirs, convention, prix, forfait, documents contractuels '
    + 'et suivi des relances (prospects, devis, factures, avoirs, conventions, dpa_communes, documents_commune, demandes_formule, '
    + 'taches_suivi, desinscriptions_email, churn_events, sequence_emails_sent, activation_events, annonces_plateforme_lues)',
  'copies de sources publiques': "portrait de la commune et monuments (decouvertes_communes, depuis Wikipédia et la base Mérimée), "
    + "événements des offices de tourisme (evenements_tourisme_cache, depuis DATAtourisme) : rechargés depuis leur source",
  'clés de stockage internes': "identifiants techniques des fichiers ; l'adresse publique de chaque fichier est incluse",
};

// Une ligne par fichier dans le LISEZ-MOI du ZIP, pour qu'une mairie s'y retrouve sans connaître
// les noms techniques. Toute table de TABLES / TABLES_A_PART doit avoir sa description (test).
export const DESCRIPTIONS: Record<string, string> = {
  users: 'Comptes (habitants, élus, mairie) : identité, rôle, points, réglages de notification',
  onglets_config: "Modules activés dans l'application",
  dechets_config: 'Calendrier des collectes de déchets',
  dechets_exceptions: 'Exceptions au calendrier des collectes (jours fériés…)',
  conseil_membres: 'Membres du conseil municipal',
  messages_mairie: "Messages de la mairie affichés en haut de l'accueil",
  articles: 'Actualités (mairie, associations, commerces)',
  article_images: 'Photos des actualités',
  article_sondages: 'Sondages joints aux actualités',
  article_sondage_choix: 'Choix proposés dans ces sondages',
  article_sondage_votes: 'Votes à ces sondages',
  articles_lus_par_utilisateur: 'Lectures des actualités',
  sondages: 'Sondages (ex-Thermomètre)',
  choix_sondage: 'Choix proposés dans les sondages',
  votes: 'Votes aux sondages',
  alertes: 'Signalements et avis « perdu / trouvé », avec la réponse de la mairie',
  alerte_images: 'Photos des signalements',
  alerte_soutiens: 'Soutiens (« moi aussi ») apportés aux signalements',
  alertes_meteo: 'Vigilances météo reçues',
  posts: 'Messages du Mur des voisins',
  comments: 'Commentaires du Mur des voisins',
  reactions: 'Réactions aux messages du Mur',
  mur_signalements: 'Signalements de messages du Mur',
  mur_commentaires_signalements: 'Signalements de commentaires du Mur',
  mur_activite_jour: "Activité quotidienne sur le Mur (limites anti-abus)",
  coups_de_main: "Annonces d'entraide (Coups de main)",
  coups_de_main_interets: 'Personnes intéressées par une annonce',
  coups_de_main_reactions: 'Réactions aux annonces',
  events: 'Agenda : événements',
  event_attendees: 'Inscriptions aux événements (« Je viens »)',
  participations_citoyennes: 'Présences validées aux actions citoyennes',
  points_citoyens_history: 'Historique des points de participation citoyenne',
  paliers_citoyens: 'Paliers de participation citoyenne',
  badges_citoyens: 'Badges créés par la commune',
  user_badges_citoyens: 'Badges de la commune obtenus par les habitants',
  badges_obtenus: 'Badges de la plateforme obtenus par les habitants',
  chasses_tresor: 'Parcours et chasses au trésor',
  etapes_chasse: 'Étapes des parcours',
  progressions_chasse: 'Étapes validées par les joueurs',
  photos_enigmes: 'Énigmes photo',
  enigme_reussites: 'Énigmes photo trouvées',
  enigme_signalements: 'Signalements d’énigmes photo',
  geocachettes: 'Géocachettes cachées par les habitants (sans le code de leur étiquette)',
  geocachettes_trouvailles: 'Registre des géocachettes trouvées',
  geocachettes_signalements: 'Signalements de géocachettes (inadaptée, disparue, abîmée)',
  geocachettes_objets: 'Objets voyageurs créés par les habitants (sans le code de leur étiquette)',
  geocachettes_objets_etapes: 'Étapes des objets voyageurs déposés dans les géocachettes de la commune',
  geocachettes_objets_signalements: 'Signalements d’objets voyageurs',
  photos_du_jour: 'Photos du jour',
  photo_jour_publications: 'Publications de photos du jour (limite quotidienne)',
  photo_likes: "« J'aime » sur les photos du jour",
  photo_validations: 'Validations des photos du jour',
  photo_signalements: 'Signalements de photos du jour',
  souvenirs: 'Mémoire du village : récits',
  souvenir_images: 'Photos des récits',
  souvenir_signalements: 'Signalements de récits',
  annuaire: "Annuaire : fiches (services, associations, commerces, artisans)",
  annuaire_documents: 'Documents joints aux fiches de l’annuaire',
  annuaire_responsables: 'Responsables des fiches de l’annuaire',
  publications_signalements: 'Signalements de publications des associations et commerces',
  moderation_decisions: 'Décisions de modération de la mairie, avec leur motif',
  partages_masques: "Actualités de communes voisines masquées par la mairie",
  chartes_lues: 'Lectures de la charte de publication',
  bulletin_municipal: 'Bulletins municipaux',
  bulletin_propositions: 'Propositions des habitants pour le bulletin',
  bulletin_proposition_soutiens: 'Soutiens à ces propositions',
  bulletin_rubriques: 'Rubriques du bulletin',
  lois_commentaires: 'Lois : commentaires des habitants',
  lois_votes: 'Lois : avis des habitants',
  lois_lues_par_utilisateur: 'Lois : lectures',
  lois_signalements: 'Lois : signalements de commentaires',
  reponses_question_jour: 'Réponses à la question du jour',
  quiz_parties: 'Parties du quiz du village',
  avis_application: "Avis des habitants sur l'application",
  connexions_journalieres: 'Jours de connexion (série de connexion)',
  exports_rgpd_donnees: 'Demandes d’export de leurs données par les habitants',
  acceptations_cgu: "Acceptations des conditions d'utilisation (preuves)",
  parrainages: "Invitations de proches (sans l'identité ni la commune du proche invité)",
  badges_parcours: 'Badges de parcours obtenus par les habitants',
};

type Export = {
  commune: Record<string, any>;
  tables: Record<string, any[]>;
  nombreLignes: Record<string, number>;
  total: number;
};

async function chargerExport(env: any, communeId: string): Promise<Export | null> {
  const embarques = Object.entries(TABLES).map(([table, colonnes]) => `${table}(${colonnes})`).join(',');
  const [ligne] = await supabaseSelect(env, 'communes', { select: `${COLONNES_COMMUNE},${embarques}`, id: `eq.${communeId}` });
  if (!ligne) return null;

  const commune: Record<string, any> = {};
  const tables: Record<string, any[]> = {};
  for (const [cle, valeur] of Object.entries(ligne)) {
    if (cle in TABLES) tables[cle] = (valeur as any[]) ?? [];
    else commune[cle] = valeur;
  }
  const aPart = await Promise.all(Object.entries(TABLES_A_PART).map(async ([table, colonnes]) =>
    [table, await supabaseSelectTout(env, table, { select: colonnes, commune_id: `eq.${communeId}`, order: 'created_at.asc' })] as const));
  for (const [table, lignes] of aPart) tables[table] = lignes;

  const nombreLignes = Object.fromEntries(Object.entries(tables).map(([t, l]) => [t, l.length]));
  const total = Object.values(nombreLignes).reduce((a, b) => a + b, 0);
  return { commune, tables, nombreLignes, total };
}

function contenuJson(e: Export) {
  return {
    format: 'Plateforme-Agora — restitution des données de la commune',
    version: 2,
    genere_le: new Date().toISOString(),
    commune: e.commune,
    note: "Données traitées par Plateforme-Agora pour le compte de la commune (responsable du traitement). Les photos, "
      + "documents et enregistrements audio sont désignés par leur adresse : ils restent téléchargeables à ces adresses "
      + 'tant que les données ne sont pas supprimées. Les identifiants (user_id, auteur_id…) renvoient à la table users.',
    non_inclus: NON_INCLUS,
    nombre_lignes: e.nombreLignes,
    tables: e.tables,
  };
}

// Cellule de tableur : objets en JSON, booléens en oui/non, et protection contre l'injection de
// formule (un texte d'habitant commençant par = + - @ serait exécuté par Excel à l'ouverture).
function cellule(v: unknown): unknown {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(v)) return "'" + v;
  return v;
}

function csvTable(lignes: any[], colonnes: string): string {
  const cols = colonnes.split(',');
  return versCsv(
    lignes.map((l) => Object.fromEntries(cols.map((c) => [c, cellule(l[c])]))),
    cols.map((c) => ({ cle: c, titre: c })),
  );
}

function lisezMoi(e: Export, date: string): string {
  const toutes = { ...TABLES, ...TABLES_A_PART };
  const lignes = Object.keys(toutes)
    .map((t) => `  tables/${t}.csv — ${DESCRIPTIONS[t] ?? ''} (${e.nombreLignes[t] ?? 0} ligne(s))`);
  return [
    `Données de la commune de ${e.commune.nom}`,
    `Restitution générée par Plateforme-Agora le ${date}.`,
    '',
    "Ce dossier contient tout ce que la commune a confié à la plateforme, en tant que responsable du traitement",
    '(convention, article 5 ; contrat de sous-traitance des données, article 15.1).',
    '',
    'OUVRIR LES FICHIERS',
    '  Les fichiers .csv s’ouvrent dans Excel ou LibreOffice (séparateur : point-virgule, encodage UTF-8).',
    '  donnees-completes.json contient les mêmes données dans un seul fichier, pour les reprendre dans un autre logiciel.',
    '  Les identifiants (user_id, auteur_id, valide_par…) renvoient à la colonne id du fichier tables/users.csv.',
    '  Les photos, documents et enregistrements audio sont désignés par leur adresse internet : ils restent',
    '  téléchargeables à ces adresses tant que les données ne sont pas supprimées.',
    '  Une cellule de texte qui commençait par = + - ou @ est précédée d’une apostrophe (protection d’Excel).',
    '',
    'CONTENU',
    '  commune.csv — Fiche de la commune (coordonnées, couleurs, réglages)',
    ...lignes,
    '',
    'CE QUI N’EST PAS INCLUS, ET POURQUOI',
    ...Object.entries(NON_INCLUS).map(([quoi, detail]) => `  - ${quoi} : ${detail}`),
    '',
    `Total : ${e.total} ligne(s).`,
    '',
  ].join('\r\n');
}

app.get('/:communeId', async (c) => {
  const communeId = c.req.param('communeId');
  const enZip = c.req.query('format') === 'zip';
  let e: Export | null;
  try {
    e = await chargerExport(c.env, communeId);
  } catch (err) {
    // Réservé au staff : la cause renvoyée par Supabase ne cite que des noms de tables et de
    // colonnes (jamais une donnée), et dit tout de suite quoi corriger (migration non passée, etc.).
    console.error('Export des données de la commune impossible', err);
    const detail = String((err as Error)?.message ?? err).replace(/^Supabase select \w+: /, '').slice(0, 400);
    return c.json({ erreur: 'Export impossible', detail }, 500);
  }
  if (!e) return c.json({ erreur: 'Commune introuvable' }, 404);
  const aujourdhui = new Date().toISOString().slice(0, 10);

  await journaliser(c.env, c.get('staff_id'), 'export_donnees_commune',
    `${e.commune.nom} — ${e.total} ligne(s) — ${enZip ? 'ZIP (CSV + JSON)' : 'JSON'}`);
  const json = JSON.stringify(contenuJson(e), null, 2);

  if (!enZip) {
    return new Response(json, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="donnees-${e.commune.slug}-${aujourdhui}.json"`,
      },
    });
  }

  const toutes = { ...TABLES, ...TABLES_A_PART };
  const zip = await creerZip([
    { nom: 'LISEZ-MOI.txt', contenu: '﻿' + lisezMoi(e, aujourdhui) },
    { nom: 'commune.csv', contenu: csvTable([e.commune], COLONNES_COMMUNE) },
    ...Object.entries(toutes).map(([t, cols]) => ({ nom: `tables/${t}.csv`, contenu: csvTable(e.tables[t] ?? [], cols) })),
    { nom: 'donnees-completes.json', contenu: json },
  ]);
  return new Response(zip, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="donnees-${e.commune.slug}-${aujourdhui}.zip"`,
    },
  });
});

export default app;
