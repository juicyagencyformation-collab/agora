// worker/src/lib/rappel-dechets.ts
// Rappel des poubelles la veille au soir (migration 128, 2026-12-01) : « 🗑️ Demain : tri sélectif ».
// Branché sur le cron HORAIRE (le Worker a déjà ses 5 déclencheurs) : n'agit qu'à 19 h, heure de
// Paris, été comme hiver. Préférence notif_dechets (activée par défaut, désactivable dans le profil).
// Tout est lu en quelques requêtes groupées, jamais une par commune avant de savoir qui a une
// collecte demain (même piège de limite de sous-requêtes que notification-meteo.ts).
import { supabaseSelect, supabaseSelectTout } from '../db';
import { envoyerNotificationAUtilisateurs } from './push';
import { frequenceCorrespond } from '../routes/dechets';

export const HEURE_RAPPEL_DECHETS = 19;

export const LIBELLES_DECHETS: Record<string, string> = {
  ordures_menageres: 'ordures ménagères', tri_selectif: 'tri sélectif', verre: 'verre',
  encombrants: 'encombrants', dechets_verts: 'déchets verts',
};

function partiesParis(date: Date) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { jour: `${p.year}-${p.month}-${p.day}`, heure: Number(p.hour) };
}

// Collectes de demain par commune : { commune_id → ['tri sélectif', …] }.
export function collectesDuLendemain(configs: any[], exceptions: any[], demain: string): Map<string, string[]> {
  const date = new Date(`${demain}T12:00:00Z`);
  const jourSemaine = date.getUTCDay() || 7; // 1 = lundi … 7 = dimanche (comme dechets_config)
  const parCommune = new Map<string, string[]>();
  const ajouter = (commune: string, libelle: string) => {
    const liste = parCommune.get(commune) ?? [];
    if (!liste.includes(libelle)) liste.push(libelle);
    parCommune.set(commune, liste);
  };
  for (const cfg of configs) {
    if (cfg.jour_semaine === jourSemaine && frequenceCorrespond(date, cfg.frequence)) {
      ajouter(cfg.commune_id, LIBELLES_DECHETS[cfg.type] ?? cfg.type);
    }
  }
  for (const exc of exceptions) if (exc.date === demain) ajouter(exc.commune_id, exc.libelle);
  return parCommune;
}

export async function envoyerRappelsDechets(env: any, maintenant = new Date()) {
  const { heure } = partiesParis(maintenant);
  if (heure !== HEURE_RAPPEL_DECHETS) return;
  const demain = partiesParis(new Date(maintenant.getTime() + 24 * 3600 * 1000)).jour;

  const [configs, exceptions] = await Promise.all([
    supabaseSelectTout(env, 'dechets_config', { select: 'commune_id,type,jour_semaine,frequence' }),
    supabaseSelect(env, 'dechets_exceptions', { select: 'commune_id,date,libelle', date: `eq.${demain}` }),
  ]);
  const parCommune = collectesDuLendemain(configs, exceptions, demain);
  if (!parCommune.size) return;

  const abonnes = await supabaseSelectTout(env, 'users', {
    select: 'id,commune_id', notif_dechets: 'eq.true', commune_id: `in.(${[...parCommune.keys()].join(',')})`,
    compte_supprime_le: 'is.null',
  });
  const abonnesParCommune = new Map<string, string[]>();
  for (const u of abonnes) abonnesParCommune.set(u.commune_id, [...(abonnesParCommune.get(u.commune_id) ?? []), u.id]);

  for (const [communeId, libelles] of parCommune) {
    const userIds = abonnesParCommune.get(communeId);
    if (!userIds?.length) continue;
    const liste = libelles.length > 1 ? `${libelles.slice(0, -1).join(', ')} et ${libelles[libelles.length - 1]}` : libelles[0];
    await envoyerNotificationAUtilisateurs(env, communeId, userIds,
      `🗑️ Demain : ${liste}`, 'Pensez à sortir vos bacs ce soir.', '/index.html?onglet=accueil').catch(() => {});
  }
}
