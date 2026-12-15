// worker/src/lib/export-personnel.ts
// « Mes données » (RGPD art. 15 accès et art. 20 portabilité) : tout ce qui est rattaché au compte
// d'un habitant, en un fichier JSON lisible. Remplace l'export du 2026-08, qui ne couvrait que 19
// tables (refait le 2026-12-15 : il oubliait l'Entraide, le quiz, les lois, la Mémoire du village…).
// Règles :
//   - colonnes reprises de l'export de commune (TABLES, jamais select=*) : un secret n'y entre
//     jamais par accident ; on retire seulement les colonnes qui désignent UNE AUTRE personne
//     (qui a validé, modéré, masqué…) et la colonne propriétaire elle-même (redondante) ;
//   - Entraide : seuls les messages ENVOYÉS par l'habitant (les messages reçus sont écrits par
//     l'autre personne) ; parrainage : jamais l'identité ni la commune du proche (CLAUDE.md, règle 2) ;
//   - lignes de TOUTES les communes pour ce compte : les jeux joués ailleurs (jeux_ailleurs.ts) sont
//     enregistrés chez la commune visitée mais restent les données de la personne ;
//   - limite de 50 sous-requêtes du Worker : une requête par thème, les tables embarquées depuis
//     users par leur clé étrangère (« table!colonne(…) »), soit 7 requêtes pour ~55 tables. Si un
//     thème échoue (migration pas encore passée…), ses tables sont relues une à une dans un budget ;
//     ce qui reste illisible est NOMMÉ dans « incomplet », jamais rendu vide en silence.
// Inventaire : toute colonne « REFERENCES users » des migrations doit figurer ici (SOURCES,
// AUTRES_PERSONNES ou NON_INCLUS_PERSONNEL) — vérifié par worker/test/export-personnel.test.ts.
import { supabaseSelect } from '../db';
import { TABLES, TABLES_A_PART } from '../backoffice/export-commune';

// Colonnes qui désignent une autre personne que l'habitant : jamais dans son export.
export const AUTRES_PERSONNES = new Set([
  'reponse_par', 'valide_par', 'decide_par', 'masque_par', 'cree_par', 'signale_par', 'ajoute_par',
  'filleul_id', 'filleul_commune_id',
  'porteur_id', 'porteur_commune_id', // objet voyageur : le joueur qui le porte en ce moment
]);

export type Section =
  | 'contenus_publies' | 'participation' | 'jeux_et_recompenses'
  | 'signalements_effectues' | 'moderation_vous_concernant' | 'traces_et_consentements';

type Source = {
  section: Section;
  proprietaire: string;   // colonne qui relie la ligne au compte (clé étrangère vers users.id)
  libelle: string;        // phrase affichée dans la légende du fichier
  colonnes?: string;      // si la table n'est pas dans l'export de commune
  contexte?: string;      // table embarquée pour rendre la ligne lisible (nom du village…)
};

