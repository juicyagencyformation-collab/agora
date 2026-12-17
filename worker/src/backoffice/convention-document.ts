// worker/src/backoffice/convention-document.ts
// Convention « Commune fondatrice », pré-remplie pour une commune (voir backoffice/conventions.ts).
// Texte de référence : celui rédigé et relu par Léandre le 2026-10-26 (Claude Docs), repris tel
// quel — seuls les blancs sont remplis depuis la fiche commune, les informations réunies auprès de
// la mairie et les paramètres de l'entreprise. Tout changement de fond du texte se fait ICI.
// Chaque valeur vient de la mairie ou de la base : TOUJOURS échappée.
import { NOMS_DEPARTEMENTS } from '../lib/regions';

function echapper(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]!));
}
const A_COMPLETER = (libelle = '……………') => `<span class="a-completer">${libelle}</span>`;
const ou = (v: unknown, libelle?: string) => (v === null || v === undefined || String(v).trim() === '' ? A_COMPLETER(libelle) : echapper(v));
const vide = (v: unknown) => v === null || v === undefined || String(v).trim() === '';

// — Champs reliés (2026-12-17) : chaque information venant de la mairie (formulaire par lien, ou
// panneau du DPA) est posée dans le texte sous la forme <span data-champ="cle">valeur</span>. Un texte
// réécrit à la main garde ces zones (nettoyerHtmlDocument les conserve, pour les clés connues
// seulement) ; à chaque génération, rafraichirChamps les remplace par la valeur ACTUELLE. Le texte
// personnalisé suit donc toujours ce que la mairie transmet, jusqu'à la signature qui fige tout.
// Le contenu d'un champ ne contient jamais d'autre <span> (sinon la zone serait mal délimitée).
export function champRelie(cle: string, html: string, manquant = false): string {
  return `<span${manquant ? ' class="a-completer"' : ''} data-champ="${cle}">${html}</span>`;
}
const ZONE_CHAMP = /<span\b[^>]*?\bdata-champ="([a-z_]+)"[^>]*>[\s\S]*?<\/span>/g;
export function rafraichirChamps(html: string, valeurs: Record<string, string>): string {
  return html.replace(ZONE_CHAMP, (zone, cle: string) => (Object.prototype.hasOwnProperty.call(valeurs, cle) ? valeurs[cle] : zone));
}
// Texte libre saisi au backoffice : échappé, une ligne vide = nouveau paragraphe, un retour = <br>.
const paragraphes = (texte: string) => texte.split(/\n\s*\n/)
  .map((p) => `<p>${echapper(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
const dateFr = (iso: string | null | undefined) =>
  iso ? new Date(iso + (iso.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

export type DonneesConvention = {
  numero_fondatrice: number | null;
  signataire_nom: string | null;
  signataire_qualite: string | null;
  deliberation_reference: string | null;
  deliberation_date: string | null;
  option_reconduction: 'tacite' | 'annuelle' | null;
  siret_commune: string | null;
  code_service_chorus: string | null;
  facturation_nom: string | null;
  facturation_email: string | null;
  date_debut_souhaitee: string | null;
  citation_autorisee: boolean | null;
  premiere_annee_offerte?: boolean | null;
  // Prix fondateur exact inscrit dans CETTE convention (€/an), ex. 188,50 € = Autonomie − 35 %.
  prix_annuel_fondateur?: number | string | null;
  // Texte libre ajouté tel quel (article 6), pour un arrangement propre à la commune.
  conditions_particulieres?: string | null;
  // Formule de la convention (migration 120) — absente = autonomie (texte d'avant).
  formule?: 'gratuit' | 'autonomie' | 'accompagne' | null;
  // Formule gratuite (migrations 119-120) : onglets payants offerts par périodes de 12 mois reconduites
  // tacitement, en plus de la version gratuite. Ignoré pour les formules payantes.
  onglets_offerts?: string[] | null;
  // Offre (onglets offerts ou première année offerte) jusqu'au terme du mandat municipal en cours au
  // lieu de 12 mois (2026-12-17, migration 141, délibération de Tourly) : pas de reconduction, fin au
  // FIN_MANDAT_MUNICIPAL. Sans effet s'il n'y a rien d'offert.
  offre_fin_mandat?: boolean | null;
  // Texte de la convention réécrit à la main pour CETTE commune (2026-11-20, migration 115) :
  // remplace tout le corps (titre → article 6) ; le bloc des signatures et le DPA restent générés.
  texte_personnalise?: string | null;
};

// — Texte personnalisé : HTML issu de l'éditeur du backoffice (contenteditable), RECONSTRUIT balise
// par balise depuis une liste blanche (même principe que lib/sanitize.ts) : aucun attribut gardé,
// sauf quelques classes de mise en page connues. Les commentaires disparaissent, donc personne ne
// peut y glisser le marqueur de signature électronique.
const BALISES_CONVENTION = ['h1', 'h2', 'h3', 'p', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'br', 'div', 'span'];
const CLASSES_CONVENTION = ['a-completer', 'chapeau', 'sous-titre'];

function reconstruireBalise(balise: string, classes: string[], champs: readonly string[] = []): string {
  const m = balise.match(/^<(\/?)([a-z][a-z0-9]*)([^>]*)>$/i);
  if (!m) return '';
  const [, fermante, nomBrut, attrs] = m;
  const nom = nomBrut.toLowerCase();
  if (!BALISES_CONVENTION.includes(nom)) return '';
  if (nom === 'br') return fermante ? '' : '<br>';
  if (fermante) return `</${nom}>`;
  const classe = attrs.match(/class\s*=\s*["']([^"']*)["']/i)?.[1]?.trim();
  const attrClasse = classe && classes.includes(classe) ? ` class="${classe}"` : '';
  // Champ relié (voir champRelie) : seulement sur un <span>, seulement une clé connue du document.
  const champ = nom === 'span' ? attrs.match(/data-champ\s*=\s*["']([a-z_]+)["']/i)?.[1] : undefined;
  const attrChamp = champ && champs.includes(champ) ? ` data-champ="${champ}"` : '';
  return `<${nom}${attrClasse}${attrChamp}>`;
}

// Texte de document réécrit à la main (convention, contrat DPA) : seules les balises de
// BALISES_CONVENTION et les classes de mise en page données survivent, sans aucun autre attribut.
export function nettoyerHtmlDocument(html: string, classes: string[], champs: readonly string[] = []): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>|</g, (balise) => (balise === '<' ? '&lt;' : reconstruireBalise(balise, classes, champs)));
}

// Informations de la mairie reliées dans le texte de la convention (formulaire par lien, CHAMPS_COMMUNE
// de conventions.ts) : contact_facturation regroupe facturation_nom et facturation_email ; duree_abonnement,
// preavis et duree_tableau découlent de option_reconduction.
export const CHAMPS_CONVENTION = ['signataire_nom', 'signataire_qualite', 'deliberation_reference', 'deliberation_date',
  'siret_commune', 'contact_facturation', 'code_service_chorus', 'date_debut_souhaitee', 'citation_autorisee',
  'duree_abonnement', 'preavis', 'duree_tableau'] as const;

export function nettoyerTexteConvention(html: string): string {
  return nettoyerHtmlDocument(html, CLASSES_CONVENTION, CHAMPS_CONVENTION);
}

// Valeur actuelle de chaque champ relié de la convention, déjà mise en forme et échappée.
export function valeursChampsConvention(conv: DonneesConvention): Record<typeof CHAMPS_CONVENTION[number], string> {
  const champOu = (cle: string, v: unknown, libelle = '……………') => (vide(v) ? champRelie(cle, libelle, true) : champRelie(cle, echapper(v)));
  const tacite = conv.option_reconduction === 'tacite';
  const annuelle = conv.option_reconduction === 'annuelle';
  const case_ = (coche: boolean) => (coche ? '☒' : '☐');
  return {
    signataire_nom: champOu('signataire_nom', conv.signataire_nom, 'M. / Mme ……………'),
    signataire_qualite: champRelie('signataire_qualite', echapper(conv.signataire_qualite?.trim() || 'maire')),
    deliberation_reference: champOu('deliberation_reference', conv.deliberation_reference),
    deliberation_date: champOu('deliberation_date', dateFr(conv.deliberation_date)),
    siret_commune: champOu('siret_commune', conv.siret_commune),
    contact_facturation: conv.facturation_nom || conv.facturation_email
      ? champRelie('contact_facturation', `${echapper(conv.facturation_nom ?? '')}${conv.facturation_nom && conv.facturation_email ? ', ' : ''}${echapper(conv.facturation_email ?? '')}`)
      : champRelie('contact_facturation', '……………', true),
    code_service_chorus: champRelie('code_service_chorus', conv.code_service_chorus ? ` (code service : ${echapper(conv.code_service_chorus)})` : ''),
    date_debut_souhaitee: champRelie('date_debut_souhaitee', conv.date_debut_souhaitee ? ` (date souhaitée par la Commune : ${echapper(dateFr(conv.date_debut_souhaitee))})` : ''),
    citation_autorisee: conv.citation_autorisee === null || conv.citation_autorisee === undefined
      ? champRelie('citation_autorisee', '☐ oui ☐ non [à cocher]', true)
      : champRelie('citation_autorisee', `${case_(conv.citation_autorisee)} oui ${case_(!conv.citation_autorisee)} non`),
    duree_abonnement: tacite
      ? champRelie('duree_abonnement', "L'abonnement est conclu pour 1 an, reconductible tacitement 3 fois, soit 4 ans au maximum. Au terme de ces 4 ans, un nouveau contrat signé dans la continuité conserve la réduction.")
      : annuelle
        ? champRelie('duree_abonnement', "L'abonnement est conclu pour 1 an, renouvelable chaque année par décision expresse de la Commune (bon de commande ou délibération). Chaque renouvellement conserve la réduction.")
        : champRelie('duree_abonnement', "L'abonnement est conclu pour 1 an, [reconductible tacitement 3 fois, soit 4 ans au maximum — OU — renouvelable chaque année par décision expresse de la Commune].", true),
    preavis: annuelle
      ? champRelie('preavis', "<strong>Échéance</strong> — sans nouvelle décision de la Commune, l'abonnement prend fin à sa date anniversaire, sans démarche particulière.")
      : champRelie('preavis', "<strong>Préavis</strong> — la Commune peut refuser la reconduction par mail, au moins 2 mois avant la date anniversaire de l'abonnement."),
    duree_tableau: tacite ? champRelie('duree_tableau', '1 an, reconductible tacitement 3 fois')
      : annuelle ? champRelie('duree_tableau', '1 an, renouvelable chaque année sur décision de la Commune')
        : champRelie('duree_tableau', "[selon l'option choisie]", true),
  };
}

// Libellés des onglets pour la ligne « Onglets » du tableau de l'article 3, dans l'ordre de
// TOUS_LES_ONGLETS (administration.ts) — un test vérifie que les deux listes restent identiques.
export const LIBELLES_ONGLETS: Record<string, string> = {
  actualites: 'Actualités', alertes: 'Signalements', thermometre: 'Thermomètre du village', mur: 'Mur des voisins',
  agenda: 'Agenda', coups_de_main: 'Coups de main', chasse_tresor: 'Chasse au trésor', conseil: 'Conseil municipal',
  annuaire: 'Annuaire', bulletin: 'Bulletin municipal', photo_du_jour: 'Photo du jour', enigmes: 'Énigme photo',
  lois: 'Lois européennes', memoire: 'Mémoire du village',
};

// ongletsActifs : onglets cochés sur la fiche de la commune (absent = tous, comme dans l'application).
function ligneOnglets(ongletsActifs?: string[]): string {
  const toutes = Object.keys(LIBELLES_ONGLETS);
  const actifs = ongletsActifs ? toutes.filter((cle) => ongletsActifs.includes(cle)) : toutes;
  if (actifs.length === toutes.length) return 'Tous, selon les besoins de la commune';
  if (!actifs.length) return A_COMPLETER('[aucun onglet coché sur la fiche]');
  return `${actifs.map((cle) => LIBELLES_ONGLETS[cle]).join(', ')}. Les autres onglets restent activables à tout moment, selon les besoins de la commune.`;
}

// Clés connues seulement, dans l'ordre de LIBELLES_ONGLETS (jamais une clé inconnue dans le texte).
const ordonner = (cles: string[]) => Object.keys(LIBELLES_ONGLETS).filter((cle) => cles.includes(cle));
// « A », « A et B », « A, B et C ».
const listeFr = (mots: string[]) => (mots.length < 2 ? mots.join('') : `${mots.slice(0, -1).join(', ')} et ${mots[mots.length - 1]}`);
// Dernier jour (inclus) du mandat municipal en cours : conseils élus en mars 2026 pour six ans,
// renouvellement général au mois de mars (art. L227 du Code électoral). À ajuster ici seulement si le
// renouvellement de 2032 était reporté : la mise en service, le cron et le texte en dépendent.
export const FIN_MANDAT_MUNICIPAL = '2032-03-31';
const TERME_MANDAT = 'jusqu\x27au terme du mandat municipal en cours';
const TERME_MANDAT_DATE = `${TERME_MANDAT}, soit jusqu'au 31 mars 2032 inclus (renouvellement général des conseils municipaux de mars 2032)`;

// Version gratuite telle qu'écrite avant 2026-11-23, quand le périmètre n'est pas fourni.
const GRATUIT_PAR_DEFAUT = 'actualités, agenda, signalements, chasse au trésor, énigme photo';

// ongletsGratuits : périmètre actuel du palier gratuit (table onglets_gratuits), pour nommer la
// version gratuite et, en offre à la carte, les onglets restant accessibles par abonnement.
export function genererConventionHtml(
  conv: DonneesConvention,
  commune: { nom: string; slug: string },
  departement: string | null,
  entreprise: Record<string, string>,
  ongletsActifs?: string[],
  ongletsGratuits?: string[],
): string {
  const nomCommune = echapper(commune.nom);
  const lieuCommune = departement ? ` (${echapper(NOMS_DEPARTEMENTS[departement] ?? '')}${NOMS_DEPARTEMENTS[departement] ? ', ' : ''}${echapper(departement)})` : '';
  const siren = (entreprise.entreprise_siret || '').replace(/\s/g, '').slice(0, 9);
  const sirenFormate = siren.length === 9 ? `${siren.slice(0, 3)} ${siren.slice(3, 6)} ${siren.slice(6)}` : '';
  const qualite = conv.signataire_qualite?.trim() || 'maire';
  // Informations de la mairie : champs reliés (voir valeursChampsConvention), aussi dans un texte personnalisé.
  const champs = valeursChampsConvention(conv);
  const dureeAbonnement = champs.duree_abonnement;
  const preavis = `<p>${champs.preavis}</p>`;
  const dureeTableau = champs.duree_tableau;
  // Formule de la convention (migration 120) : gratuit (version gratuite + onglets offerts reconduits
  // tacitement), autonomie (défaut, texte d'avant) ou accompagne (autonomie + services).
  const formule = conv.formule ?? 'autonomie';
  const gratuit = formule === 'gratuit';
  const nomOffre = formule === 'accompagne' ? 'Accompagné' : 'Autonomie';
  // « Première année offerte » (offres payantes seulement) : accès complet offert 12 mois, puis
  // abonnement au tarif fondateur. Sans elle, l'abonnement à −35 % démarre dès la mise en service.
  const offerte = !gratuit && !!conv.premiere_annee_offerte;
  // Formule gratuite : onglets payants offerts, en plus de la version gratuite (ex. Fay, Tourly).
  const gratuits = ordonner(ongletsGratuits ?? []);
  const texteGratuit = gratuits.length ? gratuits.map((cle) => LIBELLES_ONGLETS[cle].toLowerCase()).join(', ') : GRATUIT_PAR_DEFAUT;
  const offerts = gratuit ? ordonner(conv.onglets_offerts ?? []).filter((cle) => !gratuits.includes(cle)) : [];
  const aOffre = offerts.length > 0;
  const pluriel = offerts.length > 1;
  const nomsOfferts = `<strong>${listeFr(offerts.map((cle) => LIBELLES_ONGLETS[cle]))}</strong>`;
  const autresPayants = ordonner(Object.keys(LIBELLES_ONGLETS).filter((cle) => !gratuits.includes(cle) && !offerts.includes(cle)));
  // Offre jusqu'au terme du mandat (migration 141) : seulement s'il y a quelque chose d'offert.
  const mandat = !!conv.offre_fin_mandat && (gratuit ? aOffre : offerte);
  // Prix fondateur exact, s'il est inscrit sur la convention : affiché en clair plutôt que « grille − 35 % ».
  const prixNombre = conv.prix_annuel_fondateur === null || conv.prix_annuel_fondateur === undefined || conv.prix_annuel_fondateur === ''
    ? null : Number(conv.prix_annuel_fondateur);
  const euros = (n: number) => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  const prixFondateur = prixNombre !== null && Number.isFinite(prixNombre)
    ? `<strong>${euros(prixNombre)} par an</strong> (soit ${euros(Math.round(prixNombre / 12 * 100) / 100)} par mois) pour l'offre ${nomOffre}, ce qui correspond à 35 % de réduction sur la grille publique de plateforme-agora.fr en vigueur à la signature ; toute autre offre bénéficie de la même réduction de 35 %`
    : null;
  const souscrire = prixFondateur ? `au tarif fondateur de ${prixFondateur}` : 'l\x27offre de son choix avec <strong>35 % de réduction sur la grille publique</strong> de plateforme-agora.fr en vigueur';
  const prixTableau = prixFondateur ? `${euros(prixNombre as number)} par an (offre ${nomOffre}), tant que l'abonnement est continu` : 'Grille du site − 35 %, tant que l\'abonnement est continu';
  const conditions = (conv.conditions_particulieres ?? '').trim();
  const dateSouhaitee = champs.date_debut_souhaitee;
  const citation = champs.citation_autorisee;
  const contactFacturation = champs.contact_facturation;
  const chorus = `déposée sur Chorus Pro${champs.code_service_chorus}, avec la mention « ${ou(entreprise.entreprise_mention_tva)} »`;
  // Texte réécrit à la main : nettoyé, puis ses champs reliés reprennent la valeur actuelle.
  const corpsPersonnalise = conv.texte_personnalise?.trim() ? rafraichirChamps(nettoyerTexteConvention(conv.texte_personnalise), champs) : null;

  // — Formule gratuite : chapeau, articles 2, 3 et 5 —
  const offertS = `offert${pluriel ? 's' : ''}`;
  const seFerment = pluriel ? 'les onglets offerts se ferment' : 'l\'onglet offert se ferme';
  const chapeauGratuit = `version gratuite${aOffre ? `, plus ${pluriel ? 'les onglets' : 'l\'onglet'} ${nomsOfferts} ${offertS} ${mandat ? TERME_MANDAT : 'par périodes de 12 mois reconductibles'}` : ''}, et 35 % de réduction garantis si elle s'abonne, tant que son abonnement se poursuit sans interruption`;
  const contenuGratuit = `<li><strong>La version gratuite</strong> de Plateforme-Agora, sans limite de durée : ${texteGratuit}, ainsi que la météo, la vigilance météo et les notifications.</li>
        ${aOffre ? `<li>${pluriel ? 'Les onglets' : 'L\'onglet'} ${nomsOfferts}, <strong>${offertS} ${mandat ? TERME_MANDAT : 'par périodes de 12 mois, reconductibles'}</strong> (article 3).</li>` : ''}`;
  const article3Gratuit = `<p><strong>Gratuité</strong> — la version gratuite${aOffre ? ' et les onglets offerts ne donnent' : ' ne donne'} lieu à aucun paiement ni à aucune facture.</p>
      ${aOffre ? (mandat
    ? `<p><strong>Onglets offerts</strong> — le Prestataire <strong>offre</strong> à la Commune l'accès ${pluriel ? 'aux onglets' : 'à l\'onglet'} ${nomsOfferts} à compter de la mise en service de l'offre, confirmée par mail par le Prestataire${dateSouhaitee}, ${TERME_MANDAT_DATE}. Cette offre remercie la Commune pour ses retours (article 4).</p>
      <p><strong>Fin de l'offre</strong> — à cette date, ${seFerment} sans démarche particulière et l'espace reste en version gratuite (${texteGratuit}) : rien n'est supprimé et les habitants gardent leur compte. La Commune peut alors ouvrir tous les onglets par un abonnement au tarif fondateur.</p>`
    : `<p><strong>Onglets offerts</strong> — le Prestataire <strong>offre</strong> à la Commune l'accès ${pluriel ? 'aux onglets' : 'à l\'onglet'} ${nomsOfferts} pendant 12 mois, à compter de la mise en service de l'offre, confirmée par mail par le Prestataire${dateSouhaitee}. Cette offre remercie la Commune pour ses retours (article 4).</p>
      <p><strong>Reconduction</strong> — l'offre est reconduite tacitement par périodes de 12 mois, 3 fois au plus, soit 4 ans au maximum. La Commune comme le Prestataire peuvent refuser la reconduction par mail, au moins 2 mois avant la fin de la période en cours. Sans reconduction, ${seFerment} et l'espace reste en version gratuite (${texteGratuit}) : rien n'est supprimé et les habitants gardent leur compte.</p>`) : ''}
      <p><strong>Tarif fondateur</strong> — à tout moment, la Commune peut ouvrir tous les onglets en souscrivant ${souscrire}. La souscription nécessite une décision expresse de la Commune (bon de commande ou délibération) ; l'abonnement est conclu pour 1 an et facturé annuellement, en début de période. Ce tarif est garanti sans limite de durée tant que l'abonnement se poursuit sans interruption. La réduction de 35 % s'applique aussi aux packs de contenus.</p>
      <table>
        <thead><tr><th></th><th>Version gratuite</th>${aOffre ? '<th>Onglets offerts</th>' : ''}</tr></thead>
        <tbody>
          <tr><td>Onglets</td><td>${texteGratuit.charAt(0).toUpperCase() + texteGratuit.slice(1)}</td>${aOffre ? `<td>${nomsOfferts}</td>` : ''}</tr>
          <tr><td>Prix</td><td>Gratuit</td>${aOffre ? '<td>Offert</td>' : ''}</tr>
          <tr><td>Durée</td><td>Sans limite de durée</td>${aOffre ? `<td>${mandat ? 'Jusqu\x27au terme du mandat municipal en cours (31 mars 2032 inclus)' : '12 mois, reconduits tacitement 3 fois (4 ans au maximum)'}</td>` : ''}</tr>
          ${aOffre ? `<tr><td>${mandat ? 'Après le mandat' : 'Sans reconduction'}</td><td>La version gratuite reste en place</td><td>${pluriel ? 'Onglets fermés' : 'Onglet fermé'}, données conservées</td></tr>` : ''}
        </tbody>
      </table>
      <p><strong>Facturation</strong> — aucune facture tant que la Commune n'a pas souscrit d'abonnement. En cas d'abonnement : une facture annuelle ${chorus}. Le montant permet un achat sans publicité ni mise en concurrence (art. R2122-8 du Code de la commande publique).</p>`;
  // Article 5 — résiliation et données : texte de Léandre (2026-11-25), identique pour toutes les
  // formules. Ajouts : réserve du remboursement prévu par le DPA (art. 7.2) et des durées légales de
  // conservation (factures 10 ans, preuve d'acceptation des CGU 5 ans).
  const resiliation = `<p><strong>Résiliation</strong> — La Commune peut résilier la présente convention à tout moment, par courriel ou courrier, sans préavis ni pénalité.</p>
      <p>Le Prestataire peut résilier la présente convention à tout moment, sans avoir à motiver sa décision, moyennant un préavis de trois mois notifié par courrier ou courriel au Maire. Pendant ce délai, la Commune peut faire valoir un motif d'intérêt général justifiant le maintien temporaire du service, le temps de mettre en place une solution alternative.</p>
      <p>En cas de manquement grave de la Commune, le Prestataire peut résilier après une mise en demeure restée sans effet pendant 30 jours.</p>
      <p><strong>Données</strong> — Quelle que soit la cause de la résiliation, le Prestataire met à disposition de la Commune, avant l'arrêt du service, un export de ses données (contenus, actualités, liste des abonnés dans le respect du RGPD), puis les supprime de ses serveurs dans un délai de 30 jours, sauf obligation légale de conservation.</p>
      <p>La résiliation n'ouvre droit à aucune indemnité pour l'une ou l'autre des parties, sous réserve du remboursement prévu par l'accord de sous-traitance des données (annexe 1, article 7.2).</p>`;
  const article5Gratuit = `<p><strong>Durée</strong> — la convention prend effet à la mise en service${aOffre ? ' de l\'offre' : ''} et court sans limite de durée${aOffre ? ' ; les onglets offerts suivent la durée de l\'article 3' : ''}. Le statut de Commune fondatrice et le tarif fondateur restent acquis tant qu'elle court.</p>
      ${resiliation}`;


  return `
    <style>
      .contrat h1 { font-size: 20px; color: var(--navy); text-align: center; margin-bottom: 4px; }
      .contrat .sous-titre { text-align: center; font-size: 13px; color: var(--gris); margin-bottom: 4px; }
      .contrat .chapeau { font-size: 12.5px; line-height: 1.6; margin: 18px 0; padding: 10px 14px; background: var(--fond-doux); border-radius: 8px; }
      .contrat h2 { font-size: 14.5px; color: var(--navy); margin: 22px 0 8px; border-bottom: 1px solid var(--bord); padding-bottom: 4px; }
      .contrat p { font-size: 12.5px; line-height: 1.65; margin-bottom: 8px; text-align: justify; }
      .contrat ol, .contrat ul { font-size: 12.5px; line-height: 1.65; margin: 6px 0 10px 20px; }
      .contrat table { width: 100%; border-collapse: collapse; margin: 10px 0 16px; font-size: 11.5px; }
      .contrat table, .contrat th, .contrat td { border: 1px solid var(--bord); }
      .contrat th, .contrat td { padding: 6px 8px; text-align: left; vertical-align: top; }
      .contrat th { background: var(--fond-doux); }
      .a-completer { color: #b45309; font-weight: 600; }
      .contrat .signatures { display: flex; gap: 24px; margin-top: 30px; }
      .contrat .signatures > div { flex: 1; border: 1px dashed var(--bord); border-radius: 10px; padding: 14px 16px; text-align: center; font-size: 12px; color: var(--gris); }
      .contrat .signatures b { display: block; font-size: 13px; color: var(--encre); margin-bottom: 40px; }
      .contrat .signatures .fait { margin: 6px 0 4px; }
    </style>

    <div class="contrat">
      <div data-corps-convention>${corpsPersonnalise ?? `
      <h1>Convention « Commune fondatrice » — ${nomCommune}</h1>
      <div class="sous-titre">Plateforme-Agora</div>
      <p class="chapeau">La commune de ${nomCommune} devient commune fondatrice de Plateforme-Agora : ${gratuit ? chapeauGratuit : `${offerte ? `accès complet à tous les onglets offert ${mandat ? TERME_MANDAT : 'pendant 12 mois'}, puis 35 % de réduction garantis` : '35 % de réduction sur la grille publique, garantis'} tant que son abonnement se poursuit sans interruption`}, en échange de ses retours d'expérience.</p>

      <h2>Article 1 — Les parties</h2>
      <p><strong>Le prestataire</strong> — Léandre SALLE, ${echapper((entreprise.entreprise_forme_juridique || 'entrepreneur individuel').toLowerCase())} (« ${ou(entreprise.entreprise_raison_sociale)} »), éditeur de Plateforme-Agora. Siège : ${ou(entreprise.entreprise_adresse)}, ${ou(entreprise.entreprise_cp_ville)} — SIREN ${ou(sirenFormate)}, RCS Amiens. Contact : ${ou(entreprise.entreprise_email)}. Ci-après « le Prestataire ».</p>
      <p><strong>La commune bénéficiaire</strong> — Commune de ${nomCommune}${lieuCommune}, SIRET ${champs.siret_commune}, représentée par ${champs.signataire_nom}, ${champs.signataire_qualite}, agissant en vertu de la délibération n° ${champs.deliberation_reference} du ${champs.deliberation_date}. Ci-après « la Commune ».</p>

      <h2>Article 2 — Objet et statut de commune fondatrice</h2>
      <p>La convention met à disposition de la Commune un espace Plateforme-Agora${gratuit ? '' : ' complet'} et lui confère le statut de <strong>Commune fondatrice</strong>.</p>
      <p>Ce statut est réservé aux 10 premières communes signataires. La Commune est la commune fondatrice n° ${ou(conv.numero_fondatrice)} / 10.</p>
      <p>Il comprend :</p>
      <ul>
        ${gratuit ? contenuGratuit
        : `<li><strong>Tous les onglets et modules</strong> disponibles à la mise en service : actualités, agenda, alertes météo et vigilance, Conseil municipal, sondages, annuaire, mur des voisins et entraide, carte du village, chasse au trésor patrimoine, ainsi que les modules ajoutés ${offerte ? 'pendant la période fondatrice' : 'par la suite'}.</li>
        ${formule === 'accompagne' ? '<li><strong>Les services de l\x27offre Accompagné</strong> : support prioritaire, bilan mensuel de la commune envoyé à la mairie et suivi personnalisé de la commune.</li>' : ''}`}
        <li><strong>Un espace dédié</strong> à l'adresse plateforme-agora.fr/${echapper(commune.slug)}, administré par la mairie.</li>
        <li><strong>Un accès prioritaire au Prestataire</strong> pour le support et la prise en compte des demandes d'évolution.</li>
      </ul>
      ${gratuit && (!gratuits.length || autresPayants.length) ? `<p>Les autres onglets${gratuits.length && autresPayants.length ? ` (${autresPayants.map((cle) => LIBELLES_ONGLETS[cle].toLowerCase()).join(', ')})` : ''} s'ouvrent à tout moment par la souscription d'un abonnement, au tarif fondateur de l'article 3.</p>` : ''}
      <p>Ne sont pas inclus, et bénéficient de la réduction fondatrice de l'article 3 :</p>
      <ul>
        <li>les <strong>packs de sondages</strong> pour le Thermomètre du village, vendus à l'unité ;</li>
        <li>le <strong>pack Valorisation du patrimoine</strong> : conception par le Prestataire de chasses au trésor interactives, sur devis (l'outil chasse au trésor lui-même reste inclus).</li>
      </ul>

      <h2>Article 3 — Conditions financières</h2>
      ${gratuit ? article3Gratuit : `
      ${offerte ? `${mandat
    ? `<p><strong>Période fondatrice (jusqu'au terme du mandat municipal en cours)</strong> — le Prestataire <strong>offre</strong> à la Commune l'accès complet, sans aucune contrepartie financière, à compter de la date de mise en service de l'espace, confirmée par mail par le Prestataire${dateSouhaitee}, ${TERME_MANDAT_DATE}. Elle remercie la Commune pour ses retours (article 4).</p>
      <p><strong>Tarif fondateur, ensuite</strong> — à l'issue de la période fondatrice, la Commune peut souscrire ${souscrire}. ${dureeAbonnement}</p>`
    : `<p><strong>Période fondatrice (12 mois)</strong> — le Prestataire <strong>offre</strong> à la Commune 12 mois d'accès complet, sans aucune contrepartie financière. Cette période démarre à la date de mise en service de l'espace, confirmée par mail par le Prestataire${dateSouhaitee}. Elle remercie la Commune pour ses retours (article 4).</p>
      <p><strong>Tarif fondateur, ensuite</strong> — à l'issue des 12 mois, la Commune peut souscrire ${souscrire}. ${dureeAbonnement}</p>`}`
        : `<p><strong>Tarif fondateur</strong> — dès la mise en service de l'espace, confirmée par mail par le Prestataire${dateSouhaitee}, la Commune souscrit ${souscrire}. ${dureeAbonnement}</p>`}
      <p>Ce tarif est garanti sans limite de durée tant que l'abonnement se poursuit sans interruption. Une interruption de plus de 3 mois met fin au tarif fondateur. La réduction de 35 % s'applique aussi aux packs de contenus.</p>
      ${preavis}
      <p><strong>Paiement</strong> — l'abonnement est facturé annuellement, en début de période.</p>
      ${offerte ? `<p><strong>Pas de passage automatique au payant</strong> — la souscription de l'abonnement payant nécessite une décision expresse de la Commune (bon de commande ou délibération). Sans décision, l'espace bascule sur la version gratuite (${texteGratuit}) : rien n'est supprimé et les habitants gardent leur compte. Passé un délai de 3 mois sans abonnement, la Commune perd le statut de Commune fondatrice et le tarif fondateur.</p>`
        : `<p><strong>Fin de l'abonnement</strong> — si l'abonnement n'est pas reconduit, l'espace bascule sur la version gratuite (${texteGratuit}) : rien n'est supprimé et les habitants gardent leur compte. Passé un délai de 3 mois sans abonnement, la Commune perd le statut de Commune fondatrice et le tarif fondateur.</p>`}
      ${offerte ? `
      <table>
        <thead><tr><th></th><th>Période fondatrice</th><th>${mandat ? 'Après la période fondatrice' : 'Après 12 mois'}</th></tr></thead>
        <tbody>
          <tr><td>Prix</td><td>Offert</td><td>${prixTableau}</td></tr>
          <tr><td>Durée</td><td>${mandat ? 'De la mise en service au terme du mandat municipal en cours (31 mars 2032 inclus)' : '12 mois à compter de la mise en service'}</td><td>${dureeTableau}</td></tr>
          <tr><td>Onglets</td><td>${ligneOnglets(ongletsActifs)}</td><td>Selon l'offre choisie</td></tr>
          <tr><td>Si aucune décision</td><td>Rien à décider : l'accès complet court jusqu'au terme ${mandat ? 'du mandat' : 'des 12 mois'}</td><td>Version gratuite, données conservées</td></tr>
        </tbody>
      </table>
      ` : `
      <table>
        <thead><tr><th></th><th>Abonnement fondateur</th></tr></thead>
        <tbody>
          <tr><td>Prix</td><td>${prixTableau}</td></tr>
          <tr><td>Durée</td><td>${dureeTableau}</td></tr>
          <tr><td>Onglets</td><td>${ligneOnglets(ongletsActifs)}</td></tr>
          <tr><td>Fin d'abonnement</td><td>Version gratuite, données conservées</td></tr>
        </tbody>
      </table>`}
      <p><strong>Facturation</strong> — ${offerte ? 'aucune facture pendant la période fondatrice ; ensuite une facture annuelle' : 'une facture annuelle'}, ${chorus}. Contact facturation de la Commune : ${contactFacturation}. Le montant permet un achat sans publicité ni mise en concurrence (art. R2122-8 du Code de la commande publique).</p>`}

      <h2>Article 4 — Engagements réciproques</h2>
      <p><strong>La Commune s'engage à :</strong></p>
      <ol>
        <li>Signaler les dysfonctionnements constatés (par mail ou depuis l'application), avec si possible une capture d'écran.</li>
        <li>Partager ses retours sur l'usage : ce qui fonctionne, ce qui manque, ce que disent les habitants et les élus.</li>
        <li>Participer à un point d'échange d'environ 30 minutes par trimestre (téléphone ou visio).</li>
        <li>Autoriser le Prestataire à citer son nom comme commune utilisatrice : ${citation}. Aucun chiffre d'usage ni témoignage ne sera publié sans accord écrit.</li>
      </ol>
      <p><strong>Le Prestataire s'engage à :</strong></p>
      <ol>
        <li>Maintenir le service en ligne et corriger les anomalies bloquantes en priorité.</li>
        <li>Répondre aux demandes sous 2 jours ouvrés.</li>
        <li>Étudier chaque suggestion et informer la Commune des suites données.</li>
        <li>Accompagner la prise en main (paramétrage, logo, couleurs, premiers contenus).</li>
      </ol>
      <p><strong>Données personnelles</strong> — la Commune est responsable du traitement des données de ses habitants ; le Prestataire agit comme sous-traitant (article 28 du RGPD). Les données sont hébergées dans l'Union européenne et ne sont ni vendues ni utilisées à des fins publicitaires. L'accord de sous-traitance (DPA) est joint en annexe.</p>

      <h2>Article 5 — Durée, résiliation et données</h2>
      ${gratuit ? article5Gratuit : `
      ${offerte ? `<p><strong>Durée</strong> — la période fondatrice court ${mandat ? 'de la mise en service au terme du mandat municipal en cours (31 mars 2032 inclus)' : '12 mois à compter de la mise en service'}. Le statut de Commune fondatrice et la réduction de 35 % restent acquis au-delà, dans les conditions de l'article 3.</p>`
        : '<p><strong>Durée</strong> — la convention court pour la durée de l\'abonnement. Le statut de Commune fondatrice et la réduction de 35 % restent acquis tant que l\'abonnement se poursuit sans interruption.</p>'}
      ${resiliation}`}
      <p><strong>Droit applicable</strong> — droit français. En cas de désaccord, les parties cherchent d'abord une solution amiable ; à défaut, le tribunal administratif d'Amiens est compétent.</p>
      <p><strong>Annexes</strong> — 1. Accord de sous-traitance des données (DPA) ; 2. Grille tarifaire en vigueur à la signature (plateforme-agora.fr).</p>

      ${conditions ? `<h2>Article 6 — Conditions particulières</h2>
      ${paragraphes(conditions)}` : ''}
      `}</div>

      <h2>Signatures</h2>
      <div class="signatures">
        <div><b>Pour le Prestataire</b>Léandre SALLE${MARQUEUR_FAIT_PRESTATAIRE}Signature :${MARQUEUR_SIGNATURE}</div>
        <div><b>Pour la commune de ${nomCommune}</b>${conv.signataire_nom ? echapper(conv.signataire_nom) + ', ' : ''}${echapper(qualite)}${FAIT_A_COMPLETER}Signature et cachet :</div>
      </div>
    </div>
  `;
}

// — Signature électronique du Prestataire (2026-11-04, voir routes /:id/signer de conventions.ts) —
// Le document signé = convention + DPA en annexe 1, figé au moment de la signature (instantané
// stocké en base) : son empreinte SHA-256 prouve qu'il n'a pas changé depuis. Le marqueur ci-dessous
// réserve, dans chaque zone « Pour le Prestataire / Sous-traitant », la place du bloc de signature.
export const MARQUEUR_SIGNATURE = '<!--SIGNATURE_PRESTATAIRE-->';
// « Fait à …, le … » du Prestataire (2026-12-17) : rempli AU MOMENT de « Signer et figer » (ville du
// siège + date de signature), donc compris dans l'instantané et dans son empreinte ; laissé en
// pointillés tant que le document n'est pas signé. Celui de la commune reste toujours à compléter
// par la mairie. Comme MARQUEUR_SIGNATURE, c'est un commentaire HTML : un texte personnalisé ne peut
// pas le contenir (nettoyerHtmlDocument retire les commentaires).
export const MARQUEUR_FAIT_PRESTATAIRE = '<!--FAIT_PRESTATAIRE-->';
export const FAIT_A_COMPLETER = '<div class="fait">Fait à …………………, le ……………</div>';

// Ville du siège tirée du réglage « code postal et ville » (« 80580 Eaucourt-sur-Somme » → « Eaucourt-sur-Somme »).
export function lieuDeSignature(entreprise: Record<string, any>): string {
  return String(entreprise?.entreprise_cp_ville ?? '').replace(/^\s*\d{4,5}\s*/, '').trim();
}

export function remplirFaitPrestataire(html: string, le: string, lieu: string): string {
  const jour = new Date(le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
  const fait = '<div class="fait">Fait à ' + (lieu ? echapper(lieu) : '…………………') + ', le ' + echapper(jour) + '</div>';
  return html.split(MARQUEUR_FAIT_PRESTATAIRE).join(fait);
}

// Les deux documents utilisent les mêmes classes (.contrat) avec des styles différents : le DPA est
// renommé en .contrat-dpa pour que chacun garde sa mise en page sur la même page.
export function assemblerConventionEtDpa(conventionHtml: string, dpaHtml: string): string {
  const dpa = dpaHtml
    .replace(/\.contrat\b/g, '.contrat-dpa')
    .replace(/class="contrat"/g, 'class="contrat-dpa"')
    .replace(FAIT_A_COMPLETER + 'Signature</div>',
      MARQUEUR_FAIT_PRESTATAIRE + 'Signature' + MARQUEUR_SIGNATURE + '</div>');
  return conventionHtml
    + '<div style="break-before: page; page-break-before: always; margin-top: 40px"></div>'
    + '<p style="text-align:center; font-size:12px; color:var(--gris); text-transform:uppercase; letter-spacing:.08em">Annexe 1 à la convention</p>'
    + dpa;
}

export type SignaturePrestataire = { le: string; empreinte: string; image?: string | null };

export function blocSignaturePrestataire(sig: SignaturePrestataire): string {
  const date = new Date(sig.le);
  const jour = date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
  const heure = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
  const empreinte = (sig.empreinte.match(/.{1,8}/g) ?? []).join(' ');
  // L'image n'est acceptée qu'en data URI PNG/JPEG produite par le Worker lui-même (jamais une URL saisie).
  const image = sig.image && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(sig.image)
    ? '<img src="' + sig.image + '" alt="Signature de Léandre SALLE" style="display:block; max-height:64px; max-width:200px; margin:8px auto 4px">' : '';
  return image
    + '<div style="font-size:11px; line-height:1.5; color:var(--encre)">Signé électroniquement par Léandre SALLE, entrepreneur individuel,<br>le ' + echapper(jour) + ' à ' + echapper(heure) + ' (heure de Paris)</div>'
    + '<div style="font-size:9px; line-height:1.4; color:var(--gris); font-family:monospace; margin-top:4px; word-break:break-all">Empreinte SHA-256 du document : ' + echapper(empreinte) + '</div>';
}

// signature null = document non signé : les marqueurs de signature disparaissent simplement.
// Un « Fait à » encore marqué (document non signé) redevient des pointillés.
export function appliquerSignature(html: string, signature: SignaturePrestataire | null): string {
  return html.split(MARQUEUR_SIGNATURE).join(signature ? blocSignaturePrestataire(signature) : '')
    .split(MARQUEUR_FAIT_PRESTATAIRE).join(FAIT_A_COMPLETER);
}

export async function empreinteSha256(html: string): Promise<string> {
  const octets = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html));
  return [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, '0')).join('');
}
