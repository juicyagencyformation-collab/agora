-- db/migrations/141_conventions_offre_fin_mandat.sql
-- Offre d'une convention « Commune fondatrice » jusqu'au terme du mandat municipal en cours
-- (décidé par Léandre le 2026-12-17, après la délibération de Tourly n° 30-30/11/2026 : « mis à
-- disposition gratuitement jusqu'au terme du mandat municipal en cours »).
-- offre_fin_mandat = true : les onglets offerts (formule gratuite) ou l'accès complet offert (formule
-- payante avec première année offerte) courent de la mise en service au 31 mars 2032 inclus
-- (FIN_MANDAT_MUNICIPAL, worker/src/backoffice/convention-document.ts), sans reconduction tacite ;
-- ils se ferment seuls le lendemain (cron fermerOngletsOfferts). false = 12 mois, comme avant.
-- Comme le reste du contenu, figé par la signature du Prestataire (PATCH refusé ensuite).
-- commune_id et created_at : déjà sur la table (migration 088).

ALTER TABLE conventions ADD COLUMN IF NOT EXISTS offre_fin_mandat BOOLEAN NOT NULL DEFAULT false;
