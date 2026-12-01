-- db/migrations/130_eveil_village.sql
-- 2026-12-01, validé par Léandre (« go pour tout ») : objectif collectif « Éveillez votre village ».
-- Dans un espace ouvert par les habitants (sans mairie équipée) :
--   palier 1 (10 habitants)         → le Mur des voisins s'ouvre à l'essai 30 jours (onglets_config,
--                                     offert_jusqu_au : refermé tout seul par fermerOngletsOfferts) ;
--   palier 2 (5 % de la population) → la commune est signalée pour présentation à la mairie.
-- Une seule fois par commune (dates ci-dessous). Logique : worker/src/lib/eveil-village.ts.
ALTER TABLE communes ADD COLUMN IF NOT EXISTS essai_mur_ouvert_le TIMESTAMPTZ;
ALTER TABLE communes ADD COLUMN IF NOT EXISTS mairie_a_presenter_le TIMESTAMPTZ;
