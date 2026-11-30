-- db/migrations/126_parrainage.sql
-- 2026-11-30, validé par Léandre : un habitant invite ses proches, qui s'inscrivent dans LEUR
-- commune (la même ou une autre). Exception encadrée à l'isolation entre communes (CLAUDE.md,
-- règle n°2) : le parrainage est le seul endroit où une inscription dans une commune crédite des
-- points à un compte d'une autre commune. Logique : worker/src/lib/parrainage.ts ;
-- tests : worker/test/parrainage.test.ts.
-- Anti-farming : points versés seulement quand le proche s'est servi de l'appli 3 jours différents,
-- un seul parrain par compte, jamais soi-même (même email), plafond de 10 parrainages payés / 30 j.

-- Code personnel aléatoire (jamais l'identifiant du compte), créé au premier affichage.
ALTER TABLE users ADD COLUMN IF NOT EXISTS code_parrainage TEXT UNIQUE;
-- Le compte a été parrainé et attend sa validation (évite une requête quotidienne pour tous).
ALTER TABLE users ADD COLUMN IF NOT EXISTS parrainage_en_attente BOOLEAN NOT NULL DEFAULT false;
-- Compteurs des badges « Ambassadeur » (mis à jour à chaque parrainage validé).
ALTER TABLE users ADD COLUMN IF NOT EXISTS parrainages_valides INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS parrainages_communes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS parrainages_pionniers INTEGER NOT NULL DEFAULT 0;

-- Le code voyage avec la demande d'inscription envoyée par email (rejoindre.html).
ALTER TABLE activations_libres ADD COLUMN IF NOT EXISTS code_ami TEXT;

CREATE TABLE IF NOT EXISTS parrainages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,          -- commune du PARRAIN
  parrain_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filleul_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  filleul_commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  meme_commune BOOLEAN NOT NULL DEFAULT false,
  premier_habitant BOOLEAN NOT NULL DEFAULT false,   -- le proche est le 1er habitant inscrit de sa commune
  statut TEXT NOT NULL DEFAULT 'en_attente' CHECK (statut IN ('en_attente', 'valide', 'annule')),
  xp_attribue BOOLEAN NOT NULL DEFAULT false,         -- false si le plafond mensuel était atteint
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  valide_le TIMESTAMPTZ,
  UNIQUE (filleul_id)                                 -- un seul parrain par compte
);
CREATE INDEX IF NOT EXISTS parrainages_parrain_idx ON parrainages (parrain_id, statut);
