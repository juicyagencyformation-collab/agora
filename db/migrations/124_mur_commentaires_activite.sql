-- db/migrations/124_mur_commentaires_activite.sql
-- 2026-11-28, demandé par Léandre : sécuriser le Mur des voisins.
-- 1. Règle n°4 pour les commentaires : un commentaire se signale (masqué aussitôt, revue mairie).
-- 2. Règle n°6 (anti-farming) et anti-spam : l'activité du jour par habitant survit à la
--    suppression d'un message (publier / supprimer en boucle ne rapporte plus de points et ne
--    contourne pas la limite de messages ni l'espacement des notifications).
-- Logique : worker/src/routes/mur.ts ; purge des lignes d'activité : purgerMur (worker/src/cron.ts).
-- Note : posts.statut et mur_signalements existent déjà en base (créés directement dans Supabase,
-- sans migration) ; on reprend les mêmes valeurs de statut ('visible' / 'masquee').

ALTER TABLE comments ADD COLUMN IF NOT EXISTS statut TEXT NOT NULL DEFAULT 'visible'
  CHECK (statut IN ('visible', 'masquee'));

CREATE TABLE IF NOT EXISTS mur_commentaires_signalements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  comment_id UUID NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comment_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_mur_commentaires_signalements_commune ON mur_commentaires_signalements (commune_id);

-- Une ligne par habitant et par jour (heure de Paris).
CREATE TABLE IF NOT EXISTS mur_activite_jour (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jour DATE NOT NULL,
  nb_messages INTEGER NOT NULL DEFAULT 0,
  xp_attribue BOOLEAN NOT NULL DEFAULT false,
  derniere_notification_le TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (commune_id, user_id, jour)
);
