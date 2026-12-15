-- db/migrations/140_geocachettes_brouillons.sql
-- Géocachettes : brouillons (validé par Léandre le 2026-12-15).
-- On prépare sa cachette au chaud (nom, récit, indice, taille, badge, photo), on relève la position
-- SUR PLACE en posant la boîte (le relevé s'enregistre dans le brouillon), puis on l'envoie à la
-- mairie de n'importe où. Un brouillon n'est visible que de son auteur : ni joueurs, ni mairie,
-- ni Plateforme-Agora. Tant qu'il est brouillon, position et engagement peuvent manquer ; ils sont
-- exigés à l'envoi (contrainte ci-dessous, en plus du contrôle du Worker).
-- releve_lat / releve_lng : le point relevé par le GPS du téléphone. L'épingle (lat / lng) ne peut
-- être ajustée qu'à 30 m au plus de ce point (contrôlé par le Worker) : la position reste fiable
-- pour la règle des 40 m, même quand on finit le brouillon chez soi.
-- 5 brouillons par personne au plus (Worker). commune_id et created_at : déjà sur la table (138) ;
-- created_at d'un brouillon envoyé = date de l'envoi (date de proposition vue par la mairie).

-- 1. Nouveau statut « brouillon ».
ALTER TABLE geocachettes DROP CONSTRAINT IF EXISTS geocachettes_statut_check;
ALTER TABLE geocachettes ADD CONSTRAINT geocachettes_statut_check
  CHECK (statut IN ('brouillon', 'en_attente', 'active', 'refusee', 'masquee', 'pause', 'archivee'));

-- 2. Position et engagement facultatifs pour un brouillon seulement.
ALTER TABLE geocachettes ALTER COLUMN lat DROP NOT NULL;
ALTER TABLE geocachettes ALTER COLUMN lng DROP NOT NULL;
ALTER TABLE geocachettes ALTER COLUMN engagement_le DROP NOT NULL;
ALTER TABLE geocachettes DROP CONSTRAINT IF EXISTS geocachettes_complete_hors_brouillon;
ALTER TABLE geocachettes ADD CONSTRAINT geocachettes_complete_hors_brouillon
  CHECK (statut = 'brouillon' OR (lat IS NOT NULL AND lng IS NOT NULL AND engagement_le IS NOT NULL));

-- 3. Point relevé par le GPS (référence de l'ajustement de l'épingle).
ALTER TABLE geocachettes ADD COLUMN IF NOT EXISTS releve_lat DOUBLE PRECISION CHECK (releve_lat BETWEEN -90 AND 90);
ALTER TABLE geocachettes ADD COLUMN IF NOT EXISTS releve_lng DOUBLE PRECISION CHECK (releve_lng BETWEEN -180 AND 180);

-- 4. Les brouillons d'une personne (compteur des 5, liste « Mes cachettes »).
CREATE INDEX IF NOT EXISTS idx_geocachettes_user_statut ON geocachettes (user_id, statut);

-- Vérification : la 1re requête doit renvoyer les 2 contraintes ; la 2e les 5 colonnes, toutes avec
-- is_nullable = YES (engagement_le, lat, lng, releve_lat, releve_lng).
SELECT conname FROM pg_constraint
 WHERE conrelid = 'geocachettes'::regclass AND conname IN ('geocachettes_statut_check', 'geocachettes_complete_hors_brouillon');
SELECT column_name, is_nullable FROM information_schema.columns
 WHERE table_name = 'geocachettes' AND column_name IN ('lat', 'lng', 'engagement_le', 'releve_lat', 'releve_lng')
 ORDER BY column_name;
