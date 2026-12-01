// worker/src/lib/decouvrir-commune.ts
// « Découvrir ma commune » (migration 131, lot 4, 2026-12-01) : du contenu public et automatique
// pour qu'un village ne soit jamais vide dès le premier jour.
// - Wikipédia : l'article de la commune est retrouvé par son code INSEE sur Wikidata (P374), jamais
//   par son nom (homonymes). On garde l'introduction et la section « Histoire » (texte CC BY-SA,
//   source et lien affichés).
// - Monuments historiques : base Mérimée du ministère de la Culture, via l'API tabulaire de
//   data.gouv.fr (Licence Ouverte), filtrée sur le code INSEE.
// Mis en cache 30 jours par commune (table decouvertes_communes). Toute source en panne est
// simplement absente : jamais d'erreur pour l'habitant.
import { supabaseSelect, supabaseInsert, supabaseUpdate } from '../db';

export const DUREE_CACHE_JOURS = 30;
const AGENT = 'PlateformeAgora/1.0 (https://plateforme-agora.fr; contact@plateforme-agora.fr)';
// Ressource CSV « Immeubles protégés au titre des Monuments historiques » du ministère de la Culture.
const RESSOURCE_MERIMEE = '3a52af4a-f9da-4dcc-8110-b07774dfb3bc';
const MAX_CARACTERES_HISTOIRE = 1400;
const MAX_MONUMENTS = 30;

async function json(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { 'User-Agent': AGENT, Accept: 'application/json', ...(init.headers || {}) } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<any>;
}

// Coupe proprement un texte à la fin d'une phrase, sous une longueur donnée.
export function couperTexte(texte: string, max: number): { texte: string; coupe: boolean } {
  const propre = texte.replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (propre.length <= max) return { texte: propre, coupe: false };
  const morceau = propre.slice(0, max);
  const fin = Math.max(morceau.lastIndexOf('. '), morceau.lastIndexOf('.\n'));
  return { texte: (fin > max * 0.5 ? morceau.slice(0, fin + 1) : `${morceau.trimEnd()}…`).trim(), coupe: true };
}

// Texte brut d'un article (sections « == Titre == ») → introduction et section Histoire.
export function extraireSections(texte: string): { intro: string; histoire: string | null } {
  const parties = texte.split(/\n(?===+ )/);
  const intro = parties[0].trim();
  const debut = parties.findIndex((p) => /^==\s*Histoire\s*==/i.test(p));
  if (debut < 0) return { intro, histoire: null };
  // La section Histoire et ses sous-sections (=== … ===), jusqu'à la section suivante de niveau 2.
  // Un intertitre devient une ligne « §Titre » (affichée en petit titre) ; un intertitre sans texte
  // dessous (sous-section qui n'a que des sous-sous-sections) est gardé seulement s'il en a.
  const morceaux = [parties[debut].replace(/^==\s*Histoire\s*==\s*/i, '').trim()];
  for (let i = debut + 1; i < parties.length && /^===/.test(parties[i]); i++) {
    const m = parties[i].match(/^=+\s*([^=]+?)\s*=+\s*([\s\S]*)$/);
    if (m) morceaux.push(`§${m[1]}${m[2].trim() ? `\n${m[2].trim()}` : ''}`);
  }
  const histoire = nettoyerIntertitres(morceaux.filter(Boolean).join('\n\n'));
  return { intro, histoire: histoire.replace(/§[^\n]*/g, '').trim().length > 40 ? histoire : null };
}

// Retire les intertitres suivis d'aucun texte (ou d'un autre intertitre), y compris en fin de texte.
export function nettoyerIntertitres(texte: string): string {
  const lignes = texte.split('\n').map((l) => l.trim()).filter(Boolean);
  const gardees = lignes.filter((l, i) => !l.startsWith('§') || (lignes[i + 1] && !lignes[i + 1].startsWith('§')));
  return gardees.join('\n');
}

