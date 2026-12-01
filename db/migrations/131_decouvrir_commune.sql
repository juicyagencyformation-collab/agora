-- db/migrations/131_decouvrir_commune.sql
-- 2026-12-01, validé par Léandre (« go pour tout », lot 4) : « Découvrir ma commune ».
-- Contenu public, automatique, jamais vide dès le premier jour : résumé et histoire tirés de
-- Wikipédia (via le code INSEE sur Wikidata, licence CC BY-SA) et monuments historiques de la base
-- Mérimée du ministère de la Culture (data.gouv.fr, Licence Ouverte). Mis en cache 30 jours par
-- commune. Logique : worker/src/lib/decouvrir-commune.ts.
CREATE TABLE IF NOT EXISTS decouvertes_communes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  wikipedia JSONB,
  monuments JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  maj_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (commune_id)
);
