// Encodeur QR sans dépendance (lot 8). Lancement : npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addEccAndInterleave,
  dataCodewords,
  encodeData,
  encodeQr,
  formatBits,
  gfMultiply,
  qrSize,
  rawDataModules,
  reedSolomonRemainder,
  versionBits,
  versionFor,
} from "../src/utils/qrcode.ts";

/** Reed-Solomon indépendant : tables log/antilog et division polynomiale. */
function rsReference(data: number[], degree: number): number[] {
  const exp: number[] = new Array(512).fill(0);
  const log: number[] = new Array(256).fill(0);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);
  // g(x) = (x - α^0)(x - α^1)…(x - α^(degree-1)), plus haut degré en premier
  let gen = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => {
      next[j] ^= c;
      next[j + 1] ^= mul(c, exp[i]);
    });
    gen = next;
  }
  const msg = [...data, ...new Array(degree).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = msg[i];
    if (factor === 0) continue;
    gen.forEach((c, j) => {
      msg[i + j] ^= mul(c, factor);
    });
  }
  return msg.slice(data.length);
}

describe("qrcode — structure", () => {
  it("taille de matrice par version", () => {
    for (let v = 1; v <= 10; v++) assert.equal(qrSize(v), 21 + 4 * (v - 1));
  });

  it("capacité des versions 1 à 10 (niveau M)", () => {
    const expected = [16, 28, 44, 64, 86, 108, 124, 154, 182, 216];
    expected.forEach((count, i) => assert.equal(dataCodewords(i + 1), count));
    assert.equal(rawDataModules(1), 208);
  });

  it("version choisie selon la longueur en octets", () => {
    assert.equal(versionFor(1), 1);
    assert.equal(versionFor(14), 1);
    assert.equal(versionFor(15), 2);
    assert.equal(versionFor(26), 2);
    assert.equal(versionFor(27), 3);
    assert.equal(versionFor(213), 10);
    assert.equal(versionFor(214), null);
  });

  it("la matrice produite a la taille de sa version", () => {
    for (const text of ["a", "x".repeat(20), "x".repeat(60), "x".repeat(150), "x".repeat(213)]) {
      const qr = encodeQr(text);
      assert.equal(qr.modules.length, qrSize(qr.version));
      assert.ok(qr.modules.every((row) => row.length === qr.size));
    }
    assert.throws(() => encodeQr("x".repeat(214)), RangeError);
  });

  it("motifs de position, synchronisation et module sombre", () => {
    const { modules: m, size } = encodeQr("https://benevolink.example/event/12");
    const finder = (ox: number, oy: number) => {
      for (let dy = 0; dy < 7; dy++) {
        for (let dx = 0; dx < 7; dx++) {
          const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          assert.equal(m[oy + dy][ox + dx], ring !== 2, `finder ${ox},${oy} @${dx},${dy}`);
        }
      }
    };
    finder(0, 0);
    finder(size - 7, 0);
    finder(0, size - 7);
    for (let i = 0; i < 8; i++) {
      assert.equal(m[7][i], false);
      assert.equal(m[i][7], false);
    }
    for (let i = 8; i < size - 8; i++) {
      assert.equal(m[6][i], i % 2 === 0);
      assert.equal(m[i][6], i % 2 === 0);
    }
    assert.equal(m[size - 8][8], true);
  });

  it("motif d'alignement de la version 2", () => {
    const { modules: m, version } = encodeQr("x".repeat(20));
    assert.equal(version, 2);
    assert.equal(m[18][18], true);
    assert.equal(m[17][17], false);
    assert.equal(m[16][16], true);
  });
});

describe("qrcode — informations de format et de version", () => {
  it("bits de format du niveau M pour les 8 masques (table normalisée)", () => {
    const table = [
      "101010000010010",
      "101000100100101",
      "101111001111100",
      "101101101001011",
      "100010111111001",
      "100000011001110",
      "100111110010111",
      "100101010100000",
    ];
    table.forEach((expected, mask) => assert.equal(formatBits(mask).toString(2).padStart(15, "0"), expected));
  });

  it("bits de version 7 et 10", () => {
    assert.equal(versionBits(7), 0x07c94);
    assert.equal(versionBits(10), 0x0a4d3);
  });

  it("les deux copies du format dans la matrice portent le masque retenu", () => {
    const { modules: m, size, mask } = encodeQr("Bénévolink");
    const expected = formatBits(mask);
    let first = 0;
    const read1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    read1.forEach(([x, y], i) => {
      if (m[y][x]) first |= 1 << i;
    });
    assert.equal(first, expected);
    let second = 0;
    for (let i = 0; i < 8; i++) if (m[8][size - 1 - i]) second |= 1 << i;
    for (let i = 8; i < 15; i++) if (m[size - 15 + i][8]) second |= 1 << i;
    assert.equal(second, expected);
  });

  it("la version 7 écrit ses bits de version aux deux emplacements", () => {
    const { modules: m, size, version } = encodeQr("x".repeat(130));
    assert.ok(version >= 7);
    const bits = versionBits(version);
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      const expected = ((bits >>> i) & 1) === 1;
      assert.equal(m[b][a], expected);
      assert.equal(m[a][b], expected);
    }
  });
});

describe("qrcode — Reed-Solomon et données", () => {
  it("multiplication dans GF(256)", () => {
    assert.equal(gfMultiply(0x02, 0x80), 0x1d);
    assert.equal(gfMultiply(0x57, 0x01), 0x57);
    assert.equal(gfMultiply(0, 0xab), 0);
  });

  it("octets de correction d'un vecteur connu (HELLO WORLD, 1-M)", () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    assert.deepEqual(reedSolomonRemainder(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it("correction calculée comme une implémentation indépendante, pour plusieurs degrés", () => {
    const sample = Array.from({ length: 40 }, (_, i) => (i * 37 + 11) & 0xff);
    for (const degree of [10, 16, 18, 22, 24, 26]) {
      assert.deepEqual(reedSolomonRemainder(sample, degree), rsReference(sample, degree));
    }
  });

  it("HELLO WORLD en octets : mode, longueur, texte, terminateur, remplissage", () => {
    const bytes = new TextEncoder().encode("HELLO WORLD");
    const data = encodeData(bytes, 1);
    assert.equal(data.length, 16);
    const bits = "0100" + "00001011" + [...bytes].map((b) => b.toString(2).padStart(8, "0")).join("") + "0000";
    const expected: number[] = [];
    for (let i = 0; i < bits.length; i += 8) expected.push(parseInt(bits.slice(i, i + 8), 2));
    assert.deepEqual(data.slice(0, expected.length), expected);
    assert.deepEqual(data.slice(expected.length), [0xec, 0x11, 0xec].slice(0, data.length - expected.length));
  });

  it("entrelacement : taille totale pour plusieurs versions, et version 1 en un seul bloc", () => {
    for (const v of [1, 4, 5, 6, 9, 10]) {
      const data = Array.from({ length: dataCodewords(v) }, (_, i) => (i * 7 + 3) & 0xff);
      assert.equal(addEccAndInterleave(data, v).length, Math.floor(rawDataModules(v) / 8));
    }
    const d = Array.from({ length: 16 }, (_, i) => i);
    const out = addEccAndInterleave(d, 1);
    assert.deepEqual(out.slice(0, 16), d);
    assert.deepEqual(out.slice(16), rsReference(d, 10));
  });

  it("encodage UTF-8 : un caractère accentué compte pour deux octets", () => {
    assert.equal(encodeQr("é".repeat(8)).version, 2);
    assert.equal(encodeQr("e".repeat(8)).version, 1);
  });
});
