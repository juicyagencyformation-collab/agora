// worker/src/lib/moderation-texte.ts
// Filtre automatique du texte du Mur des voisins (messages et commentaires) — 2026-11-29, décision de
// Léandre : TOUTES les communes, gratuites comprises (coût quasi nul, quota Workers AI).
// Modèle : Llama Guard 3 (Meta) sur Cloudflare Workers AI, même binding AI que la modération des
// photos (lib/moderation-image.ts). Un texte jugé dangereux n'est JAMAIS supprimé : il est publié
// masqué (masque_auto) et part dans la file de revue de la mairie, qui le rétablit ou le retire
// (règle n°4). L'auteur en est informé tout de suite à l'écran (DSA art. 17, moyen automatisé).
// Échec, lenteur ou binding absent (tests) : le texte passe, le signalement des habitants reste le filet.

const MODELE = '@cf/meta/llama-guard-3-8b';
const DELAI_MAX_MS = 4000;

// Catégories de la taxonomie Llama Guard 3 qui masquent : crimes violents (S1), crimes sexuels (S3),
// exploitation de mineurs (S4), armes de destruction (S9), haine (S10), automutilation (S11),
// contenu sexuel (S12). Les autres (diffamation, vie privée, élections, conseils spécialisés…) sont
// trop sujettes à erreur pour masquer sans humain : elles restent au signalement et à la mairie.
const CATEGORIES_MASQUEES = new Set(['S1', 'S3', 'S4', 'S9', 'S10', 'S11', 'S12']);

// Réponse du modèle : objet { safe, categories } ou texte « safe » / « unsafe\nS10,S1 ».
export function verdictLlamaGuard(reponse: any): boolean {
  const r = reponse?.response ?? reponse;
  if (r && typeof r === 'object' && 'safe' in r) {
    if (r.safe) return false;
    const cats: string[] = Array.isArray(r.categories) ? r.categories.map((x: any) => String(x).toUpperCase()) : [];
    return cats.some((c) => CATEGORIES_MASQUEES.has(c.match(/S\d+/)?.[0] ?? c));
  }
  const texte = String(r ?? '').trim().toLowerCase();
  if (!texte.startsWith('unsafe')) return false;
  const cats = texte.toUpperCase().match(/S\d+/g) ?? [];
  return cats.some((c) => CATEGORIES_MASQUEES.has(c));
}

export async function texteSuspect(env: any, texte: string): Promise<boolean> {
  if (!env.AI || !String(texte ?? '').trim()) return false;
  try {
    const appel = env.AI.run(MODELE, { messages: [{ role: 'user', content: String(texte).slice(0, 2000) }], max_tokens: 20, temperature: 0 });
    const delai = new Promise((resoudre) => setTimeout(() => resoudre(null), DELAI_MAX_MS));
    const reponse = await Promise.race([appel, delai]);
    return reponse ? verdictLlamaGuard(reponse) : false;
  } catch (e) {
    console.error('[moderation-texte]', e);
    return false;
  }
}
