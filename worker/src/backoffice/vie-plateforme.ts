// worker/src/backoffice/vie-plateforme.ts
// « 🌱 Vie de la plateforme » (état des lieux du 2026-12-02, point 4 « angles morts ») : ce qui se passe
// ENTRE les communes et que le backoffice ne montrait nulle part — parrainages (et leur plafond
// anti-abus), modération motivée des publications, associations / commerces et leurs responsables,
// abonnés aux notifications, comptes Explorateurs. Lecture seule, toutes communes, réservée au staff
// (backofficeMiddleware). Ne renvoie que des nombres, des noms de communes et de fiches d'annuaire
// (déjà publics dans l'app), et le nom des parrains les plus actifs (surveillance anti-abus) :
// jamais un email, un contenu de publication ni l'identité d'un proche parrainé ou d'un Explorateur.
import { Hono } from 'hono';
import { supabaseSelect, supabaseSelectTout } from '../db';
import { backofficeMiddleware } from '../middleware/backoffice';
import { chargerCommunesSuivies } from './administration';
import { PLAFOND_PARRAINAGES_30J } from '../lib/parrainage';
import { MOTIFS_MODERATION } from '../lib/moderation-publications';
import { SLUG_EXPLORATEURS } from '../middleware/explorateurs';

const JOUR = 24 * 3600 * 1000;
const TAILLE_PAQUET_IDS = 150;
// Un compte Explorateur est anonymisé après 12 mois sans connexion (purgerExplorateursInactifs) :
// « bientôt anonymisé » = plus de 11 mois sans connexion.
const JOURS_AVANT_ALERTE_PURGE = 335;

const app = new Hono();
app.use('*', backofficeMiddleware);

// Lit des lignes par paquets d'id (une URL avec des centaines d'id serait trop longue).
async function parIds(env: any, table: string, select: string, ids: string[]): Promise<any[]> {
  const uniques = [...new Set(ids.filter(Boolean))];
  const paquets: string[][] = [];
  for (let k = 0; k < uniques.length; k += TAILLE_PAQUET_IDS) paquets.push(uniques.slice(k, k + TAILLE_PAQUET_IDS));
  return (await Promise.all(paquets.map((p) => supabaseSelect(env, table, { select, id: `in.(${p.join(',')})` })))).flat();
}

