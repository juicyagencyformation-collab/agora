// worker/src/lib/eveil-village.ts
// « Éveillez votre village » (migration 130, validé par Léandre le 2026-12-01) : une jauge commune à
// tous les habitants, et des paliers qui débloquent quelque chose dans un espace ouvert par les
// habitants (espace_officiel = false, sans mairie équipée) :
//   palier 1 : 10 habitants          → Mur des voisins à l'essai 30 jours (refermé tout seul par
//                                      fermerOngletsOfferts, cron.ts) + notification aux habitants ;
//   palier 2 : 5 % de la population  → commune signalée pour être présentée à la mairie (journal du
//                                      backoffice), habitants prévenus ;
//   objectif : 10 % de la population (au moins 40), pour la jauge.
// Chaque palier ne se déclenche qu'une fois par commune (dates sur la commune). Aussi : le badge
// « Premier du village » (premier signalement, première énigme… de la commune).
import { supabaseSelect, supabaseSelectParIds, supabaseUpdate, supabaseCount, supabaseInsert, journaliser } from '../db';
import { envoyerNotificationAUtilisateurs } from './push';

export const PALIER_ESSAI_MUR = 10;
export const DUREE_ESSAI_MUR_JOURS = 30;

export function seuilsEveil(population: number | null) {
  const pop = population && population > 0 ? population : 500;
  const mairie = Math.max(20, Math.ceil(pop * 0.05));
  return { essai: PALIER_ESSAI_MUR, mairie, objectif: Math.max(40, mairie + 1, Math.ceil(pop * 0.10)) };
}

export async function compterHabitants(env: any, commune_id: string): Promise<number> {
  return supabaseCount(env, 'users', {
    commune_id: `eq.${commune_id}`, compte_provisionne: 'not.is.true', compte_visiteur_demo: 'not.is.true', compte_supprime_le: 'is.null',
  });
}

// Même compte pour plusieurs communes en quelques requêtes (lignes lues par lots de 100 communes,
// colonne commune_id seule), au lieu d'une requête par commune : « Mairie à présenter » en listait
// jusqu'à 100 et aurait fait sauter la limite de 50 sous-requêtes du Worker (2026-12-14).
export async function compterHabitantsPlusieurs(env: any, ids: string[]): Promise<Map<string, number>> {
  const lignes = await supabaseSelectParIds(env, 'users', 'commune_id', ids, {
    select: 'commune_id', compte_provisionne: 'not.is.true', compte_visiteur_demo: 'not.is.true', compte_supprime_le: 'is.null',
  });
  const n = new Map<string, number>();
  for (const l of lignes) n.set(l.commune_id, (n.get(l.commune_id) ?? 0) + 1);
  return n;
}

export async function etatEveil(env: any, commune_id: string) {
  const [[commune], habitants] = await Promise.all([
    supabaseSelect(env, 'communes', { select: 'population,espace_officiel,essai_mur_ouvert_le,mairie_a_presenter_le,acces_libre', id: `eq.${commune_id}` }),
    compterHabitants(env, commune_id),
  ]);
  if (!commune) return null;
  const seuils = seuilsEveil(commune.population);
  const [mur] = await supabaseSelect(env, 'onglets_config', { select: 'actif,offert_jusqu_au', commune_id: `eq.${commune_id}`, cle: 'eq.mur' });
  return {
    habitants, population: commune.population ?? null, seuils,
    espace_officiel: Boolean(commune.espace_officiel),
    essai_mur: commune.essai_mur_ouvert_le ? { jusqu_au: mur?.offert_jusqu_au ?? null, actif: Boolean(mur?.actif) } : null,
    mairie_invitee: Boolean(commune.mairie_a_presenter_le),
    demo: Boolean(commune.acces_libre),
  };
}

