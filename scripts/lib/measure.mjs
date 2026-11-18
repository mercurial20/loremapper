// What a generated map's land is like, in numbers: shared by the checks that make maps as a user
// does (detail.mjs: the same map at every detail; settings.mjs: every setting does what it says).

/** A map's land (lakes are water) averaged over blocks of `f` cells: the map at a coarser detail. */
export function coarser(h, lake, W, H, f) {
  const w = Math.floor(W / f);
  const hh = Math.floor(H / f);
  const out = new Float32Array(w * hh);
  const land = new Float32Array(w * hh);
  for (let j = 0; j < hh; j++)
    for (let i = 0; i < w; i++) {
      let sum = 0;
      let n = 0;
      for (let b = 0; b < f; b++)
        for (let a = 0; a < f; a++) {
          const k = (j * f + b) * W + i * f + a;
          if (h[k] > 0 && !(lake && lake[k] > -20000)) {
            sum += h[k];
            n++;
          }
        }
      out[j * w + i] = n ? sum / n : 0;
      land[j * w + i] = n / (f * f);
    }
  return { h: out, land, w, hh };
}

/**
 * What a map's land is like. Slopes are measured over the same ground at every detail (`baseKm`:
 * two cells of the coarsest detail, 2 km at least), on the map averaged to cells of half that, so
 * the numbers of different details can be set side by side; `seen` is the slope between
 * neighbouring cells of the map itself (what its shading shows).
 */
export function measure(r, cellKm, planet, baseKm) {
  const W = r.region.w;
  const H = r.region.h;
  const h = r.height;
  const lake = r.lake ?? null;
  const wet = (k) => h[k] <= 0 || (lake && lake[k] > -20000);
  let A = 0;
  let AL = 0;
  let sum = 0;
  let top = 0;
  let seen = 0;
  let seenN = 0;
  const marks = [500, 1000, 2000, 3000];
  const over = [0, 0, 0, 0];
  for (let j = 0; j < H; j++) {
    const a = planet ? Math.cos(((j + 0.5) / H - 0.5) * Math.PI) : 1;
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      A += a;
      if (wet(k)) continue;
      AL += a;
      sum += a * h[k];
      if (h[k] > top) top = h[k];
      marks.forEach((m, q) => {
        if (h[k] > m) over[q] += a;
      });
      if (i > 0 && i < W - 1 && j > 0 && j < H - 1 && (i + j) % 3 === 0 && !wet(k - 1) && !wet(k + 1) && !wet(k - W) && !wet(k + W)) {
        // (a planet's cells narrow toward the poles)
        const dx = cellKm * (planet ? Math.max(0.05, a) : 1);
        seen += a * Math.atan(Math.hypot((h[k + 1] - h[k - 1]) / (2 * dx), (h[k + W] - h[k - W]) / (2 * cellKm)) / 1000);
        seenN += a;
      }
    }
  }
  // relief classes, on the map at cells of half the base length
  const f = Math.max(1, Math.round(baseKm / 2 / cellKm));
  const c = coarser(h, lake, W, H, f);
  const ck = cellKm * f;
  let level = 0;
  let hills = 0;
  let mountains = 0;
  let n = 0;
  for (let j = 1; j < c.hh - 1; j++) {
    const a = planet ? Math.cos(((j + 0.5) / c.hh - 0.5) * Math.PI) : 1;
    const dx = ck * (planet ? Math.max(0.05, a) : 1);
    for (let i = 1; i < c.w - 1; i++) {
      const k = j * c.w + i;
      if (c.land[k] < 0.999 || c.land[k - 1] < 0.999 || c.land[k + 1] < 0.999 || c.land[k - c.w] < 0.999 || c.land[k + c.w] < 0.999) continue;
      // metres per km over the base length
      const s = Math.hypot((c.h[k + 1] - c.h[k - 1]) / (2 * dx), (c.h[k + c.w] - c.h[k - c.w]) / (2 * ck));
      n += a;
      if (s < 20) level += a;
      else if (s < 100) hills += a;
      else mountains += a;
    }
  }
  return { land: AL / A, mean: sum / Math.max(1e-9, AL), top, over: over.map((v) => v / Math.max(1e-9, AL)), seen: ((seen / Math.max(1e-9, seenN)) * 180) / Math.PI, level: level / Math.max(1e-9, n), hills: hills / Math.max(1e-9, n), mountains: mountains / Math.max(1e-9, n) };
}
