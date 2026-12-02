// worker/src/lib/agenda-tourisme.ts
// Agenda jamais vide (migration 133, lot 4, 2026-12-01) : les fêtes et manifestations publiées par
// les offices de tourisme dans DATAtourisme (api.datatourisme.fr, Licence Ouverte) autour d'une
// commune, ajoutées à « Agenda → Autour de moi ».
// - Clé secrète DATATOURISME_API_KEY (secret du Worker), jamais exposée au navigateur.
// - Position : celle de la commune connue du serveur, jamais une position envoyée par le client
//   (la route publique ne peut donc pas servir à consommer le quota pour n'importe quel point).
// - Cache 6 h par commune et par rayon. Sans clé, ou source en panne : liste vide, aucune erreur.
import { supabaseSelect, supabaseInsert, supabaseUpdate } from '../db';
import { distanceMetres } from './geo';

export const DUREE_CACHE_HEURES = 6;
// Version du format en cache : l'augmenter rafraîchit tout de suite les caches existants.
export const VERSION_CACHE = 6;
export const RAYONS_AUTORISES = [10, 20, 50];
const HORIZON_JOURS = 45;
const MAX_EVENEMENTS = 40;

// Valeur texte d'un champ DATAtourisme (chaîne, objet multilingue ou tableau).
export function texte(v: any): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return texte(v[0]);
  if (typeof v === 'object') return texte(v.fr ?? v['@fr'] ?? v['@value'] ?? Object.values(v)[0]);
  return String(v);
}