export const SOURCES: Record<string, Source> = {
  // Ce que l'habitant a écrit ou publié
  articles: { section: 'contenus_publies', proprietaire: 'auteur_id', libelle: 'Actualités que vous avez rédigées' },
  messages_mairie: { section: 'contenus_publies', proprietaire: 'auteur_id', libelle: "Messages de la mairie que vous avez affichés en haut de l'accueil" },
  sondages: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Sondages que vous avez créés' },
  posts: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Vos messages sur le Mur des voisins' },
  comments: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Vos commentaires sur le Mur des voisins' },
  alertes: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Vos signalements et avis « perdu / trouvé », avec la réponse de la mairie' },
  coups_de_main: { section: 'contenus_publies', proprietaire: 'user_id', libelle: "Vos annonces d'entraide" },
  coups_de_main_messages: {
    section: 'contenus_publies', proprietaire: 'user_id', colonnes: 'id,annonce_id,interet_id,texte,lu_at,masque,created_at',
    libelle: "Messages que vous avez envoyés dans les conversations de l'Entraide (lu_at : lu par votre correspondant)",
  },
  events: { section: 'contenus_publies', proprietaire: 'user_id', libelle: "Événements que vous avez ajoutés à l'agenda" },
  chasses_tresor: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Parcours et chasses au trésor que vous avez créés' },
  photos_enigmes: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Énigmes photo que vous avez proposées' },
  geocachettes: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Géocachettes que vous avez cachées' },
  geocachettes_objets: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Objets voyageurs que vous avez créés (où ils sont et le chemin parcouru)' },
  photos_du_jour: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Vos photos du jour' },
  souvenirs: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Vos récits dans la Mémoire du village' },
  annuaire: { section: 'contenus_publies', proprietaire: 'user_id', libelle: "Fiches de l'annuaire que vous avez créées" },
  bulletin_municipal: { section: 'contenus_publies', proprietaire: 'auteur_id', libelle: 'Bulletins municipaux que vous avez rédigés' },
  bulletin_propositions: { section: 'contenus_publies', proprietaire: 'auteur_id', libelle: 'Vos propositions pour le bulletin' },
  bulletin_rubriques: { section: 'contenus_publies', proprietaire: 'auteur_id', libelle: 'Vos rubriques du bulletin' },
  lois_commentaires: { section: 'contenus_publies', proprietaire: 'user_id', libelle: 'Vos commentaires sur les lois' },
  avis_application: { section: 'contenus_publies', proprietaire: 'user_id', libelle: "Votre avis sur l'application" },

  // Ce que l'habitant a fait sur le contenu des autres
  votes: { section: 'participation', proprietaire: 'user_id', libelle: 'Vos votes aux sondages' },
  article_sondage_votes: { section: 'participation', proprietaire: 'user_id', libelle: 'Vos votes aux sondages des actualités' },
  alerte_soutiens: { section: 'participation', proprietaire: 'user_id', libelle: 'Signalements que vous avez soutenus (« moi aussi »)' },
  reactions: { section: 'participation', proprietaire: 'user_id', libelle: 'Vos réactions sur le Mur des voisins' },
  coups_de_main_interets: { section: 'participation', proprietaire: 'user_id', libelle: "Annonces d'entraide qui vous ont intéressé" },
  coups_de_main_reactions: { section: 'participation', proprietaire: 'user_id', libelle: "Vos réactions aux annonces d'entraide" },
  event_attendees: { section: 'participation', proprietaire: 'user_id', libelle: 'Événements auxquels vous avez dit « Je viens »' },
  participations_citoyennes: { section: 'participation', proprietaire: 'user_id', libelle: 'Votre présence aux actions citoyennes' },
  photo_likes: { section: 'participation', proprietaire: 'user_id', libelle: "Photos du jour que vous avez aimées" },
  photo_validations: { section: 'participation', proprietaire: 'user_id', libelle: 'Photos du jour que vous avez validées' },
  bulletin_proposition_soutiens: { section: 'participation', proprietaire: 'user_id', libelle: 'Propositions du bulletin que vous avez soutenues' },
  lois_votes: { section: 'participation', proprietaire: 'user_id', libelle: 'Votre avis sur les lois (pour / contre)' },
  reponses_question_jour: { section: 'participation', proprietaire: 'user_id', libelle: 'Vos réponses à la question du jour' },
  quiz_parties: { section: 'participation', proprietaire: 'user_id', libelle: 'Vos parties du quiz du jour' },
  annuaire_responsables: { section: 'participation', proprietaire: 'user_id', libelle: "Fiches de l'annuaire dont vous êtes (ou avez demandé à être) responsable" },

  // Points, badges, jeux (y compris dans d'autres communes)
  badges_obtenus: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Badges de la plateforme obtenus' },
  user_badges_citoyens: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Badges de votre commune obtenus', contexte: 'badges_citoyens(nom)' },
  badges_parcours: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Badges de parcours obtenus (village et parcours joués)' },
  points_citoyens_history: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Historique de vos points de participation citoyenne' },
  progressions_chasse: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Étapes de parcours validées, dans votre commune ou ailleurs', contexte: 'communes(nom)' },
  enigme_reussites: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Énigmes photo trouvées, dans votre commune ou ailleurs', contexte: 'communes(nom)' },
  geocachettes_objets_etapes: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Objets voyageurs que vous avez déposés dans une géocachette, dans votre commune ou ailleurs (nom inscrit au trajet)' },
  geocachettes_trouvailles: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Géocachettes trouvées, dans votre commune ou ailleurs (nom inscrit au registre)', contexte: 'communes!commune_id(nom)' },
  parrainages: { section: 'jeux_et_recompenses', proprietaire: 'parrain_id', libelle: 'Proches que vous avez invités (sans leur nom ni leur commune)' },
  mur_activite_jour: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Votre activité quotidienne sur le Mur (limites anti-abus des points)' },
  photo_jour_publications: { section: 'jeux_et_recompenses', proprietaire: 'user_id', libelle: 'Vos publications de photo du jour (limite quotidienne)' },

  // Signalements faits par l'habitant (règle 4)
  mur_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Messages du Mur que vous avez signalés' },
  mur_commentaires_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Commentaires du Mur que vous avez signalés' },
  enigme_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Énigmes photo que vous avez signalées' },
  geocachettes_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Géocachettes que vous avez signalées' },
  geocachettes_objets_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Objets voyageurs que vous avez signalés' },
  photo_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Photos du jour que vous avez signalées' },
  souvenir_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Récits que vous avez signalés' },
  lois_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Commentaires sur les lois que vous avez signalés' },
  publications_signalements: { section: 'signalements_effectues', proprietaire: 'user_id', libelle: 'Publications (actualités, événements) que vous avez signalées' },

  // Décisions de la mairie qui concernent l'habitant (DSA art. 17)
  moderation_decisions: { section: 'moderation_vous_concernant', proprietaire: 'habitant_id', libelle: 'Décisions de modération vous concernant, avec leur motif' },

  // Traces techniques et consentements
  acceptations_cgu: { section: 'traces_et_consentements', proprietaire: 'user_id', libelle: "Vos acceptations des conditions d'utilisation (preuve conservée)" },
  chartes_lues: { section: 'traces_et_consentements', proprietaire: 'user_id', libelle: 'Chartes de publication que vous avez lues' },
  connexions_journalieres: { section: 'traces_et_consentements', proprietaire: 'user_id', libelle: 'Jours où vous vous êtes connecté (série de connexions)' },
  articles_lus_par_utilisateur: { section: 'traces_et_consentements', proprietaire: 'user_id', libelle: 'Actualités que vous avez lues (points de lecture)' },
  lois_lues_par_utilisateur: { section: 'traces_et_consentements', proprietaire: 'user_id', libelle: 'Lois que vous avez lues (points de lecture)' },
  exports_rgpd_donnees: { section: 'traces_et_consentements', proprietaire: 'user_id', libelle: 'Vos demandes de ce fichier' },
};

