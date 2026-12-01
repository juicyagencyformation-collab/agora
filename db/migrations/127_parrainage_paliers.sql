-- db/migrations/127_parrainage_paliers.sql
-- 2026-12-01, demandé par Léandre : récompenser « comme il se doit » qui partage l'application.
-- Points progressifs (+40 XP par proche, bonus à chaque palier : 1, 3, 5, 10, 15, 25, 50) et
-- célébration plein écran à la prochaine ouverture de l'appli du parrain (il n'est pas forcément
-- connecté quand son proche valide son 3e jour). Logique : worker/src/lib/parrainage.ts.

-- Ce que ce parrainage a rapporté au parrain (base + bonus de palier) et son rang (1er, 2e…).
ALTER TABLE parrainages ADD COLUMN IF NOT EXISTS xp_parrain INTEGER NOT NULL DEFAULT 0;
ALTER TABLE parrainages ADD COLUMN IF NOT EXISTS rang INTEGER;
-- Célébration montée au parrain (null = encore à lui montrer).
ALTER TABLE parrainages ADD COLUMN IF NOT EXISTS celebre_le TIMESTAMPTZ;
-- Évite de chercher des célébrations à chaque ouverture de l'appli pour tout le monde.
ALTER TABLE users ADD COLUMN IF NOT EXISTS parrainage_a_celebrer BOOLEAN NOT NULL DEFAULT false;
