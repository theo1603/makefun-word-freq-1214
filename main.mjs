import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

// Top-10 word frequency, least CPU wins.
//
// Reads the one test file /input/<id>.in and writes /output/<id>.out
// (optional argv[2]/argv[3] override the paths for local testing).
// Input is lowercase ASCII words (a-z) separated by whitespace; a word is
// a maximal run of letters a-z, so spaces, tabs, CRs and LFs in any run,
// at either end or not at all, all behave the same.
//
// Approach: read the file once as a Buffer and scan its bytes by hand,
// hashing each word as it is scanned. Words are counted in a custom
// open-addressing hash table over typed arrays (hash, start offset,
// length, count interleaved per slot), so no string is allocated per
// occurrence -- only the final ten words are decoded. A slot matches
// only when hash, length and every byte of the word match, so hash
// collisions (including the classic 32-bit hash families) can never
// merge two different words, the word "constructor" is ordinary, words
// of any length work, and counts are Int32 (well past 65,535). The
// table grows (rehashing from the stored hashes) if it ever fills past
// 80%, so any number of distinct words is handled. Finally the best
// ten are selected in one pass over the occupied slots, comparing
// counts first and words byte by byte on ties (a word that begins
// another comes first), which also settles ties at the 10th place.
let inPath = process.argv[2];
let outPath = process.argv[3];
if (!inPath) {
  const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  const name = readdirSync(inDir).find((f) => f.endsWith('.in'));
  inPath = inDir + '/' + name;
  if (!outPath) outPath = outDir + '/' + name.slice(0, -3) + '.out';
}

const buf = readFileSync(inPath);
const n = buf.length;

// Capacity: a power of two around n/10 slots (distinct words are far
// fewer than bytes in prose-like text, and the table grows if needed).
let cap = 1024;
while (cap < n / 10 && cap < 262144) cap *= 2;
let mask = cap - 1;
let tab = new Int32Array(cap * 4); // per slot: hash, start, length, count
let used = new Int32Array(cap); // occupied slot indices, for the top-10 pass
let usedN = 0;

let i = 0;
while (i < n) {
  const c = buf[i];
  if (c < 97 || c > 122) {
    i++;
    continue;
  }
  const start = i;
  let h = 0;
  while (i < n) {
    const d = buf[i];
    if (d < 97 || d > 122) break;
    h = (Math.imul(h, 37) ^ d) | 0;
    i++;
  }
  h ^= h >>> 16;
  const len = i - start;
  let slot = h & mask;
  for (;;) {
    const o = slot * 4;
    if (tab[o + 3] === 0) {
      tab[o] = h;
      tab[o + 1] = start;
      tab[o + 2] = len;
      tab[o + 3] = 1;
      used[usedN++] = slot;
      if (usedN * 5 > cap * 4) {
        // Past 80% full: double and rehash from the stored hashes.
        const oldTab = tab;
        const oldUsed = used;
        const oldUsedN = usedN;
        cap *= 2;
        mask = cap - 1;
        tab = new Int32Array(cap * 4);
        used = new Int32Array(cap);
        usedN = 0;
        for (let u = 0; u < oldUsedN; u++) {
          const oo = oldUsed[u] * 4;
          let sl = oldTab[oo] & mask;
          while (tab[sl * 4 + 3] !== 0) sl = (sl + 1) & mask;
          const no = sl * 4;
          tab[no] = oldTab[oo];
          tab[no + 1] = oldTab[oo + 1];
          tab[no + 2] = oldTab[oo + 2];
          tab[no + 3] = oldTab[oo + 3];
          used[usedN++] = sl;
        }
      }
      break;
    }
    if (tab[o] === h && tab[o + 2] === len) {
      const s0 = tab[o + 1];
      let eq = true;
      for (let j = 0; j < len; j++) {
        if (buf[s0 + j] !== buf[start + j]) {
          eq = false;
          break;
        }
      }
      if (eq) {
        tab[o + 3]++;
        break;
      }
    }
    slot = (slot + 1) & mask;
  }
}

// Best ten: count descending, then word ascending in byte order.
const topC = new Int32Array(10);
const topS = new Int32Array(10);
const topL = new Int32Array(10);
let topN = 0;
for (let u = 0; u < usedN; u++) {
  const o = used[u] * 4;
  const count = tab[o + 3];
  if (topN === 10 && count < topC[9]) continue;
  const s = tab[o + 1];
  const l = tab[o + 2];
  let pos = topN < 10 ? topN : 10;
  while (pos > 0) {
    const tc = topC[pos - 1];
    if (tc > count) break;
    if (tc === count) {
      // Does the word already at pos-1 come before this one?
      const ts = topS[pos - 1];
      const tl = topL[pos - 1];
      const m = tl < l ? tl : l;
      let before = null;
      for (let j = 0; j < m; j++) {
        const a = buf[ts + j];
        const b = buf[s + j];
        if (a !== b) {
          before = a < b;
          break;
        }
      }
      if (before === null) before = tl < l;
      if (before) break;
    }
    pos--;
  }
  if (pos < 10) {
    const hi = topN < 10 ? topN : 9;
    for (let j = hi; j > pos; j--) {
      topC[j] = topC[j - 1];
      topS[j] = topS[j - 1];
      topL[j] = topL[j - 1];
    }
    topC[pos] = count;
    topS[pos] = s;
    topL[pos] = l;
    if (topN < 10) topN++;
  }
}

let out = '';
for (let j = 0; j < topN; j++) {
  out += buf.toString('latin1', topS[j], topS[j] + topL[j]) + ' ' + topC[j] + '\n';
}
if (outPath) writeFileSync(outPath, out);
else process.stdout.write(out);
