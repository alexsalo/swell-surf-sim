import * as T from 'three';

// Two independent, periodic fields of surface derivatives. Integer frequencies
// tile exactly. Sum asymmetric wave trains with two prevailing wind directions.
export function capillarySlopes() {
  const size = 256;
  const field = new Float32Array(size * size * 4);
  let seed = 1729;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const sin = new Float32Array(size),
    cos = new Float32Array(size);
  for (let i = 0; i < 144; i++) {
    const band = i % 2;
    const theta = (band ? 0.53 : 1.75) + (random() + random() - 1) * 1.38;
    const k = 4 * 2 ** (random() * 3.8);
    const a = Math.round(k * Math.cos(theta)),
      b = Math.round(k * Math.sin(theta));
    const amp = 0.019 * (k / 10) ** -0.25;
    const phase = random() * 6.283185;
    const sx = (a / k) * amp,
      sy = (b / k) * amp;
    for (let x = 0; x < size; x++) {
      const t = (x * a * 2 * Math.PI) / size + phase;
      sin[x] = Math.sin(t);
      cos[x] = Math.cos(t);
    }
    for (let y = 0; y < size; y++) {
      const t = (y * b * 2 * Math.PI) / size;
      const u = Math.sin(t),
        v = Math.cos(t);
      for (let x = 0, j = y * size * 4 + band * 2; x < size; x++, j += 4) {
        const slope = sin[x] * v + cos[x] * u;
        field[j] += sx * slope;
        field[j + 1] += sy * slope;
      }
    }
  }
  const data = Uint8Array.from(field, (s) =>
    Math.round(255 * T.MathUtils.clamp(0.5 + s, 0, 1)),
  );
  const tex = new T.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
