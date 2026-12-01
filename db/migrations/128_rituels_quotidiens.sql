-- db/migrations/128_rituels_quotidiens.sql
-- 2026-12-01, validé par Léandre (« go pour tout ») : faire revenir les habitants, en gratuit.
-- A. Rappel des poubelles la veille au soir (notification à 19 h, heure de Paris).
-- B. « Perdu / trouvé » (animal ou objet) dans les Alertes : visible de tous, prévient les habitants
--    abonnés, l'auteur le clôt quand c'est réglé. Pas d'XP (anti-farming : créer/supprimer en boucle).
-- C. L'auteur d'une énigme photo est prévenu (et gagne un peu d'XP) quand quelqu'un la trouve.

-- A et B : préférences de notification, activées par défaut (rares et utiles).
ALTER TABLE users ADD COLUMN IF NOT EXISTS notif_dechets BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS notif_perdus BOOLEAN NOT NULL DEFAULT true;

-- B. Nature d'une alerte : signalement à la mairie (comme avant) ou avis « perdu » / « trouvé ».
ALTER TABLE alertes ADD COLUMN IF NOT EXISTS nature TEXT NOT NULL DEFAULT 'signalement';
ALTER TABLE alertes DROP CONSTRAINT IF EXISTS alertes_nature_check;
ALTER TABLE alertes ADD CONSTRAINT alertes_nature_check CHECK (nature IN ('signalement', 'perdu', 'trouve'));
