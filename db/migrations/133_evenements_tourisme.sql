-- db/migrations/133_evenements_tourisme.sql
-- 2026-12-01, lot 4 (« go pour tout ») : agenda jamais vide. Les fêtes et manifestations publiées
-- par les offices de tourisme (DATAtourisme, API api.datatourisme.fr, Licence Ouverte) autour d'une
-- commune s'ajoutent à « Agenda → Autour de moi ». Mise en cache 6 h par commune et par rayon pour
-- ménager le quota de la clé. Logique : worker/src/lib/agenda-tourisme.ts.
CREATE TABLE IF NOT EXISTS evenements_tourisme_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  rayon_km INTEGER NOT NULL,
  evenements JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  maj_le TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (commune_id, rayon_km)
);