function compterPar<T>(lignes: T[], cle: (l: T) => string | null | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lignes) {
    const k = cle(l);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

// Exportée pour les tests (worker/test/vie-plateforme.test.ts).
export async function chargerViePlateforme(env: any, maintenant = Date.now()) {
  const depuis30j = new Date(maintenant - 30 * JOUR).toISOString();
  const aujourdhui = new Date(maintenant).toISOString().slice(0, 10);

  const [
    communesSuivies, parrainages, decisionsRecentes, decisions30j, suspendues,
    responsables, articlesFiches, evenementsFiches, articlesMasques, evenementsMasques, abonnements, [espaceExplo],
  ] = await Promise.all([
    chargerCommunesSuivies(env),
    supabaseSelectTout(env, 'parrainages', { select: 'parrain_id,commune_id,meme_commune,premier_habitant,statut,xp_attribue,created_at,valide_le' }),
    supabaseSelect(env, 'moderation_decisions', { select: 'id,commune_id,type,motif,jusqu_au,fiche_id,auteur_prevenu,created_at', order: 'created_at.desc', limit: '40' }),
    supabaseSelectTout(env, 'moderation_decisions', { select: 'type,motif', created_at: `gte.${depuis30j}` }),
    supabaseSelect(env, 'annuaire', { select: 'id,commune_id,nom,categorie,publications_suspendues_jusqu,publications_suspension_motif', publications_suspendues_jusqu: `gte.${aujourdhui}`, order: 'publications_suspendues_jusqu.asc' }),
    supabaseSelectTout(env, 'annuaire_responsables', { select: 'commune_id,fiche_id,statut,created_at' }),
    supabaseSelectTout(env, 'articles', { select: 'commune_id,fiche_id', fiche_id: 'not.is.null', created_at: `gte.${depuis30j}` }),
    supabaseSelectTout(env, 'events', { select: 'commune_id,fiche_id', fiche_id: 'not.is.null', created_at: `gte.${depuis30j}` }),
    // Publications d'une fiche masquées après signalement : la mairie doit les revoir (règle 4).
    supabaseSelectTout(env, 'articles', { select: 'commune_id,created_at', fiche_id: 'not.is.null', statut: 'eq.masquee' }),
    supabaseSelectTout(env, 'events', { select: 'commune_id,created_at', fiche_id: 'not.is.null', statut: 'eq.masquee' }),
    supabaseSelectTout(env, 'push_subscriptions', { select: 'commune_id,user_id' }),
    supabaseSelect(env, 'communes', { select: 'id', slug: `eq.${SLUG_EXPLORATEURS}`, niveau_national: 'eq.true' }),
  ]);

  // ── Noms des communes (suivies d'abord, puis celles qui manquent : Explorateurs, nationale…) ──
  const communes = new Map<string, { nom: string; slug: string; technique: boolean; nb_citoyens: number }>();
  for (const c of communesSuivies) communes.set(c.id, { nom: c.nom, slug: c.slug, technique: c.technique, nb_citoyens: c.nb_citoyens });
  const idsCommunes = [
    ...parrainages.map((p: any) => p.commune_id), ...decisionsRecentes.map((d: any) => d.commune_id),
    ...suspendues.map((f: any) => f.commune_id), ...responsables.map((r: any) => r.commune_id),
    ...articlesFiches.map((a: any) => a.commune_id), ...evenementsFiches.map((e: any) => e.commune_id),
    ...abonnements.map((a: any) => a.commune_id),
  ].filter((id) => id && !communes.has(id));
  for (const c of await parIds(env, 'communes', 'id,nom,slug', idsCommunes)) {
    communes.set(c.id, { nom: c.nom, slug: c.slug, technique: false, nb_citoyens: 0 });
  }
  const commune = (id: string) => ({ commune_id: id, commune_nom: communes.get(id)?.nom ?? '—', commune_slug: communes.get(id)?.slug ?? null });

  // ── Parrainages ──
  const valides = parrainages.filter((p: any) => p.statut === 'valide');
  const recents = parrainages.filter((p: any) => p.created_at >= depuis30j);
  const parParrain = new Map<string, { parrain_id: string; commune_id: string; crees_30j: number; valides_30j: number; en_attente: number }>();
  for (const p of parrainages) {
    const e = parParrain.get(p.parrain_id) ?? { parrain_id: p.parrain_id, commune_id: p.commune_id, crees_30j: 0, valides_30j: 0, en_attente: 0 };
    if (p.created_at >= depuis30j) e.crees_30j += 1;
    if (p.statut === 'valide' && p.valide_le && p.valide_le >= depuis30j) e.valides_30j += 1;
    if (p.statut === 'en_attente') e.en_attente += 1;
    parParrain.set(p.parrain_id, e);
  }
  const plusActifs = [...parParrain.values()]
    .filter((e) => e.crees_30j > 0)
    .sort((a, b) => b.crees_30j - a.crees_30j || b.valides_30j - a.valides_30j)
    .slice(0, 8);
  const nomsParrains = new Map((await parIds(env, 'users', 'id,prenom,nom', plusActifs.map((e) => e.parrain_id)))
    .map((u: any) => [u.id, `${u.prenom ?? ''} ${u.nom ?? ''}`.trim() || 'Habitant']));

  // ── Modération motivée ──
  const fichesDecisions = new Map((await parIds(env, 'annuaire', 'id,nom,categorie', decisionsRecentes.map((d: any) => d.fiche_id)))
    .map((f: any) => [f.id, f]));
  const parType = Object.fromEntries(compterPar(decisions30j, (d: any) => d.type));
  const parMotif = [...compterPar(decisions30j.filter((d: any) => d.motif), (d: any) => d.motif)]
    .map(([motif, n]) => ({ motif, libelle: (MOTIFS_MODERATION as any)[motif]?.libelle ?? motif, n }))
    .sort((a, b) => b.n - a.n);

  // ── Associations, commerces, artisans ──
  const fichesResp = new Map((await parIds(env, 'annuaire', 'id,categorie', responsables.map((r: any) => r.fiche_id)))
    .map((f: any) => [f.id, f.categorie]));
  const actifs = responsables.filter((r: any) => r.statut === 'actif');
  const demandes = responsables.filter((r: any) => r.statut === 'demande');
  const masques = [...articlesMasques, ...evenementsMasques];
  const parCommuneFiches = new Map<string, any>();
  const ligneCommune = (id: string) => {
    if (!parCommuneFiches.has(id)) {
      parCommuneFiches.set(id, { ...commune(id), fiches_tenues: new Set<string>(), demandes: 0, plus_ancienne_demande: null, publications_30j: 0, masquees: 0 });
    }
    return parCommuneFiches.get(id);
  };
  for (const r of actifs) ligneCommune(r.commune_id).fiches_tenues.add(r.fiche_id);
  for (const r of demandes) {
    const l = ligneCommune(r.commune_id);
    l.demandes += 1;
    if (!l.plus_ancienne_demande || r.created_at < l.plus_ancienne_demande) l.plus_ancienne_demande = r.created_at;
  }
  for (const p of [...articlesFiches, ...evenementsFiches]) ligneCommune(p.commune_id).publications_30j += 1;
  for (const p of masques) ligneCommune(p.commune_id).masquees += 1;
  const categoriesTenues = compterPar([...new Set(actifs.map((r: any) => r.fiche_id))], (id) => fichesResp.get(id as string));

  // ── Notifications ──
  const parCommunePush = new Map<string, { appareils: number; personnes: Set<string> }>();
  for (const a of abonnements) {
    const e = parCommunePush.get(a.commune_id) ?? { appareils: 0, personnes: new Set<string>() };
    e.appareils += 1;
    e.personnes.add(a.user_id);
    parCommunePush.set(a.commune_id, e);
  }

  // ── Explorateurs (agrégats seulement) ──
  let explorateurs = null;
  if (espaceExplo) {
    const comptes = await supabaseSelectTout(env, 'users', {
      select: 'created_at,derniere_connexion_streak,etapes_chasse_validees,enigmes_trouvees,chasses_terminees',
      commune_id: `eq.${espaceExplo.id}`, compte_supprime_le: 'is.null',
    });
    const jour30 = depuis30j.slice(0, 10);
    const seuilPurge = new Date(maintenant - JOURS_AVANT_ALERTE_PURGE * JOUR).toISOString().slice(0, 10);
    const somme = (cle: string) => comptes.reduce((s: number, u: any) => s + (u[cle] ?? 0), 0);
    explorateurs = {
      comptes: comptes.length,
      nouveaux_30j: comptes.filter((u: any) => u.created_at >= depuis30j).length,
      actifs_30j: comptes.filter((u: any) => u.derniere_connexion_streak && u.derniere_connexion_streak >= jour30).length,
      bientot_anonymises: comptes.filter((u: any) => (u.derniere_connexion_streak ?? u.created_at.slice(0, 10)) < seuilPurge).length,
      jamais_joue: comptes.filter((u: any) => !u.etapes_chasse_validees && !u.enigmes_trouvees && !u.chasses_terminees).length,
      etapes_validees: somme('etapes_chasse_validees'),
      enigmes_trouvees: somme('enigmes_trouvees'),
      chasses_terminees: somme('chasses_terminees'),
    };
  }

  return {
    parrainages: {
      total: parrainages.length,
      en_attente: parrainages.filter((p: any) => p.statut === 'en_attente').length,
      valides: valides.length,
      annules: parrainages.filter((p: any) => p.statut === 'annule').length,
      crees_30j: recents.length,
      valides_30j: valides.filter((p: any) => p.valide_le && p.valide_le >= depuis30j).length,
      entre_communes: valides.filter((p: any) => !p.meme_commune).length,
      premiers_habitants: valides.filter((p: any) => p.premier_habitant).length,
      sans_points: valides.filter((p: any) => !p.xp_attribue).length,
      plafond_30j: PLAFOND_PARRAINAGES_30J,
      plus_actifs: plusActifs.map((e) => ({
        ...commune(e.commune_id), nom: nomsParrains.get(e.parrain_id) ?? 'Habitant',
        crees_30j: e.crees_30j, valides_30j: e.valides_30j, en_attente: e.en_attente,
        au_plafond: e.valides_30j >= PLAFOND_PARRAINAGES_30J,
      })),
    },
    moderation: {
      par_type_30j: parType,
      par_motif_30j: parMotif,
      suspendues: suspendues.map((f: any) => ({
        ...commune(f.commune_id), fiche_nom: f.nom, categorie: f.categorie,
        jusqu_au: f.publications_suspendues_jusqu, motif: (MOTIFS_MODERATION as any)[f.publications_suspension_motif]?.libelle ?? f.publications_suspension_motif,
      })),
      recentes: decisionsRecentes.map((d: any) => ({
        id: d.id, ...commune(d.commune_id), type: d.type,
        motif: d.motif ? ((MOTIFS_MODERATION as any)[d.motif]?.libelle ?? d.motif) : null,
        jusqu_au: d.jusqu_au, auteur_prevenu: d.auteur_prevenu, created_at: d.created_at,
        fiche_nom: fichesDecisions.get(d.fiche_id)?.nom ?? null, categorie: fichesDecisions.get(d.fiche_id)?.categorie ?? null,
      })),
    },
    fiches: {
      responsables_actifs: actifs.length,
      fiches_tenues: new Set(actifs.map((r: any) => r.fiche_id)).size,
      par_categorie: Object.fromEntries(categoriesTenues),
      demandes_en_attente: demandes.length,
      publications_30j: articlesFiches.length + evenementsFiches.length,
      masquees_a_revoir: masques.length,
      par_commune: [...parCommuneFiches.values()]
        .map((l) => ({ ...l, fiches_tenues: l.fiches_tenues.size }))
        .sort((a, b) => b.masquees - a.masquees || b.demandes - a.demandes || b.publications_30j - a.publications_30j || a.commune_nom.localeCompare(b.commune_nom, 'fr')),
    },
    notifications: {
      appareils: abonnements.length,
      personnes: new Set(abonnements.map((a: any) => a.user_id)).size,
      par_commune: [...parCommunePush]
        .map(([id, e]) => {
          const habitants = communes.get(id)?.nb_citoyens ?? 0;
          return {
            ...commune(id), appareils: e.appareils, personnes: e.personnes.size, habitants,
            part: habitants ? Math.min(100, Math.round((e.personnes.size / habitants) * 100)) : null,
            technique: communes.get(id)?.technique ?? false,
          };
        })
        .sort((a, b) => b.personnes - a.personnes || a.commune_nom.localeCompare(b.commune_nom, 'fr')),
    },
    explorateurs,
  };
}

app.get('/', async (c) => {
  try {
    return c.json(await chargerViePlateforme(c.env));
  } catch (e) {
    console.error('Vie de la plateforme', e);
    return c.json({ erreur: 'Chargement impossible (une migration manque peut-être).' }, 500);
  }
});

export default app;