// Première image trouvée dans la représentation principale (structure variable selon les sources).
// Une adresse sous une clé « locator » est une image même sans extension (serveurs de médias des
// offices de tourisme) ; ailleurs, on exige une extension d'image. Une adresse http est passée en https.
export function premiereImage(v: any, cle = ''): string | null {
  if (!v) return null;
  if (typeof v === 'string') {
    if (!/^https?:\/\//i.test(v)) return null;
    // Adresse en http : passée en https (sinon bloquée par le téléphone dans une page sécurisée).
    const url = v.replace(/^http:\/\//i, 'https://');
    return /locator/i.test(cle) || /\.(jpe?g|png|webp)(\?.*)?$/i.test(url) ? url : null;
  }
  if (Array.isArray(v)) { for (const x of v) { const u = premiereImage(x, cle); if (u) return u; } return null; }
  if (typeof v === 'object') { for (const [k, x] of Object.entries(v)) { const u = premiereImage(x, k); if (u) return u; } }
  return null;
}

// « {Noël} Casse noisette » → « Casse noisette » : étiquettes de classement de certaines sources.
export function nettoyerTitre(titre: string): string {
  return titre.replace(/^\s*(\{[^}]*\}\s*)+/, '').replace(/\s+/g, ' ').trim();
}

// Un « POI » DATAtourisme → événement au format de « Autour de moi » (ou null si inexploitable).
export function versEvenement(poi: any, origine: { lat: number; lng: number }, aujourdhui: string) {
  const titre = nettoyerTitre(texte(poi?.label));
  if (!titre || !poi?.uuid) return null;
  // La période en cours ou à venir la plus proche.
  const periodes = (Array.isArray(poi.takesPlaceAt) ? poi.takesPlaceAt : [])
    .filter((p: any) => p?.startDate && String(p.endDate || p.startDate).slice(0, 10) >= aujourdhui)
    .sort((a: any, b: any) => String(a.startDate).localeCompare(String(b.startDate)));
  const periode = periodes[0];
  if (!periode) return null;
  const debut = String(periode.startDate).slice(0, 10);
  const fin = String(periode.endDate || periode.startDate).slice(0, 10);
  const heure = /^\d{2}:\d{2}/.test(String(periode.startTime || '')) ? String(periode.startTime).slice(0, 5)
    : /T(\d{2}:\d{2})/.exec(String(periode.startTime || ''))?.[1] ?? null;

  const lieu = Array.isArray(poi.isLocatedAt) ? poi.isLocatedAt[0] : poi.isLocatedAt;
  const adresse = Array.isArray(lieu?.address) ? lieu.address[0] : lieu?.address;
  const ville = texte(adresse?.hasAddressCity?.label);
  const lat = parseFloat(lieu?.geo?.latitude);
  const lng = parseFloat(lieu?.geo?.longitude);
  const aCoords = Number.isFinite(lat) && Number.isFinite(lng);
  const description = texte(poi?.hasDescription?.[0]?.shortDescription ?? poi?.hasDescription?.shortDescription).trim();

  return {
    id: `dt-${poi.uuid}`,
    version: VERSION_CACHE,
    source: 'datatourisme',
    titre,
    description: description.length > 400 ? `${description.slice(0, 397).trimEnd()}…` : description || null,
    lieu: [texte(adresse?.streetAddress), ville].filter(Boolean).join(', ') || null,
    photo_url: premiereImage(poi?.hasMainRepresentation),
    date_debut: heure ? `${debut}T${heure}:00` : `${debut}T00:00:00`,
    date_fin: `${fin}T23:59:00`,
    toute_la_journee: !heure,
    en_cours: debut < aujourdhui,
    ...(aCoords ? { lat, lng } : {}),
    commune_nom: ville || 'Office de tourisme',
    commune_distance_km: aCoords ? Math.round(distanceMetres(origine.lat, origine.lng, lat, lng) / 100) / 10 : null,
  };
}

async function interrogerDatatourisme(env: any, lat: number, lng: number, rayon: number) {
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const fin = new Date(Date.now() + HORIZON_JOURS * 86400000).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    geo_distance: `${lat},${lng},${rayon}km`, start: aujourdhui, end: fin, lang: 'fr', page_size: '100',
    // Les sous-champs doivent être demandés explicitement (sinon l'API ne renvoie que le premier niveau).
    fields: 'uuid,label,takesPlaceAt,isLocatedAt.geo,isLocatedAt.address,hasDescription.shortDescription,'
      + 'hasMainRepresentation.hasRelatedResource.locator,hasMainRepresentation',
  });
  const res = await fetch(`https://api.datatourisme.fr/v1/entertainmentAndEvent?${params}`, {
    headers: { 'X-API-Key': env.DATATOURISME_API_KEY, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`DATAtourisme ${res.status}`);
  const data: any = await res.json();
  return (data?.objects ?? [])
    .map((poi: any) => versEvenement(poi, { lat, lng }, aujourdhui))
    .filter(Boolean)
    .sort((a: any, b: any) => (a.en_cours === b.en_cours ? a.date_debut.localeCompare(b.date_debut) : a.en_cours ? 1 : -1))
    .slice(0, MAX_EVENEMENTS);
}

// Événements touristiques autour d'une commune (par son slug), avec cache.
export async function evenementsTourisme(env: any, slug: string | undefined, rayonDemande: number) {
  if (!env.DATATOURISME_API_KEY || !slug) return [];
  const rayon = RAYONS_AUTORISES.includes(rayonDemande) ? rayonDemande : 20;
  const [commune] = await supabaseSelect(env, 'communes', { select: 'id,lat,lng', slug: `eq.${slug}` });
  if (!commune?.lat || !commune?.lng) return [];

  const [cache] = await supabaseSelect(env, 'evenements_tourisme_cache', {
    select: 'evenements,maj_le', commune_id: `eq.${commune.id}`, rayon_km: `eq.${rayon}`,
  }).catch(() => []);
  const cacheAJour = cache && (cache.evenements?.length ? cache.evenements[0]?.version === VERSION_CACHE : true);
  if (cacheAJour && Date.now() - new Date(cache.maj_le).getTime() < DUREE_CACHE_HEURES * 3600000) return cache.evenements ?? [];

  try {
    const evenements = await interrogerDatatourisme(env, commune.lat, commune.lng, rayon);
    const ligne = { evenements, maj_le: new Date().toISOString() };
    if (cache) await supabaseUpdate(env, 'evenements_tourisme_cache', ligne, { commune_id: `eq.${commune.id}`, rayon_km: `eq.${rayon}` });
    else await supabaseInsert(env, 'evenements_tourisme_cache', { commune_id: commune.id, rayon_km: rayon, ...ligne }).catch(() => {});
    return evenements;
  } catch (err) {
    console.warn('Agenda tourisme', (err as Error)?.message);
    return cache?.evenements ?? [];
  }
}

// — Santé de la source, pour le backoffice (« Aujourd'hui → Anomalies », état des lieux du 2026-12-02,
// point 4b) — Sans clé, ou si DATAtourisme refuse ou ne répond plus, evenementsTourisme() renvoie une
// liste vide SANS rien dire : l'agenda « Autour de moi » des habitants perd les fêtes des offices de
// tourisme en silence. Un appel minimal (1 résultat, 5 s au plus) au même point d'entrée, autour d'un
// point fixe de France, aucune donnée de commune envoyée. Résultat gardé en mémoire du Worker 1 h s'il
// est bon, 10 min sinon (pour voir vite la réparation) : quelques appels par jour au plus.
const POINT_TEST = { lat: 48.8566, lng: 2.3522 };
const MEMOIRE_SANTE_OK_MS = 3600_000;
const MEMOIRE_SANTE_KO_MS = 600_000;
export type SanteDatatourisme = { ok: true } | { ok: false; grave: boolean; raison: string };
let santeMemoire: { le: number; sante: SanteDatatourisme } | null = null;

export function oublierSanteDatatourisme() {
  santeMemoire = null;
}

export async function santeDatatourisme(env: any, maintenant = Date.now()): Promise<SanteDatatourisme> {
  if (santeMemoire) {
    const duree = santeMemoire.sante.ok ? MEMOIRE_SANTE_OK_MS : MEMOIRE_SANTE_KO_MS;
    if (maintenant - santeMemoire.le < duree) return santeMemoire.sante;
  }
  const sante = await testerDatatourisme(env);
  santeMemoire = { le: maintenant, sante };
  return sante;
}

async function testerDatatourisme(env: any): Promise<SanteDatatourisme> {
  if (!env.DATATOURISME_API_KEY) {
    return { ok: false, grave: true, raison: 'le secret DATATOURISME_API_KEY du Worker est absent' };
  }
  const params = new URLSearchParams({ geo_distance: `${POINT_TEST.lat},${POINT_TEST.lng},10km`, lang: 'fr', page_size: '1', fields: 'uuid' });
  try {
    const res = await fetch(`https://api.datatourisme.fr/v1/entertainmentAndEvent?${params}`, {
      headers: { 'X-API-Key': env.DATATOURISME_API_KEY, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401 || res.status === 403) return { ok: false, grave: true, raison: `la clé est refusée (erreur ${res.status} : expirée ou révoquée ?)` };
    if (res.status === 429) return { ok: false, grave: false, raison: 'le quota de la clé est dépassé (erreur 429)' };
    return { ok: false, grave: false, raison: `le service répond en erreur (${res.status})` };
  } catch {
    return { ok: false, grave: false, raison: 'le service ne répond pas (délai de 5 s dépassé ou réseau)' };
  }
}
