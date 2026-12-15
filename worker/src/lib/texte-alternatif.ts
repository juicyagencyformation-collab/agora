// worker/src/lib/texte-alternatif.ts
// Accessibilité (RGAA 1.1 et 1.2, lot 3, 2026-12-15) : la description d'une photo, écrite par
// l'habitant qui la publie (« Que montre la photo ? »), est lue à voix haute par le lecteur d'écran
// et affichée sous la photo agrandie. Facultative : vide, l'app dit « Photo jointe à : <titre> ».
// Stockée avec la photo (colonne texte_alternatif ou photo_texte_alternatif, migration 137).
import { z } from 'zod';

export const LONGUEUR_MAX_TEXTE_ALTERNATIF = 200;

// Une seule ligne, espaces resserrés, caractères de contrôle retirés ; vide → null (pas de texte
// vide en base : l'app saurait mal distinguer « pas décrite » de « décrite par une chaîne vide »).
export function nettoyerTexteAlternatif(valeur: unknown): string | null {
  if (typeof valeur !== 'string') return null;
  const texte = valeur.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return texte ? texte.slice(0, LONGUEUR_MAX_TEXTE_ALTERNATIF) : null;
}

// Champ d'un formulaire : texte libre de 200 caractères au plus, ou null pour l'effacer.
export const texteAlternatifSchema = z.string().max(LONGUEUR_MAX_TEXTE_ALTERNATIF).nullable();

// Plusieurs photos envoyées ensemble : une description par photo, dans le même ordre que les clés.
export const textesAlternatifsSchema = z.array(z.string().max(LONGUEUR_MAX_TEXTE_ALTERNATIF).nullable()).max(10);

// Descriptions de photos déjà publiées, modifiées depuis le formulaire d'édition.
export const descriptionsPhotosSchema = z.array(z.object({
  id: z.string().uuid(),
  texte_alternatif: texteAlternatifSchema,
})).max(10);

// Description de la i-ème photo envoyée (tableau absent ou plus court : pas de description).
export function texteAlternatifPour(textes: (string | null)[] | undefined, index: number): string | null {
  return nettoyerTexteAlternatif(textes?.[index]);
}
