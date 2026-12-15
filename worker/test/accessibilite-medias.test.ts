// worker/test/accessibilite-medias.test.ts
// Accessibilité RGAA, lot 3 (2026-12-15, migration 137) :
//   - descriptions des photos écrites par les habitants (src/lib/texte-alternatif.ts) : une seule
//     ligne, 200 caractères au plus, vide → null, une description par photo dans l'ordre des clés ;
//   - transcription automatique des souvenirs audio (src/lib/transcription.ts) : jamais bloquante
//     (binding absent, panne → null), l'essai est compté AVANT l'appel au modèle, 3 essais puis
//     « echec », et une transcription écrite par l'auteur (« corrigee ») n'est jamais écrasée.
import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  nettoyerTexteAlternatif, texteAlternatifPour, textesAlternatifsSchema, descriptionsPhotosSchema,
  LONGUEUR_MAX_TEXTE_ALTERNATIF,
} from '../src/lib/texte-alternatif';
import {
  transcrireAudio, transcrireLigneSouvenir, transcrireSouvenirsEnAttente, octetsEnBase64, ESSAIS_MAX_TRANSCRIPTION,
} from '../src/lib/transcription';

const AUDIO = new TextEncoder().encode('faux-enregistrement').buffer;
const BASE = { SUPABASE_URL: 'https://fake.supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'fake-key' };

type Appel = { methode: string; url: URL; corps: any };

// Faux Supabase : enregistre chaque appel ; un GET renvoie `lignes`, le reste un tableau vide.
function stubSupabase(lignes: any[] = []): Appel[] {
  const appels: Appel[] = [];
  vi.stubGlobal('fetch', (url: string, init: any = {}) => {
    const methode = init.method ?? 'GET';
    appels.push({ methode, url: new URL(url), corps: init.body ? JSON.parse(init.body) : null });
    return Promise.resolve(new Response(JSON.stringify(methode === 'GET' ? lignes : []), { status: 200 }));
  });
  return appels;
}

function bucketAvec(fichiers: Record<string, ArrayBuffer>) {
  return { get: async (cle: string) => (fichiers[cle] ? { arrayBuffer: async () => fichiers[cle] } : null) };
}

const souvenir = (extra: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111', commune_id: 'commune-a', audio_r2_key: 'commune-a/souvenirs/a.webm',
  transcription_statut: 'en_attente', transcription_essais: 0, ...extra,
});

afterEach(() => vi.unstubAllGlobals());

describe('texte alternatif des photos', () => {
  it('nettoie : une ligne, espaces resserrés, caractères de contrôle retirés', () => {
    expect(nettoyerTexteAlternatif('  Le lavoir\n\tsous la neige  ')).toBe('Le lavoir sous la neige');
    expect(nettoyerTexteAlternatif('a\u0000b')).toBe('a b');
  });

  it('vide, blanc ou autre chose qu’un texte → null', () => {
    expect(nettoyerTexteAlternatif('')).toBeNull();
    expect(nettoyerTexteAlternatif('   \n ')).toBeNull();
    expect(nettoyerTexteAlternatif(null)).toBeNull();
    expect(nettoyerTexteAlternatif(42)).toBeNull();
  });

  it('coupe à 200 caractères', () => {
    expect(nettoyerTexteAlternatif('x'.repeat(500))).toHaveLength(LONGUEUR_MAX_TEXTE_ALTERNATIF);
  });

  it('une description par photo, dans l’ordre des clés ; tableau absent ou trop court → null', () => {
    expect(texteAlternatifPour(['Le pont', null, ' '], 0)).toBe('Le pont');
    expect(texteAlternatifPour(['Le pont', null, ' '], 1)).toBeNull();
    expect(texteAlternatifPour(['Le pont', null, ' '], 2)).toBeNull();
    expect(texteAlternatifPour(['Le pont'], 5)).toBeNull();
    expect(texteAlternatifPour(undefined, 0)).toBeNull();
  });

  it('les schémas refusent un texte trop long, plus de 10 photos et un id qui n’est pas un uuid', () => {
    expect(textesAlternatifsSchema.safeParse(['x'.repeat(201)]).success).toBe(false);
    expect(textesAlternatifsSchema.safeParse(Array(11).fill('a')).success).toBe(false);
    expect(textesAlternatifsSchema.safeParse(['Le lavoir', null]).success).toBe(true);
    expect(descriptionsPhotosSchema.safeParse([{ id: 'pas-un-uuid', texte_alternatif: 'a' }]).success).toBe(false);
    expect(descriptionsPhotosSchema.safeParse([{ id: souvenir().id, texte_alternatif: null }]).success).toBe(true);
  });
});

