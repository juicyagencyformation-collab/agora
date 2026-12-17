-- db/migrations/142_communes_referent.sql
-- Référent·e de la commune (demandé par Léandre le 2026-12-17, pour Tourly : la secrétaire de mairie
-- qui suit Plateforme-Agora) : nom, fonction, email et téléphone, à côté des coordonnées de la mairie.
-- Réservé au backoffice : saisi dans la fiche commune (onglet Configuration), affiché dans son en-tête.
-- Jamais renvoyé par une route de l'application ni publié (les routes listent leurs colonnes une par
-- une, jamais select=*). Repris dans l'export des données de la commune (export-commune.ts).
-- commune_id et created_at : sans objet (colonnes de la table communes elle-même).

ALTER TABLE communes ADD COLUMN IF NOT EXISTS referent_nom TEXT;
ALTER TABLE communes ADD COLUMN IF NOT EXISTS referent_fonction TEXT;
ALTER TABLE communes ADD COLUMN IF NOT EXISTS referent_email TEXT;
ALTER TABLE communes ADD COLUMN IF NOT EXISTS referent_telephone TEXT;
