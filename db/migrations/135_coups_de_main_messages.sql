-- db/migrations/135_coups_de_main_messages.sql
-- 2026-12-03, demandé par Léandre : Entraide, l'auteur d'une annonce n'avait aucun moyen de joindre
-- une personne intéressée qui n'avait pas laissé de coordonnées. Une conversation privée par
-- intérêt (auteur ↔ personne intéressée), visible de ces deux seules personnes ; la mairie ne voit
-- qu'un message SIGNALÉ (règle 4 : signalement → masquage immédiat → revue mairie), et un message
-- signalé ferme la conversation. Pas d'XP. Tout part avec l'intérêt (retrait) ou l'annonce
-- (suppression, purge après expiration) : ON DELETE CASCADE.
CREATE TABLE IF NOT EXISTS coups_de_main_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  annonce_id UUID NOT NULL REFERENCES coups_de_main(id) ON DELETE CASCADE,
  interet_id UUID NOT NULL REFERENCES coups_de_main_interets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,          -- expéditeur
  texte TEXT NOT NULL CHECK (char_length(texte) BETWEEN 1 AND 1000),
  lu_at TIMESTAMPTZ,                                                     -- lu par le destinataire
  masque BOOLEAN NOT NULL DEFAULT false,                                 -- signalé, en attente de la mairie
  signale_par UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Fermée au premier signalement ; rouverte si la mairie rétablit le message, fermée pour de bon si
-- elle le supprime (signalement fondé).
ALTER TABLE coups_de_main_interets ADD COLUMN IF NOT EXISTS conversation_fermee BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_coups_de_main_messages_interet ON coups_de_main_messages (interet_id, created_at);
CREATE INDEX IF NOT EXISTS idx_coups_de_main_messages_annonce ON coups_de_main_messages (annonce_id) WHERE lu_at IS NULL;

-- Vérification : doit renvoyer 0.
SELECT count(*) AS messages FROM coups_de_main_messages;