describe('transcrireAudio', () => {
  it('sans binding AI (tests, panne de configuration) → null, jamais d’erreur', async () => {
    expect(await transcrireAudio(BASE, AUDIO)).toBeNull();
  });

  it('envoie l’audio en base64, en français, et renvoie le texte nettoyé', async () => {
    const run = vi.fn(async () => ({ text: '  Mon grand-père\n tenait la forge.  ' }));
    const texte = await transcrireAudio({ ...BASE, AI: { run } }, AUDIO);
    expect(texte).toBe('Mon grand-père tenait la forge.');
    const [modele, entree] = run.mock.calls[0] as any[];
    expect(modele).toBe('@cf/openai/whisper-large-v3-turbo');
    expect(entree.language).toBe('fr');
    expect(atob(entree.audio)).toBe('faux-enregistrement');
  });

  it('panne du modèle ou texte vide → null', async () => {
    expect(await transcrireAudio({ ...BASE, AI: { run: async () => { throw new Error('quota'); } } }, AUDIO)).toBeNull();
    expect(await transcrireAudio({ ...BASE, AI: { run: async () => ({ text: '   ' }) } }, AUDIO)).toBeNull();
  });

  it('encode en base64 un gros fichier par blocs sans perdre d’octet', () => {
    const octets = new Uint8Array(100_000).map((_, i) => i % 256);
    const decode = Uint8Array.from(atob(octetsEnBase64(octets.buffer)), (ch) => ch.charCodeAt(0));
    expect(decode).toEqual(octets);
  });
});

describe('transcrireLigneSouvenir', () => {
  const fichiers = { 'commune-a/souvenirs/a.webm': AUDIO };

  it('réussite : essai compté d’abord, puis texte + statut « automatique », filtré sur en_attente et la commune', async () => {
    const appels = stubSupabase();
    const env = { ...BASE, BUCKET_R2: bucketAvec(fichiers), AI: { run: async () => ({ text: 'Bonjour' }) } };
    expect(await transcrireLigneSouvenir(env, souvenir())).toBe('automatique');
    expect(appels.map((a) => a.corps)).toEqual([
      { transcription_essais: 1 },
      { transcription: 'Bonjour', transcription_statut: 'automatique' },
    ]);
    for (const a of appels) {
      expect(a.methode).toBe('PATCH');
      expect(a.url.searchParams.get('commune_id')).toBe('eq.commune-a');
      expect(a.url.searchParams.get('transcription_statut')).toBe('eq.en_attente');
    }
  });

  it('échec du modèle : reste en attente tant qu’il reste des essais', async () => {
    const appels = stubSupabase();
    const env = { ...BASE, BUCKET_R2: bucketAvec(fichiers), AI: { run: async () => { throw new Error('panne'); } } };
    expect(await transcrireLigneSouvenir(env, souvenir({ transcription_essais: 0 }))).toBe('en_attente');
    expect(appels.map((a) => a.corps)).toEqual([{ transcription_essais: 1 }]);
  });

  it(`au ${ESSAIS_MAX_TRANSCRIPTION}e essai raté : statut « echec »`, async () => {
    const appels = stubSupabase();
    const env = { ...BASE, BUCKET_R2: bucketAvec(fichiers), AI: { run: async () => ({ text: '' }) } };
    expect(await transcrireLigneSouvenir(env, souvenir({ transcription_essais: ESSAIS_MAX_TRANSCRIPTION - 1 }))).toBe('echec');
    expect(appels.map((a) => a.corps)).toEqual([
      { transcription_essais: ESSAIS_MAX_TRANSCRIPTION },
      { transcription_statut: 'echec' },
    ]);
  });

  it('fichier audio introuvable : « echec » tout de suite, sans appeler le modèle', async () => {
    const appels = stubSupabase();
    const run = vi.fn();
    expect(await transcrireLigneSouvenir({ ...BASE, BUCKET_R2: bucketAvec({}), AI: { run } }, souvenir())).toBe('echec');
    expect(run).not.toHaveBeenCalled();
    expect(appels.map((a) => a.corps)).toEqual([{ transcription_statut: 'echec' }]);
  });

  it('ne touche jamais une transcription corrigée par l’auteur, ni un souvenir sans audio', async () => {
    const appels = stubSupabase();
    const run = vi.fn();
    const env = { ...BASE, BUCKET_R2: bucketAvec(fichiers), AI: { run } };
    expect(await transcrireLigneSouvenir(env, souvenir({ transcription_statut: 'corrigee' }))).toBe('corrigee');
    expect(await transcrireLigneSouvenir(env, souvenir({ audio_r2_key: null }))).toBe('en_attente');
    expect(run).not.toHaveBeenCalled();
    expect(appels).toHaveLength(0);
  });
});

describe('transcrireSouvenirsEnAttente (tâche horaire)', () => {
  it('sans binding AI : ne lit même pas la base', async () => {
    const appels = stubSupabase();
    await transcrireSouvenirsEnAttente(BASE);
    expect(appels).toHaveLength(0);
  });

  it('lit seulement les souvenirs en attente avec des essais restants, les plus anciens d’abord, 2 au plus', async () => {
    const appels = stubSupabase([]);
    await transcrireSouvenirsEnAttente({ ...BASE, AI: { run: vi.fn() } });
    expect(appels).toHaveLength(1);
    const p = appels[0].url.searchParams;
    expect(p.get('transcription_statut')).toBe('eq.en_attente');
    expect(p.get('transcription_essais')).toBe(`lt.${ESSAIS_MAX_TRANSCRIPTION}`);
    expect(p.get('order')).toBe('created_at.asc');
    expect(p.get('limit')).toBe('2');
    expect(p.get('select')).not.toContain('*');
  });
});
