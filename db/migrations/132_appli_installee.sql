-- db/migrations/132_appli_installee.sql
-- 2026-12-01, demandé par Léandre : dans « Mes premiers pas », la mission « Publier une alerte »
-- (qui poussait à créer de faux signalements) est remplacée par « Installer l'application ».
-- L'appli note elle-même la première ouverture depuis l'écran d'accueil (affichage « standalone »).
ALTER TABLE users ADD COLUMN IF NOT EXISTS appli_installee_le TIMESTAMPTZ;
