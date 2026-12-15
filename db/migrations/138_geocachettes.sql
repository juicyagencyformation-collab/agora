-- db/migrations/138_geocachettes.sql
-- 2026-12-15, lot 1 des géocachettes (cahier des charges et maquette validés par Léandre) : des boîtes
-- cachées dans les villages, trouvées avec le QR collé dedans ET la position sur place, créées par les
-- habitants. Logique : worker/src/lib/geocachettes.ts ; routes : routes/geocachettes.ts (sa commune),
-- routes/jeux_ailleurs.ts (autres communes et Explorateurs, exception à la règle 2 validée le
-- 2026-12-15), backoffice/geocachettes.ts (validation par Plateforme-Agora dans les espaces citoyens).
--
-- Une création attend sa validation (statut en_attente) : par la mairie dans un espace officiel, par
-- Plateforme-Agora dans un espace ouvert par les habitants. Un compte mairie publie directement.
-- Une cachette n'est jamais supprimée : on l'archive (le registre des trouveurs y est rattaché).

CREATE TABLE IF NOT EXISTS geocachettes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,          -- la personne qui l'a cachée
  nom TEXT NOT NULL CHECK (char_length(nom) BETWEEN 3 AND 60),
  histoire TEXT CHECK (char_length(histoire) <= 600),
  indice TEXT CHECK (char_length(indice) <= 200),
  taille TEXT NOT NULL CHECK (taille IN ('micro', 'petite', 'moyenne')),
  difficulte SMALLINT NOT NULL CHECK (difficulte BETWEEN 1 AND 3),
  en_famille BOOLEAN NOT NULL DEFAULT false,
  accessible BOOLEAN NOT NULL DEFAULT false,                              -- fauteuil ou poussette
  courte BOOLEAN NOT NULL DEFAULT false,                                  -- moins de 15 minutes
  badge_emoji TEXT NOT NULL CHECK (char_length(badge_emoji) BETWEEN 1 AND 16),
  lat DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  precision_metres INTEGER,                                               -- précision du GPS à la création
  photo_url TEXT,
  photo_r2_key TEXT,
  photo_description TEXT CHECK (char_length(photo_description) <= 300),
  -- Code imprimé sur l'étiquette (dans le QR et en clair, saisie de secours) : unique sur toute la
  -- plateforme, jamais renvoyé aux joueurs. 6 caractères sans 0/O ni 1/I.
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  statut TEXT NOT NULL DEFAULT 'en_attente'
    CHECK (statut IN ('en_attente', 'active', 'refusee', 'masquee', 'pause', 'archivee')),
  validation TEXT NOT NULL CHECK (validation IN ('mairie', 'plateforme')), -- qui doit la valider
  motif_refus TEXT,
  decide_le TIMESTAMPTZ,
  engagement_le TIMESTAMPTZ NOT NULL,                                     -- case « lieu public, rien d'abîmé » cochée
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_geocachettes_commune_statut ON geocachettes (commune_id, statut);
CREATE INDEX IF NOT EXISTS idx_geocachettes_statut_position ON geocachettes (statut, lat, lng);
CREATE INDEX IF NOT EXISTS idx_geocachettes_user ON geocachettes (user_id);

-- Registre des trouveurs : une ligne par cachette et par joueur (règle 6 : points une seule fois).
-- commune_id = celle de la cachette ; commune_joueur_id = celle du compte (XP, badges). nom_registre =
-- le nom affiché du joueur au moment de la trouvaille (« Marie L. » ou « Anonyme », son réglage) : le
-- registre d'une cachette ne lit jamais les comptes d'une autre commune. Remplacé par « Compte
-- supprimé » si le compte est effacé (auth.ts, anonymiserComptes). La position n'est jamais gardée,
-- seulement la distance.
CREATE TABLE IF NOT EXISTS geocachettes_trouvailles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  geocachette_id UUID NOT NULL REFERENCES geocachettes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  commune_joueur_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  nom_registre TEXT NOT NULL CHECK (char_length(nom_registre) <= 120),
  distance_metres REAL,
  premier BOOLEAN NOT NULL DEFAULT false,                                 -- premier trouveur de la cachette
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (geocachette_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_geocachettes_trouvailles_user ON geocachettes_trouvailles (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_geocachettes_trouvailles_cachette ON geocachettes_trouvailles (geocachette_id, created_at);

-- Signalements (règle 4) : « inadaptée » masque aussitôt, en attente de revue ; « disparue » met en
-- pause à partir de 3 personnes différentes ; « abîmée » prévient la personne qui l'a cachée.
CREATE TABLE IF NOT EXISTS geocachettes_signalements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  geocachette_id UUID NOT NULL REFERENCES geocachettes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  commune_joueur_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('inadaptee', 'disparue', 'abimee')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (geocachette_id, user_id, type)
);
CREATE INDEX IF NOT EXISTS idx_geocachettes_signalements_user ON geocachettes_signalements (user_id, created_at);

-- Vérification : doit renvoyer trois zéros.
SELECT (SELECT count(*) FROM geocachettes) AS cachettes,
       (SELECT count(*) FROM geocachettes_trouvailles) AS trouvailles,
       (SELECT count(*) FROM geocachettes_signalements) AS signalements;