// Profil : la ligne du compte (colonnes de l'export de commune, sauf l'identifiant technique qui
// relie les comptes d'une même personne dans plusieurs communes).
export const COLONNES_PROFIL = TABLES.users.split(',').filter((c) => c !== 'personne_id').join(',');

// Rattaché au compte mais non remis, chaque fois avec sa raison (le test d'inventaire lit ce texte).
export const NON_INCLUS_PERSONNEL: Record<string, string> = {
  'secrets de sécurité': "mot de passe chiffré, jetons de connexion et de réinitialisation (login_tokens, password_reset_tokens, "
    + "refresh_tokens), codes de double authentification et appareils de confiance (codes_connexion, appareils_confiance), "
    + "abonnements aux notifications (push_subscriptions) : les remettre affaiblirait la protection de votre compte",
  "messages reçus dans l'Entraide": "écrits par votre correspondant, ce sont ses données ; vous les retrouvez dans la "
    + "conversation, dans l'application",
  'personnes désignées dans vos données': "identité du proche invité (parrainage) et des membres de la mairie qui ont validé, "
    + "répondu ou modéré : seule la décision et sa date vous sont remises",
  'actions faites au nom de la mairie': "badges créés pour la commune (badges_citoyens), lois ajoutées (lois), partages masqués "
    + "(partages_masques), demandes de changement de formule (demandes_formule), annonces de la plateforme lues "
    + "(annonces_plateforme_lues) : données de la commune, restituées à la mairie",
};

const SECTIONS: Section[] = [
  'contenus_publies', 'participation', 'jeux_et_recompenses',
  'signalements_effectues', 'moderation_vous_concernant', 'traces_et_consentements',
];

