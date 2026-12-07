-- db/migrations/136_chasses_couverture.sql
-- 2026-12-07, refonte de l'onglet Explorer demandée par Léandre (« ça doit être beau à voir et
-- donner envie ») : chaque parcours peut avoir une PHOTO DE COUVERTURE, choisie par la mairie.
-- Pas la photo d'une étape : celle-ci est la récompense qu'on découvre en arrivant sur place, la
-- montrer en couverture gâcherait la surprise. Sans couverture, l'app dessine une illustration.
-- Même schéma que les photos d'étapes : URL publique (construite depuis R2_PUBLIC_BASE à l'envoi)
-- + clé R2 (pour effacer le fichier quand la photo est remplacée ou le parcours supprimé).
ALTER TABLE chasses_tresor ADD COLUMN IF NOT EXISTS couverture_url TEXT;
ALTER TABLE chasses_tresor ADD COLUMN IF NOT EXISTS couverture_r2_key TEXT;

-- Vérification : doit renvoyer 0 (aucun parcours n'a encore de couverture).
SELECT count(*) AS avec_couverture FROM chasses_tresor WHERE couverture_url IS NOT NULL;
