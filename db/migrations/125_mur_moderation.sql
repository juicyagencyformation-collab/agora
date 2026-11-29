-- db/migrations/125_mur_moderation.sql
-- 2026-11-29, demandé par Léandre : modération du Mur des voisins.
-- A. Retrait motivé d'un message ou d'un commentaire (DSA art. 17 : motif + email à l'auteur).
-- B. Suspension d'un habitant du mur pour 7, 30 ou 90 jours par la mairie.
-- C. Filtre automatique (IA) : un message ou commentaire jugé haineux, violent ou sexuel est masqué
--    à la publication (jamais supprimé) et part dans la file de revue de la mairie.
-- Logique : worker/src/lib/moderation-publications.ts, worker/src/lib/moderation-texte.ts,
-- worker/src/routes/mur.ts.

-- C. Masqué par le filtre automatique (affiché à la mairie dans la file de revue).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS masque_auto BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE comments ADD COLUMN IF NOT EXISTS masque_auto BOOLEAN NOT NULL DEFAULT false;

-- B. Suspension du mur (jusqu'à la date incluse) et son motif.
ALTER TABLE users ADD COLUMN IF NOT EXISTS mur_suspendu_jusqu DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS mur_suspension_motif TEXT;

-- A et B dans l'historique des décisions. Les messages du mur sont effacés au bout de 24 ou 48 h :
-- un court extrait (200 caractères) garde la preuve de ce qui a été retiré, 3 ans comme le reste.
ALTER TABLE moderation_decisions ADD COLUMN IF NOT EXISTS post_id UUID REFERENCES posts(id) ON DELETE SET NULL;
ALTER TABLE moderation_decisions ADD COLUMN IF NOT EXISTS comment_id UUID REFERENCES comments(id) ON DELETE SET NULL;
ALTER TABLE moderation_decisions ADD COLUMN IF NOT EXISTS habitant_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE moderation_decisions ADD COLUMN IF NOT EXISTS extrait TEXT;
ALTER TABLE moderation_decisions DROP CONSTRAINT IF EXISTS moderation_decisions_type_check;
ALTER TABLE moderation_decisions ADD CONSTRAINT moderation_decisions_type_check CHECK (type IN (
  'retrait', 'restauration', 'suspension', 'fin_suspension', 'masquage_partage', 'fin_masquage_partage',
  'suspension_mur', 'fin_suspension_mur'
));
