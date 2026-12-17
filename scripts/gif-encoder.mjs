// Minimal animated GIF89a encoder for the motion recordings: one median-cut palette per file,
// full frames, LZW compression. Frames are { width, height, data } with RGBA bytes.

function medianCut(frames, size = 256) {
  const counts = new Uint32Array(1 << 15);
  for (const { data } of frames) {
    for (let i = 0; i < data.length; i += 4) {
      counts[((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3)]++;
    }
  }
  const colors = [];
  for (let key = 0; key < counts.length; key++) {
    if (counts[key]) colors.push({ key, n: counts[key], c: [(key >> 10) & 31, (key >> 5) & 31, key & 31] });
  }
  let boxes = [colors];
  while (boxes.length < size) {
    let best = -1;
    let bestRange = 0;
    let channel = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      for (let ch = 0; ch < 3; ch++) {
        let lo = 31;
        let hi = 0;
        for (const { c } of box) {
          lo = Math.min(lo, c[ch]);
          hi = Math.max(hi, c[ch]);
        }
        // Weight the range by population so big flat areas get split before rare noise.
        const range = (hi - lo) * Math.log2(2 + box.length);
        if (range > bestRange) [best, bestRange, channel] = [i, range, ch];
      }
    });
    if (best < 0) break;
    const box = boxes[best].sort((a, b) => a.c[channel] - b.c[channel]);
    const total = box.reduce((sum, { n }) => sum + n, 0);
    let half = 0;
    let cut = 1;
    for (; cut < box.length - 1; cut++) {
      half += box[cut - 1].n;
      if (half >= total / 2) break;
    }
    boxes.splice(best, 1, box.slice(0, cut), box.slice(cut));
  }
  const palette = boxes.map((box) => {
    const total = box.reduce((sum, { n }) => sum + n, 0) || 1;
    return [0, 1, 2].map((ch) => Math.round(box.reduce((sum, { n, c }) => sum + n * c[ch], 0) / total * 255 / 31));
  });
  while (palette.length < size) palette.push([0, 0, 0]);
  return palette;
}

function lzw(pixels, minCode) {
  const clear = 1 << minCode;
  const end = clear + 1;
  let codeSize = minCode + 1;
  let next = end + 1;
  const dict = new Map();
  const out = [];
  let buffer = 0;
  let bits = 0;
  const emit = (code) => {
    buffer |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      out.push(buffer & 255);
      buffer >>>= 8;
      bits -= 8;
    }
  };
  emit(clear);
  let prefix = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const k = pixels[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next < 4096) {
      if (next >= 1 << codeSize && codeSize < 12) codeSize++;
      dict.set(key, next++);
    } else {
      emit(clear);
      dict.clear();
      codeSize = minCode + 1;
      next = end + 1;
    }
    prefix = k;
  }
  emit(prefix);
  emit(end);
  if (bits > 0) out.push(buffer & 255);
  return out;
}

/** Encode RGBA frames as a looping GIF. `delay` is in hundredths of a second. */
export function encodeGif(frames, delay) {
  const { width, height } = frames[0];
  const palette = medianCut(frames);
  const lookup = new Int16Array(1 << 15).fill(-1);
  const nearest = (r, g, b) => {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    if (lookup[key] >= 0) return lookup[key];
    let best = 0;
    let distance = Infinity;
    palette.forEach(([pr, pg, pb], i) => {
      const d = (pr - r) ** 2 * 3 + (pg - g) ** 2 * 4 + (pb - b) ** 2 * 2;
      if (d < distance) [best, distance] = [i, d];
    });
    return (lookup[key] = best);
  };
  const bytes = [];
  const word = (n) => bytes.push(n & 255, (n >> 8) & 255);
  bytes.push(...Buffer.from('GIF89a'));
  word(width);
  word(height);
  bytes.push(0xf7, 0, 0);
  for (const color of palette) bytes.push(...color);
  bytes.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0);
  for (const { data } of frames) {
    bytes.push(0x21, 0xf9, 4, 0x04);
    word(delay);
    bytes.push(0, 0, 0x2c);
    word(0);
    word(0);
    word(width);
    word(height);
    bytes.push(0, 8);
    const indices = new Uint8Array(width * height);
    for (let i = 0; i < indices.length; i++) indices[i] = nearest(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
    const compressed = lzw(indices, 8);
    for (let i = 0; i < compressed.length; i += 255) {
      const block = compressed.slice(i, i + 255);
      bytes.push(block.length, ...block);
    }
    bytes.push(0);
  }
  bytes.push(0x3b);
  return Buffer.from(bytes);
}
