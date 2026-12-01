-- db/migrations/129_question_quiz_du_jour.sql
-- 2026-12-01, validé par Léandre (« go pour tout ») : rituels quotidiens gratuits sur l'accueil.
-- A. Question du jour : une opinion, un toucher, le résultat du village comparé à toute la France.
-- B. Quiz du village : 3 questions par jour, un seul essai, score partageable, série de jours.
-- Contenu : worker/src/lib/rituels-contenu.ts ; logique : worker/src/routes/rituels.ts.
-- Anti-farming : une réponse par habitant et par jour (UNIQUE), XP une seule fois.

CREATE TABLE IF NOT EXISTS reponses_question_jour (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jour DATE NOT NULL,
  choix SMALLINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, jour)
);
CREATE INDEX IF NOT EXISTS reponses_question_jour_jour_idx ON reponses_question_jour (jour, commune_id);

CREATE TABLE IF NOT EXISTS quiz_parties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jour DATE NOT NULL,
  reponses SMALLINT[] NOT NULL,
  score SMALLINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, jour)
);
CREATE INDEX IF NOT EXISTS quiz_parties_jour_idx ON quiz_parties (jour, commune_id);

-- Série de quiz (jours consécutifs joués).
ALTER TABLE users ADD COLUMN IF NOT EXISTS quiz_serie INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS quiz_dernier_jour DATE;
