const shades = new Map<string, string>();
/** A colour (#rrggbb, or what this gave) lit by `k`: 1 as it is, less darker, more lighter. */
export function lit(color: string, k: number): string {
  const key = color + k.toFixed(2);
  let c = shades.get(key);
  if (!c) {
    // (a colour already lit may be lit again)
    const v = color[0] === '#' ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) : color.match(/\d+/g)!.map(Number);
    // (shade goes towards brown, light towards cream, as a wash does)
    const to = k < 1 ? [58, 36, 22] : [255, 246, 220];
    const a = Math.min(0.85, Math.abs(1 - k));
    c = `rgb(${v.map((x, i) => Math.round(x + (to[i] - x) * a)).join(',')})`;
    shades.set(key, c);
  }
  return c;
}
