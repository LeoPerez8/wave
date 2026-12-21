/**
 * A small QR code encoder for the party's address (docs/spec.md, Party requests): byte mode,
 * error correction level M, versions 1 to 6 (up to 106 bytes, far more than an
 * `http://<ip>:<port>/f/<code>` address needs). No version information block exists below
 * version 7, so none is drawn. The mask with the lowest penalty is chosen, as the standard asks.
 */

/** Data and error-correction codewords per block, for level M, by version (1-based). */
const BLOCKS: readonly { readonly count: number; readonly data: number; readonly ec: number }[] = [
  { count: 1, data: 16, ec: 10 },
  { count: 1, data: 28, ec: 16 },
  { count: 1, data: 44, ec: 26 },
  { count: 2, data: 32, ec: 18 },
  { count: 2, data: 43, ec: 24 },
  { count: 4, data: 27, ec: 16 },
];

/** Where the one alignment pattern of versions 2 to 6 sits (its centre's row and column). */
const ALIGNMENT = [0, 18, 22, 26, 30, 34];

/** Level M's two format bits. */
const LEVEL_M = 0b00;

const gfMultiply = (x: number, y: number): number => {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
};

const rsDivisor = (degree: number): number[] => {
  const result = Array.from({ length: degree }, () => 0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = gfMultiply(result[j]!, root);
      if (j + 1 < result.length) result[j] = result[j]! ^ result[j + 1]!;
    }
    root = gfMultiply(root, 0x02);
  }
  return result;
};

const rsRemainder = (data: readonly number[], divisor: readonly number[]): number[] => {
  const result = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ result.shift()!;
    result.push(0);
    divisor.forEach((coefficient, i) => {
      result[i] = result[i]! ^ gfMultiply(coefficient, factor);
    });
  }
  return result;
};

const utf8 = (text: string): number[] => [...new TextEncoder().encode(text)];

/** The smallest version whose level-M byte capacity holds [length] bytes, or null. */
const versionFor = (length: number): number | null => {
  for (let version = 1; version <= BLOCKS.length; version++) {
    const { count, data } = BLOCKS[version - 1]!;
    // 4 mode bits and an 8-bit count before the bytes.
    if (count * data * 8 >= 12 + length * 8) return version;
  }
  return null;
};

/** The codewords, data then error correction, interleaved by block. */
const codewords = (bytes: readonly number[], version: number): number[] => {
  const { count, data, ec } = BLOCKS[version - 1]!;
  const capacity = count * data * 8;
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const byte of bytes) push(byte, 8);
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8);
  const all: number[] = [];
  for (let i = 0; i < bits.length; i += 8)
    all.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  const divisor = rsDivisor(ec);
  const blocks = Array.from({ length: count }, (_, b) => all.slice(b * data, (b + 1) * data));
  const checks = blocks.map((block) => rsRemainder(block, divisor));
  const result: number[] = [];
  for (let i = 0; i < data; i++) for (const block of blocks) result.push(block[i]!);
  for (let i = 0; i < ec; i++) for (const check of checks) result.push(check[i]!);
  return result;
};

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The standard's penalty for a finished symbol: runs, 2×2 blocks, finder look-alikes, balance. */
const penalty = (modules: readonly boolean[][]): number => {
  const size = modules.length;
  let score = 0;
  const line = (at: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && at(i) === at(i - 1)) run++;
      else {
        if (run >= 5) score += run - 2;
        run = 1;
      }
    }
    const pattern = [true, false, true, true, true, false, true];
    for (let i = 0; i + 7 <= size; i++) {
      if (!pattern.every((dark, k) => at(i + k) === dark)) continue;
      const lightBefore = i >= 4 && [1, 2, 3, 4].every((k) => !at(i - k));
      const lightAfter = i + 11 <= size && [7, 8, 9, 10].every((k) => !at(i + k));
      if (lightBefore || lightAfter) score += 40;
    }
  };
  for (let y = 0; y < size; y++) line((x) => modules[y]![x]!);
  for (let x = 0; x < size; x++) line((y) => modules[y]![x]!);
  let dark = 0;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (modules[y]![x]) dark++;
      if (
        x + 1 < size &&
        y + 1 < size &&
        modules[y]![x] === modules[y]![x + 1] &&
        modules[y]![x] === modules[y + 1]![x] &&
        modules[y]![x] === modules[y + 1]![x + 1]
      )
        score += 3;
    }
  score += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  return score;
};

/**
 * The QR code for [text], as rows of modules (true is dark), without the quiet zone: whoever
 * draws it leaves 4 modules of light around it. Null when the text is too long for version 6.
 * [forcedMask] skips the choice (for tests).
 */
export const qrModules = (text: string, forcedMask?: number): boolean[][] | null => {
  const bytes = utf8(text);
  const version = versionFor(bytes.length);
  if (version === null) return null;
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const fixed = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const set = (x: number, y: number, dark: boolean) => {
    modules[y]![x] = dark;
    fixed[y]![x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, ring !== 2 && ring !== 4);
      }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  if (version > 1) {
    const at = ALIGNMENT[version - 1]!;
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++)
        set(at + dx, at + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const format = (mask: number) => {
    const data = (LEVEL_M << 3) | mask;
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  // Reserve the format areas before placing the data.
  format(0);

  const data = codewords(bytes, version);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (fixed[y]![x] || i >= data.length * 8) continue;
        modules[y]![x] = ((data[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
  }

  const masked = (mask: number): boolean[][] => {
    const copy = modules.map((row, y) =>
      row.map((dark, x) => (fixed[y]![x] ? dark : dark !== MASKS[mask]!(x, y))),
    );
    return copy;
  };
  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < MASKS.length; mask++) {
    if (forcedMask !== undefined && mask !== forcedMask) continue;
    format(mask);
    const candidate = masked(mask);
    const score = penalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
};
