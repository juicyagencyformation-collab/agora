-- db/migrations/137_accessibilite_medias.sql
-- 2026-12-15, accessibilité (RGAA) lot 3, maquette validée par Léandre.
-- 1. Description des photos : une phrase écrite par l'habitant qui publie (« Que montre la photo ? »),
--    lue à voix haute par le lecteur d'écran et affichée sous la photo agrandie. Facultative : sans
--    elle, l'app dit « Photo jointe à : <titre> ». 200 caractères au plus.
-- 2. Transcription des souvenirs audio (Mémoire du village) : faite automatiquement (Whisper sur
--    Cloudflare Workers AI, quota gratuit, worker/src/lib/transcription.ts), corrigeable par l'auteur.
--    transcription_statut : en_attente (à faire, tâche horaire), automatique (faite par la machine),
--    corrigee (écrite ou relue par l'auteur : plus jamais écrasée), echec (3 essais ratés).
ALTER TABLE article_images ADD COLUMN IF NOT EXISTS texte_alternatif TEXT
  CHECK (char_length(texte_alternatif) <= 200);
ALTER TABLE alerte_images ADD COLUMN IF NOT EXISTS texte_alternatif TEXT
  CHECK (char_length(texte_alternatif) <= 200);
ALTER TABLE souvenir_images ADD COLUMN IF NOT EXISTS texte_alternatif TEXT
  CHECK (char_length(texte_alternatif) <= 200);
ALTER TABLE events ADD COLUMN IF NOT EXISTS photo_texte_alternatif TEXT
  CHECK (char_length(photo_texte_alternatif) <= 200);
ALTER TABLE coups_de_main ADD COLUMN IF NOT EXISTS photo_texte_alternatif TEXT
  CHECK (char_length(photo_texte_alternatif) <= 200);
ALTER TABLE etapes_chasse ADD COLUMN IF NOT EXISTS photo_texte_alternatif TEXT
  CHECK (char_length(photo_texte_alternatif) <= 200);

ALTER TABLE souvenirs ADD COLUMN IF NOT EXISTS transcription TEXT
  CHECK (char_length(transcription) <= 20000);
ALTER TABLE souvenirs ADD COLUMN IF NOT EXISTS transcription_statut TEXT
  CHECK (transcription_statut IN ('en_attente', 'automatique', 'corrigee', 'echec'));
ALTER TABLE souvenirs ADD COLUMN IF NOT EXISTS transcription_essais SMALLINT NOT NULL DEFAULT 0;

-- Souvenirs audio déjà publiés : la tâche horaire les transcrira, quelques-uns à chaque passage.
UPDATE souvenirs SET transcription_statut = 'en_attente'
  WHERE audio_r2_key IS NOT NULL AND transcription IS NULL AND transcription_statut IS NULL;

CREATE INDEX IF NOT EXISTS idx_souvenirs_transcription_en_attente
  ON souvenirs (created_at) WHERE transcription_statut = 'en_attente';

-- Vérification : nombre de souvenirs audio qui attendent leur transcription.
SELECT count(*) AS souvenirs_a_transcrire FROM souvenirs WHERE transcription_statut = 'en_attente';