export function colonnesDe(table: string): string {
  const s = SOURCES[table];
  const base = s.colonnes ?? TABLES[table] ?? TABLES_A_PART[table];
  if (!base) throw new Error(`export personnel : colonnes inconnues pour ${table}`);
  const garde = base.split(',').filter((c) => c !== s.proprietaire && !AUTRES_PERSONNES.has(c));
  return [...garde, ...(s.contexte ? [s.contexte] : [])].join(',');
}

// Requête d'un thème : tables embarquées depuis la ligne du compte, chacune par SA clé étrangère
// (le « !colonne » lève l'ambiguïté quand une table pointe deux fois vers users).
export function selectSection(section: Section): string {
  return ['id', ...Object.keys(SOURCES).filter((t) => SOURCES[t].section === section)
    .map((t) => `${t}!${SOURCES[t].proprietaire}(${colonnesDe(t)})`)].join(',');
}

const DATE_DE = (l: any) => String(l.created_at ?? l.validee_at ?? l.obtenu_at ?? l.debloque_le ?? '');
const plusRecentDAbord = (lignes: any[]) => [...lignes].sort((a, b) => DATE_DE(b).localeCompare(DATE_DE(a)));

// Budget de relectures table par table quand un thème échoue (7 requêtes de base + 1 journal).
const BUDGET_SECOURS = 35;

export async function construireExportPersonnel(env: any, commune_id: string, user_id: string) {
  const incomplet: string[] = [];
  let budget = BUDGET_SECOURS;

  const lireProfil = async () => {
    try {
      const [ligne] = await supabaseSelect(env, 'users', {
        select: `${COLONNES_PROFIL},communes(nom)`, id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
      });
      return ligne ?? null;
    } catch (err) {
      console.warn('Export personnel : profil complet illisible, profil réduit', err);
      incomplet.push('profil (seules les informations essentielles ont pu être lues)');
      const [ligne] = await supabaseSelect(env, 'users', {
        select: 'nom,prenom,email,role,xp,niveau,created_at', id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
      });
      return ligne ?? null;
    }
  };

  const lireSection = async (section: Section) => {
    const tables = Object.keys(SOURCES).filter((t) => SOURCES[t].section === section);
    const resultat: Record<string, any[]> = {};
    try {
      const [ligne] = await supabaseSelect(env, 'users', {
        select: selectSection(section), id: `eq.${user_id}`, commune_id: `eq.${commune_id}`,
      });
      for (const t of tables) resultat[t] = plusRecentDAbord(ligne?.[t] ?? []);
      return resultat;
    } catch (err) {
      console.warn(`Export personnel : thème « ${section} » illisible d'un bloc, relecture table par table`, err);
    }
    for (const t of tables) {
      if (budget <= 0) { incomplet.push(t); resultat[t] = []; continue; }
      budget--;
      try {
        resultat[t] = plusRecentDAbord(await supabaseSelect(env, t, {
          select: colonnesDe(t), [SOURCES[t].proprietaire]: `eq.${user_id}`,
        }));
      } catch (err) {
        console.warn(`Export personnel : « ${t} » illisible`, err);
        incomplet.push(t);
        resultat[t] = [];
      }
    }
    return resultat;
  };

  const [profil, ...sections] = await Promise.all([lireProfil(), ...SECTIONS.map(lireSection)]);
  const { communes, ...identite } = (profil ?? {}) as any;

  return {
    export_genere_le: new Date().toISOString(),
    a_propos: "Données rattachées à votre compte Plateforme-Agora (RGPD, articles 15 et 20). Chaque rubrique est "
      + "expliquée dans « legende » ; ce qui n'est pas remis, et pourquoi, dans « non_inclus ».",
    commune: communes?.nom ?? null,
    profil: profil ? identite : null,
    ...Object.fromEntries(SECTIONS.map((s, i) => [s, sections[i]])),
    legende: Object.fromEntries(Object.entries(SOURCES).map(([t, s]) => [t, s.libelle])),
    non_inclus: NON_INCLUS_PERSONNEL,
    ...(incomplet.length ? {
      incomplet: {
        explication: "Ces rubriques n'ont pas pu être lues au moment de l'export. Réessayez plus tard ou écrivez à votre mairie.",
        rubriques: incomplet,
      },
    } : {}),
  };
}
