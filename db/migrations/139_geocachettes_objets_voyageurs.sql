-- db/migrations/139_geocachettes_objets_voyageurs.sql
-- 2026-12-15, lot 4 des géocachettes (validé par Léandre le 2026-12-15) : des objets voyageurs. Un
-- habitant crée un objet (nom, dessin, mission), imprime sa petite étiquette (QR + code), puis le dépose
-- dans une géocachette de son village. Les joueurs le prennent (code de l'objet + position sur place)
-- et le déposent dans une autre cachette (code de la cachette + position), d'un village à l'autre : on
-- suit son trajet. Logique : worker/src/lib/geocachettes-objets.ts ; routes : routes/geocachettes.ts
-- (sa commune : créer, étiquette, gérer) et routes/jeux_ailleurs.ts (prendre, déposer, signaler ailleurs :
-- extension de l'exception à la règle 2 validée le 2026-12-15).
--
-- commune_id d'un objet = la commune de la personne qui l'a créé (c'est sa mairie qui revoit un objet
-- signalé). Où il se trouve : geocachette_id (dans une boîte) ou porteur_id (dans un sac).

CREATE TABLE IF NOT EXISTS geocachettes_objets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,            -- la personne qui l'a créé
  nom TEXT NOT NULL CHECK (char_length(nom) BETWEEN 3 AND 40),
  mission TEXT CHECK (char_length(mission) <= 200),                       -- « Je veux voir la mer »
  emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  -- Code de l'étiquette attachée à l'objet (QR + en clair) : unique, jamais renvoyé aux joueurs.
  code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  statut TEXT NOT NULL DEFAULT 'dans_sac'
    CHECK (statut IN ('dans_sac', 'dans_cachette', 'perdu', 'masque', 'archive')),
  geocachette_id UUID REFERENCES geocachettes(id) ON DELETE SET NULL,      -- la boîte où il attend
  porteur_id UUID REFERENCES users(id) ON DELETE SET NULL,                 -- le sac où il voyage
  porteur_commune_id UUID REFERENCES communes(id) ON DELETE SET NULL,      -- commune du compte porteur (rappel)
  pris_le TIMESTAMPTZ,                                                     -- depuis quand il est dans ce sac
  rappel_le TIMESTAMPTZ,                                                   -- rappel des 30 jours déjà envoyé
  distance_metres DOUBLE PRECISION NOT NULL DEFAULT 0,                     -- chemin parcouru de boîte en boîte
  nb_depots INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_geocachettes_objets_commune ON geocachettes_objets (commune_id, statut);
CREATE INDEX IF NOT EXISTS idx_geocachettes_objets_user ON geocachettes_objets (user_id);
CREATE INDEX IF NOT EXISTS idx_geocachettes_objets_cachette ON geocachettes_objets (geocachette_id) WHERE geocachette_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_geocachettes_objets_porteur ON geocachettes_objets (porteur_id) WHERE porteur_id IS NOT NULL;

-- Le voyage : une ligne par dépôt dans une boîte (le premier = le départ). commune_id = la commune de
-- la cachette ; nom_porteur, nom_cachette, commune_nom, lat/lng (arrondis à ~100 m) sont figés au
-- dépôt : le trajet se lit sans jamais relire les comptes ni les cachettes d'une autre commune.
-- recompense = ce dépôt a rapporté des points : un seul par objet, cachette et joueur (règle 6).
CREATE TABLE IF NOT EXISTS geocachettes_objets_etapes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  objet_id UUID NOT NULL REFERENCES geocachettes_objets(id) ON DELETE CASCADE,
  geocachette_id UUID REFERENCES geocachettes(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,                    -- qui l'a déposé
  commune_joueur_id UUID REFERENCES communes(id) ON DELETE SET NULL,
  depart BOOLEAN NOT NULL DEFAULT false,
  nom_porteur TEXT NOT NULL CHECK (char_length(nom_porteur) <= 120),
  nom_cachette TEXT NOT NULL CHECK (char_length(nom_cachette) <= 60),
  commune_nom TEXT NOT NULL CHECK (char_length(commune_nom) <= 120),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  distance_metres DOUBLE PRECISION NOT NULL DEFAULT 0,                     -- depuis le dépôt précédent
  recompense BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_geocachettes_objets_etapes_objet ON geocachettes_objets_etapes (objet_id, created_at);
CREATE INDEX IF NOT EXISTS idx_geocachettes_objets_etapes_user ON geocachettes_objets_etapes (user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_geocachettes_objets_etapes_recompense
  ON geocachettes_objets_etapes (objet_id, geocachette_id, user_id) WHERE recompense;

-- Signalements d'objets (règle 4) : masqué aussitôt, revu par la mairie de la personne qui l'a créé
-- (ou par Plateforme-Agora dans un espace citoyen).
CREATE TABLE IF NOT EXISTS geocachettes_objets_signalements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  commune_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,      -- commune de l'objet
  objet_id UUID NOT NULL REFERENCES geocachettes_objets(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  commune_joueur_id UUID NOT NULL REFERENCES communes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (objet_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_geocachettes_objets_signalements_user ON geocachettes_objets_signalements (user_id, created_at);

-- Vérification : doit renvoyer trois zéros.
SELECT (SELECT count(*) FROM geocachettes_objets) AS objets,
       (SELECT count(*) FROM geocachettes_objets_etapes) AS etapes,
       (SELECT count(*) FROM geocachettes_objets_signalements) AS signalements;
