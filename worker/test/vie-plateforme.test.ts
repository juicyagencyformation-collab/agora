// worker/test/vie-plateforme.test.ts
// « 🌱 Vie de la plateforme » (backoffice, état des lieux du 2026-12-02, point 4) : agrégats justes
// toutes communes, et jamais d'email ni d'identité de proche parrainé ou d'Explorateur.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { chargerViePlateforme } from '../src/backoffice/vie-plateforme';

type Ligne = Record<string, any>;
let db: Record<string, Ligne[]>;
const ENV: any = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key' };
const MAINTENANT = Date.parse('2026-12-02T12:00:00Z');
const ilYa = (j: number) => new Date(MAINTENANT - j * 86400000).toISOString();

// Filtres PostgREST utilisés : eq., neq., gte., is.null, not.is.null, not.is.true, in.(), not.in.().
function correspond(ligne: Ligne, cle: string, v: string): boolean {
  const val = ligne[cle];
  if (v.startsWith('eq.')) return String(val) === v.slice(3);
  if (v.startsWith('neq.')) return String(val) !== v.slice(4);
  if (v.startsWith('gte.')) return val !== null && val !== undefined && String(val) >= v.slice(4);
  if (v === 'is.null') return val === null || val === undefined;
  if (v === 'not.is.null') return val !== null && val !== undefined;
  if (v === 'not.is.true') return val !== true;
  const liste = (s: string) => s.slice(s.indexOf('(') + 1, -1).split(',');
  if (v.startsWith('not.in.')) return val !== null && val !== undefined && !liste(v).includes(String(val));
  if (v.startsWith('in.')) return liste(v).includes(String(val));
  return true;
}
function fetchFake(input: any): Promise<Response> {
  const url = new URL(String(input));
  const table = url.pathname.replace('/rest/v1/', '');
  const select = (url.searchParams.get('select') || '').split(',');
  const lignes = (db[table] || [])
    .filter((l) => [...url.searchParams.entries()]
      .every(([k, v]) => ['select', 'order', 'limit', 'offset'].includes(k) || correspond(l, k, v)))
    // Comme PostgREST : seulement les colonnes demandées (vérifie qu'aucun email ne fuit).
    .map((l) => Object.fromEntries(select.filter((c) => c in l).map((c) => [c, l[c]])));
  return Promise.resolve(new Response(JSON.stringify(lignes), { status: 200 }));
}

beforeEach(() => {
  const parrainagesDeMarie = Array.from({ length: 10 }, (_, i) => ({
    parrain_id: 'u-marie', commune_id: 'c-a', filleul_id: 'f' + i, filleul_commune_id: 'c-b', meme_commune: false,
    premier_habitant: i === 0, statut: 'valide', xp_attribue: true, created_at: ilYa(20), valide_le: ilYa(15),
  }));
  db = {
    communes: [
      { id: 'c-a', slug: 'alpha', nom: 'Alpha', forfait: 'Gratuit' },
      { id: 'c-b', slug: 'beta', nom: 'Bêta', forfait: 'Gratuit' },
      { id: 'c-explo', slug: 'explorateurs', nom: 'Explorateurs', forfait: 'Gratuit', niveau_national: true },
    ],
    users: [
      { id: 'u-marie', commune_id: 'c-a', role: 'citoyen', prenom: 'Marie', nom: 'Dupont', email: 'marie@exemple.fr' },
      { id: 'u-paul', commune_id: 'c-a', role: 'citoyen', prenom: 'Paul', nom: 'Martin', email: 'paul@exemple.fr' },
      { id: 'u-b1', commune_id: 'c-b', role: 'citoyen', prenom: 'Proche', nom: 'Secret', email: 'proche@exemple.fr' },
      // Explorateurs : 1 récent actif qui joue, 1 inactif depuis 340 j (bientôt anonymisé), 1 anonymisé.
      { id: 'x1', commune_id: 'c-explo', role: 'citoyen', prenom: 'Touriste', nom: 'Un', email: 'x1@exemple.fr', created_at: ilYa(5), derniere_connexion_streak: ilYa(1).slice(0, 10), etapes_chasse_validees: 4, enigmes_trouvees: 1, chasses_terminees: 1 },
      { id: 'x2', commune_id: 'c-explo', role: 'citoyen', prenom: 'Touriste', nom: 'Deux', email: 'x2@exemple.fr', created_at: ilYa(400), derniere_connexion_streak: ilYa(340).slice(0, 10), etapes_chasse_validees: 0, enigmes_trouvees: 0, chasses_terminees: 0 },
      { id: 'x3', commune_id: 'c-explo', role: 'citoyen', created_at: ilYa(500), compte_supprime_le: ilYa(10) },
    ],
    avis_application: [],
    parrainages: [
      ...parrainagesDeMarie,
      { parrain_id: 'u-paul', commune_id: 'c-a', filleul_id: 'u-b1', filleul_commune_id: 'c-a', meme_commune: true, premier_habitant: false, statut: 'en_attente', xp_attribue: false, created_at: ilYa(2), valide_le: null },
      { parrain_id: 'u-paul', commune_id: 'c-a', filleul_id: 'g', filleul_commune_id: 'c-a', meme_commune: true, premier_habitant: false, statut: 'valide', xp_attribue: false, created_at: ilYa(60), valide_le: ilYa(55) },
    ],
    moderation_decisions: [
      { id: 'd1', commune_id: 'c-a', type: 'retrait', motif: 'publicite', fiche_id: 'fi-1', auteur_prevenu: true, created_at: ilYa(3), precision: 'texte privé' },
      { id: 'd2', commune_id: 'c-a', type: 'suspension', motif: 'publicite', fiche_id: 'fi-1', jusqu_au: ilYa(-7).slice(0, 10), auteur_prevenu: true, created_at: ilYa(3) },
      { id: 'd3', commune_id: 'c-b', type: 'retrait', motif: 'politique', fiche_id: null, auteur_prevenu: false, created_at: ilYa(90) },
    ],
    annuaire: [
      { id: 'fi-1', commune_id: 'c-a', nom: 'Boulangerie du Pont', categorie: 'commerce', publications_suspendues_jusqu: ilYa(-7).slice(0, 10), publications_suspension_motif: 'publicite' },
      { id: 'fi-2', commune_id: 'c-b', nom: 'Comité des fêtes', categorie: 'association', publications_suspendues_jusqu: null },
    ],
    annuaire_responsables: [
      { commune_id: 'c-a', fiche_id: 'fi-1', user_id: 'u-paul', statut: 'actif', created_at: ilYa(40) },
      { commune_id: 'c-b', fiche_id: 'fi-2', user_id: 'u-b1', statut: 'actif', created_at: ilYa(40) },
      { commune_id: 'c-b', fiche_id: 'fi-2', user_id: 'u-marie', statut: 'demande', created_at: ilYa(12) },
    ],
    articles: [
      { commune_id: 'c-a', fiche_id: 'fi-1', statut: 'masquee', created_at: ilYa(4) },
      { commune_id: 'c-b', fiche_id: 'fi-2', statut: 'visible', created_at: ilYa(6) },
      { commune_id: 'c-b', fiche_id: null, statut: 'visible', created_at: ilYa(1) }, // actu de mairie : ne compte pas
    ],
    events: [{ commune_id: 'c-b', fiche_id: 'fi-2', statut: 'visible', created_at: ilYa(45) }],
    push_subscriptions: [
      { commune_id: 'c-a', user_id: 'u-marie', endpoint: 'https://push/1' },
      { commune_id: 'c-a', user_id: 'u-marie', endpoint: 'https://push/2' },
      { commune_id: 'c-a', user_id: 'u-paul', endpoint: 'https://push/3' },
    ],
  };
  vi.stubGlobal('fetch', fetchFake);
});
afterEach(() => vi.unstubAllGlobals());

