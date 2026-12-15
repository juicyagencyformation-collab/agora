// worker/src/lib/transcription.ts
// Transcription automatique des souvenirs audio de la Mémoire du village (accessibilité RGAA 4.1,
// lot 3, 2026-12-15) : le texte de ce qui est dit, pour les personnes sourdes ou malentendantes et
// pour lire sans le son. L'auteur peut le corriger (statut « corrigee », plus jamais écrasé).
//
// Fournisseur : Whisper (modèle libre, licence MIT) sur Cloudflare Workers AI, même binding AI que le
// filtre des photos, dans le quota gratuit journalier. Décision de Léandre (2026-12-15) : à terme, un
// serveur de transcription à nous (whisper.cpp chez un hébergeur français, docs/idees-pour-l-appli.md).
// Ce jour-là, SEULE transcrireAudio() change : tout le reste (statuts, essais, tâche horaire) reste.
//
// Jamais bloquant : binding absent (tests), quota épuisé, format refusé ou panne → le souvenir est
// publié quand même, la transcription reste « en_attente » et la tâche horaire réessaie (3 essais).
import { supabaseSelect, supabaseUpdate } from '../db';

const MODELE_TRANSCRIPTION = '@cf/openai/whisper-large-v3-turbo';
export const ESSAIS_MAX_TRANSCRIPTION = 3;
const LONGUEUR_MAX_TRANSCRIPTION = 20000;
// Souvenirs traités par passage de la tâche horaire : chacun coûte 4 sous-requêtes (essai compté,
// lecture R2, modèle, résultat) sur les 50 permises par appel du Worker (offre gratuite), partagées
// avec les autres tâches horaires. 2 par heure = 48 par jour, bien au-delà du besoin d'un village.
const SOUVENIRS_PAR_PASSAGE = 2;

// Encodage par blocs : bien plus rapide qu'un caractère à la fois sur un fichier de plusieurs Mo
// (le temps de calcul du Worker est compté).
export function octetsEnBase64(donnees: ArrayBuffer): string {
  const octets = new Uint8Array(donnees);
  const morceaux: string[] = [];
  for (let i = 0; i < octets.length; i += 0x8000) {
    morceaux.push(String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000) as unknown as number[]));
  }
  return btoa(morceaux.join(''));
}

// LE point de passage vers le fournisseur. Renvoie le texte, ou null si rien n'a pu être transcrit.
export async function transcrireAudio(env: any, donnees: ArrayBuffer): Promise<string | null> {
  if (!env.AI || !donnees?.byteLength) return null;
  try {
    const reponse: any = await env.AI.run(MODELE_TRANSCRIPTION, {
      audio: octetsEnBase64(donnees),
      language: 'fr',
      vad_filter: true, // ignore les silences du début et de la fin
    });
    const texte = String(reponse?.text ?? '').replace(/\s+/g, ' ').trim();
    return texte ? texte.slice(0, LONGUEUR_MAX_TRANSCRIPTION) : null;
  } catch (e) {
    console.error('[transcription]', e);
    return null;
  }
}

type SouvenirATranscrire = {
  id: string;
  commune_id: string;
  audio_r2_key: string | null;
  transcription_statut: string | null;
  transcription_essais: number | null;
};

// Transcrit un souvenir dont on a déjà la ligne. Ne touche jamais une transcription écrite ou
// corrigée par l'auteur. Renvoie le statut final.
export async function transcrireLigneSouvenir(env: any, s: SouvenirATranscrire): Promise<string | null> {
  if (!s.audio_r2_key || s.transcription_statut !== 'en_attente') return s.transcription_statut;
  const filtre = { id: `eq.${s.id}`, commune_id: `eq.${s.commune_id}`, transcription_statut: 'eq.en_attente' };

  const objet = env.BUCKET_R2 ? await env.BUCKET_R2.get(s.audio_r2_key) : null;
  if (!objet) {
    // Fichier introuvable : inutile de réessayer.
    await supabaseUpdate(env, 'souvenirs', { transcription_statut: 'echec' }, filtre);
    return 'echec';
  }
  // L'essai est compté AVANT d'appeler le modèle : si le Worker est interrompu pendant le calcul
  // (temps dépassé), l'essai compte quand même et le souvenir ne bloque pas la file indéfiniment.
  const essais = (s.transcription_essais ?? 0) + 1;
  await supabaseUpdate(env, 'souvenirs', { transcription_essais: essais }, filtre);
  const texte = await transcrireAudio(env, await objet.arrayBuffer());
  if (texte) {
    // Filtre sur transcription_statut : si l'auteur a écrit sa transcription entre-temps, on n'y touche pas.
    await supabaseUpdate(env, 'souvenirs', { transcription: texte, transcription_statut: 'automatique' }, filtre);
    return 'automatique';
  }
  if (essais < ESSAIS_MAX_TRANSCRIPTION) return 'en_attente';
  await supabaseUpdate(env, 'souvenirs', { transcription_statut: 'echec' }, filtre);
  return 'echec';
}

const COLONNES_A_TRANSCRIRE = 'id,commune_id,audio_r2_key,transcription_statut,transcription_essais';

// Juste après la publication d'un souvenir audio (lancé en arrière-plan, la réponse n'attend pas).
export async function transcrireSouvenir(env: any, commune_id: string, souvenir_id: string): Promise<string | null> {
  try {
    const [s] = await supabaseSelect(env, 'souvenirs', {
      select: COLONNES_A_TRANSCRIRE, id: `eq.${souvenir_id}`, commune_id: `eq.${commune_id}`,
    });
    return s ? await transcrireLigneSouvenir(env, s) : null;
  } catch (e) {
    console.error('[transcription]', e);
    return null;
  }
}

// Tâche horaire : les souvenirs restés en attente (quota du jour épuisé, panne, enregistrement long,
// souvenirs publiés avant la migration 137), les plus anciens d'abord, quelques-uns à la fois.
export async function transcrireSouvenirsEnAttente(env: any): Promise<void> {
  if (!env.AI) return;
  const souvenirs = await supabaseSelect(env, 'souvenirs', {
    select: COLONNES_A_TRANSCRIRE, transcription_statut: 'eq.en_attente',
    transcription_essais: `lt.${ESSAIS_MAX_TRANSCRIPTION}`, order: 'created_at.asc', limit: String(SOUVENIRS_PAR_PASSAGE),
  });
  for (const s of souvenirs) await transcrireLigneSouvenir(env, s);
}