export async function lireWikipedia(codeInsee: string) {
  const requete = `SELECT ?article WHERE { ?item wdt:P374 "${codeInsee}". ?article schema:about ?item; schema:isPartOf <https://fr.wikipedia.org/>. } LIMIT 1`;
  const sparql = await json(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(requete)}`);
  const url = sparql?.results?.bindings?.[0]?.article?.value as string | undefined;
  if (!url) return null;
  const titre = decodeURIComponent(url.split('/wiki/')[1] || '');
  if (!titre) return null;
  const [resume, article] = await Promise.all([
    json(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titre)}`).catch(() => null),
    json(`https://fr.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&format=json&titles=${encodeURIComponent(titre)}`).catch(() => null),
  ]);
  const page: any = article ? Object.values(article?.query?.pages ?? {})[0] : null;
  const { intro, histoire } = extraireSections(page?.extract ?? '');
  const introCoupee = couperTexte(intro || resume?.extract || '', 700);
  const histoireCoupee = histoire ? couperTexte(histoire, MAX_CARACTERES_HISTOIRE) : null;
  return {
    titre: resume?.title ?? titre.replace(/_/g, ' '),
    intro: introCoupee.texte,
    histoire: histoireCoupee ? nettoyerIntertitres(histoireCoupee.texte) : null,
    image: resume?.thumbnail?.source ?? null,
    url,
  };
}

export async function lireMonuments(codeInsee: string) {
  const d = await json(`https://tabular-api.data.gouv.fr/api/resources/${RESSOURCE_MERIMEE}/data/?COG_Insee_lors_de_la_protection__exact=${encodeURIComponent(codeInsee)}&page_size=${MAX_MONUMENTS}`);
  return (d?.data ?? []).map((m: any) => {
    const [lat, lng] = String(m.coordonnees_au_format_WGS84 || '').split(',').map(Number);
    const protection = String(m.Date_et_typologie_de_la_protection || '');
    return {
      reference: m.Reference,
      titre: m.Titre_editorial_de_la_notice || m.Denomination_de_l_edifice || 'Monument',
      siecle: m.Siecle_de_la_campagne_principale_de_construction || null,
      protection: /class/i.test(protection) ? 'classé' : /inscri/i.test(protection) ? 'inscrit' : null,
      ...(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
    };
  }).filter((m: any) => m.reference);
}

// Lecture (avec cache) pour une commune. codeInsee : celui de sa fiche prospect.
export async function decouvrirCommune(env: any, commune_id: string) {
  const [cache] = await supabaseSelect(env, 'decouvertes_communes', { select: 'wikipedia,monuments,maj_le', commune_id: `eq.${commune_id}` });
  const frais = cache && Date.now() - new Date(cache.maj_le).getTime() < DUREE_CACHE_JOURS * 86400000;
  if (frais) return { wikipedia: cache.wikipedia, monuments: cache.monuments };

  const [prospect] = await supabaseSelect(env, 'prospects', { select: 'code_insee', commune_id: `eq.${commune_id}`, limit: '1' });
  const codeInsee = prospect?.code_insee;
  if (!codeInsee) return cache ? { wikipedia: cache.wikipedia, monuments: cache.monuments } : { wikipedia: null, monuments: [] };

  const [wikipedia, monuments] = await Promise.all([
    lireWikipedia(codeInsee).catch((e) => { console.warn('Découvrir : Wikipédia', e?.message); return cache?.wikipedia ?? null; }),
    lireMonuments(codeInsee).catch((e) => { console.warn('Découvrir : Mérimée', e?.message); return cache?.monuments ?? []; }),
  ]);
  const ligne = { wikipedia, monuments, maj_le: new Date().toISOString() };
  try {
    if (cache) await supabaseUpdate(env, 'decouvertes_communes', ligne, { commune_id: `eq.${commune_id}` });
    else await supabaseInsert(env, 'decouvertes_communes', { commune_id, ...ligne });
  } catch { /* deux ouvertures simultanées : le cache sera écrit par l'autre */ }
  return { wikipedia, monuments };
}
