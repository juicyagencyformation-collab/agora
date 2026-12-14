// worker/src/lib/zip.ts
// Archive ZIP minimale, sans dépendance (règle 3 du projet) : fichiers compressés en « deflate »
// avec le CompressionStream natif des Workers, noms en UTF-8 (drapeau 0x0800, sinon Windows
// affiche les accents en charabia). Utilisée par la restitution des données d'une commune
// (backoffice/export-commune.ts) : un CSV par table, lisible dans Excel par une mairie.
// Format : en-tête local + données par fichier, puis répertoire central, puis fin de répertoire.
// Limites assumées : pas de ZIP64 (moins de 65 535 fichiers et de 4 Go), largement suffisant ici.

export type FichierZip = { nom: string; contenu: string | Uint8Array };

const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(octets: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < octets.length; i++) c = TABLE_CRC[(c ^ octets[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function compresser(octets: Uint8Array): Promise<Uint8Array> {
  const flux = new Blob([octets]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

// Date et heure au format MS-DOS (résolution de 2 secondes), en UTC : le Worker n'a pas de fuseau.
function dateDos(d: Date): { heure: number; jour: number } {
  return {
    heure: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    jour: ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

export async function creerZip(fichiers: FichierZip[], date = new Date()): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const { heure, jour } = dateDos(date);
  const morceaux: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let decalage = 0;

  for (const f of fichiers) {
    const nom = enc.encode(f.nom);
    const brut = typeof f.contenu === 'string' ? enc.encode(f.contenu) : f.contenu;
    const compresse = await compresser(brut);
    // Un fichier minuscule peut grossir à la compression : on le stocke alors tel quel.
    const methode = compresse.length < brut.length ? 8 : 0;
    const donnees = methode === 8 ? compresse : brut;
    const crc = crc32(brut);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, methode, true);
    local.setUint16(10, heure, true);
    local.setUint16(12, jour, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, donnees.length, true);
    local.setUint32(22, brut.length, true);
    local.setUint16(26, nom.length, true);
    local.setUint16(28, 0, true);
    morceaux.push(new Uint8Array(local.buffer), nom, donnees);

    const entree = new DataView(new ArrayBuffer(46));
    entree.setUint32(0, 0x02014b50, true);
    entree.setUint16(4, 20, true);
    entree.setUint16(6, 20, true);
    entree.setUint16(8, 0x0800, true);
    entree.setUint16(10, methode, true);
    entree.setUint16(12, heure, true);
    entree.setUint16(14, jour, true);
    entree.setUint32(16, crc, true);
    entree.setUint32(20, donnees.length, true);
    entree.setUint32(24, brut.length, true);
    entree.setUint16(28, nom.length, true);
    // 30 extra, 32 commentaire, 34 disque, 36 attributs internes, 38 attributs externes : 0
    entree.setUint32(42, decalage, true);
    central.push(new Uint8Array(entree.buffer), nom);

    decalage += 30 + nom.length + donnees.length;
  }

  const tailleCentral = central.reduce((s, m) => s + m.length, 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, fichiers.length, true);
  fin.setUint16(10, fichiers.length, true);
  fin.setUint32(12, tailleCentral, true);
  fin.setUint32(16, decalage, true);

  const parties = [...morceaux, ...central, new Uint8Array(fin.buffer)];
  const resultat = new Uint8Array(parties.reduce((s, m) => s + m.length, 0));
  let pos = 0;
  for (const p of parties) { resultat.set(p, pos); pos += p.length; }
  return resultat;
}