describe('vie de la plateforme (backoffice)', () => {
  it('compte les parrainages et repère un parrain au plafond', async () => {
    const { parrainages } = await chargerViePlateforme(ENV, MAINTENANT);
    expect(parrainages).toMatchObject({
      total: 12, en_attente: 1, valides: 11, annules: 0, crees_30j: 11, valides_30j: 10,
      entre_communes: 10, premiers_habitants: 1, sans_points: 1, plafond_30j: 10,
    });
    expect(parrainages.plus_actifs[0]).toMatchObject({ nom: 'Marie Dupont', commune_nom: 'Alpha', crees_30j: 10, valides_30j: 10, au_plafond: true });
    expect(parrainages.plus_actifs[1]).toMatchObject({ nom: 'Paul Martin', crees_30j: 1, en_attente: 1, au_plafond: false });
  });

  it('résume la modération motivée (30 jours) et les fiches suspendues', async () => {
    const { moderation } = await chargerViePlateforme(ENV, MAINTENANT);
    expect(moderation.par_type_30j).toEqual({ retrait: 1, suspension: 1 });
    expect(moderation.par_motif_30j).toEqual([{ motif: 'publicite', libelle: 'Publicité excessive ou répétée', n: 2 }]);
    expect(moderation.suspendues).toEqual([expect.objectContaining({ fiche_nom: 'Boulangerie du Pont', commune_nom: 'Alpha', motif: 'Publicité excessive ou répétée' })]);
    expect(moderation.recentes.map((d: any) => d.id)).toEqual(['d1', 'd2', 'd3']);
    expect(moderation.recentes[0]).not.toHaveProperty('precision');
  });

  it('suit les fiches tenues par des habitants, les demandes et les publications masquées', async () => {
    const { fiches } = await chargerViePlateforme(ENV, MAINTENANT);
    expect(fiches).toMatchObject({
      responsables_actifs: 2, fiches_tenues: 2, par_categorie: { commerce: 1, association: 1 },
      demandes_en_attente: 1, publications_30j: 2, masquees_a_revoir: 1,
    });
    expect(fiches.par_commune[0]).toMatchObject({ commune_nom: 'Alpha', masquees: 1, fiches_tenues: 1 });
    expect(fiches.par_commune[1]).toMatchObject({ commune_nom: 'Bêta', demandes: 1, publications_30j: 1, plus_ancienne_demande: ilYa(12) });
  });

  it('compte les abonnés aux notifications par commune (personnes, pas appareils)', async () => {
    const { notifications } = await chargerViePlateforme(ENV, MAINTENANT);
    expect(notifications).toMatchObject({ appareils: 3, personnes: 2 });
    expect(notifications.par_commune).toEqual([expect.objectContaining({ commune_nom: 'Alpha', appareils: 3, personnes: 2, habitants: 2, part: 100 })]);
  });

  it('ne donne que des agrégats sur les Explorateurs', async () => {
    const { explorateurs } = await chargerViePlateforme(ENV, MAINTENANT);
    expect(explorateurs).toEqual({
      comptes: 2, nouveaux_30j: 1, actifs_30j: 1, bientot_anonymises: 1, jamais_joue: 1,
      etapes_validees: 4, enigmes_trouvees: 1, chasses_terminees: 1,
    });
  });

  it('ne renvoie jamais un email ni l’identité d’un proche parrainé', async () => {
    const texte = JSON.stringify(await chargerViePlateforme(ENV, MAINTENANT));
    expect(texte).not.toContain('@');
    expect(texte).not.toContain('Secret');
    expect(texte).not.toContain('Touriste');
    expect(texte).not.toContain('texte privé');
  });
});