// Après chaque nouveau compte d'habitant : déclenche les paliers atteints. Jamais bloquant.
export async function verifierEveilVillage(env: any, commune_id: string) {
  try {
    const [commune] = await supabaseSelect(env, 'communes', {
      select: 'nom,population,espace_officiel,essai_mur_ouvert_le,mairie_a_presenter_le,acces_libre,slug', id: `eq.${commune_id}`,
    });
    if (!commune || commune.espace_officiel || commune.acces_libre || commune.slug === 'explorateurs') return;
    const habitants = await compterHabitants(env, commune_id);
    const seuils = seuilsEveil(commune.population);
    const tous = async () => (await supabaseSelect(env, 'users', {
      select: 'id', commune_id: `eq.${commune_id}`, compte_supprime_le: 'is.null', compte_visiteur_demo: 'not.is.true',
    })).map((u: any) => u.id);

    if (habitants >= seuils.essai && !commune.essai_mur_ouvert_le) {
      // Filtre sur la date : si deux inscriptions arrivent ensemble, une seule ouvre l'essai.
      const [ouverte] = await supabaseUpdate(env, 'communes', { essai_mur_ouvert_le: new Date().toISOString() }, { id: `eq.${commune_id}`, essai_mur_ouvert_le: 'is.null' });
      if (ouverte) {
        const fin = new Date(Date.now() + DUREE_ESSAI_MUR_JOURS * 86400000).toISOString().slice(0, 10);
        // Seulement si le Mur n'est pas déjà actif (jamais toucher à un module déjà ouvert).
        const modifies = await supabaseUpdate(env, 'onglets_config', { actif: true, offert_jusqu_au: fin }, { commune_id: `eq.${commune_id}`, cle: 'eq.mur', actif: 'eq.false' });
        if (!modifies.length) {
          const [existe] = await supabaseSelect(env, 'onglets_config', { select: 'cle', commune_id: `eq.${commune_id}`, cle: 'eq.mur' });
          if (!existe) await supabaseInsert(env, 'onglets_config', { commune_id, cle: 'mur', actif: true, offert_jusqu_au: fin });
        }
        await journaliser(env, null, 'village_eveille_essai_mur', `${commune.nom} (${commune_id}) — ${habitants} habitants, Mur à l'essai jusqu'au ${fin}`);
        await envoyerNotificationAUtilisateurs(env, commune_id, await tous(),
          `🎉 ${habitants} habitants : le village s'éveille !`,
          `Le Mur des voisins est ouvert pour ${DUREE_ESSAI_MUR_JOURS} jours : dites bonjour à tout le village.`,
          '/index.html?onglet=mur').catch(() => {});
      }
    }

    if (habitants >= seuils.mairie && !commune.mairie_a_presenter_le) {
      const [marquee] = await supabaseUpdate(env, 'communes', { mairie_a_presenter_le: new Date().toISOString() }, { id: `eq.${commune_id}`, mairie_a_presenter_le: 'is.null' });
      if (marquee) {
        // Signal pour Léandre (journal du backoffice) : des habitants attendent l'appli officielle.
        await journaliser(env, null, 'village_eveille_mairie_a_presenter', `${commune.nom} (${commune_id}) — ${habitants} habitants inscrits, mairie non équipée`);
        await envoyerNotificationAUtilisateurs(env, commune_id, await tous(),
          `🏛️ ${habitants} habitants : votre mairie va être invitée !`,
          'Grâce à vous, nous allons présenter l’application à votre mairie.',
          '/index.html?onglet=accueil').catch(() => {});
      }
    }
  } catch (err) {
    console.warn('Éveil du village', err);
  }
}

// Badge « Premier du village » : la toute première contribution de ce type dans la commune.
// table/filtre = le contenu qui vient d'être créé ; s'il est le seul, l'auteur gagne le badge.
export async function badgePremierDuVillage(env: any, commune_id: string, user_id: string, table: string, filtres: Record<string, string> = {}): Promise<string | null> {
  try {
    const total = await supabaseCount(env, table, { commune_id: `eq.${commune_id}`, ...filtres });
    if (total !== 1) return null;
    const [deja] = await supabaseSelect(env, 'badges_obtenus', { select: 'id', commune_id: `eq.${commune_id}`, user_id: `eq.${user_id}`, cle_badge: 'eq.premier_du_village' });
    if (deja) return null;
    await supabaseInsert(env, 'badges_obtenus', { commune_id, user_id, cle_badge: 'premier_du_village' });
    return 'premier_du_village';
  } catch { return null; }
}
