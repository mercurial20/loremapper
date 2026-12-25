import { describe, expect, it } from 'vitest';
import { BUILDING_PACK, eavesM, isGatehouse, isWall, kindOf, partsOf, type Building } from './buildings';
import { dressOf, dressable, isDressed, outwards, wallAbout } from './holidayDress';
import { cornerTower } from './walls';

const ONE = { mx: 1, my: 1 };
const stand = (kind: string, more: Partial<Building> = {}): Building => ({ id: kind, x: 0, y: 0, ...kindOf(kind)!.shape, kind, ...more });
const KINDS = BUILDING_PACK.filter((k) => dressable({ kind: k.id }));

/** A square town wall of side 100 m about a point: towers at its corners, a gate in the middle of its south side. */
function ring(cx: number, cy: number): Building[] {
  const out: Building[] = [];
  const at: [number, number][] = [[-50, -50], [50, -50], [50, 50], [-50, 50]];
  at.forEach(([x, y], i) => {
    const [p, q] = at[(i + 1) % 4];
    const rot = Math.atan2(q - y, p - x);
    out.push(stand('tower', { id: `t${cx}-${i}`, x: cx + x, y: cy + y }));
    if (i !== 2) out.push(stand('wall', { id: `w${cx}-${i}`, x: cx + (x + p) / 2, y: cy + (y + q) / 2, w: 92, rot }));
    else {
      out.push(stand('gatehouse', { id: `g${cx}`, x: cx, y: cy + 50, rot }));
      for (const s of [-1, 1]) out.push(stand('wall', { id: `w${cx}-${i}${s}`, x: cx + s * 26.5, y: cy + 50, w: 39, rot }));
    }
  });
  return out;
}

describe('the holiday dress', () => {
  it('is for walls, towers and gates that stand whole', () => {
    expect(KINDS.length).toBeGreaterThan(20);
    for (const kind of ['cottage', 'church', 'castle', 'fence-rail', 'fence-gate']) expect(dressable({ kind })).toBe(false);
    expect(dressable({ kind: 'wall', state: 'ruin' })).toBe(false);
    expect(isDressed(stand('wall'))).toBe(false);
    expect(isDressed(stand('wall', { dress: 'front' }))).toBe(true);
    expect(isDressed(stand('cottage', { dress: 'front' }))).toBe(false);
  });

  it('hangs outside the walls, over the ground, on every kind there is', () => {
    for (const k of KINDS) {
      const b = stand(k.id, { dress: 'front' });
      const parts = partsOf(b, ONE);
      const all = parts.map((p, i) => ({ p, dress: dressOf(b, parts, i) }));
      expect(all.reduce((n, a) => n + a.dress.lamps.length, 0), k.id).toBeGreaterThan(5);
      for (const { p, dress } of all)
        for (const l of dress.lamps) {
          expect(l.at.every(Number.isFinite), k.id).toBe(true);
          const [u, v, z] = l.at;
          expect(z, k.id).toBeGreaterThan(0);
          expect(z, k.id).toBeLessThan(Math.max(...parts.map(eavesM)) + 1);
          if (p.figure === 'round') expect(Math.hypot(u / (p.w / 2), v / (p.d / 2)), k.id).toBeGreaterThan(1);
          else expect(Math.abs(u) > p.w / 2 || Math.abs(v) > p.d / 2, k.id).toBe(true);
        }
      const gnomes = all.flatMap((a) => a.dress.gnomes);
      expect(gnomes.length, k.id).toBe(isWall(b) ? 0 : isGatehouse(b) ? 2 : 1);
    }
  });

  it('puts the gnomes on the side it is told, clear of the building', () => {
    for (const dress of ['front', 'back'] as const) {
      const b = stand('gatehouse', { dress });
      const parts = partsOf(b, ONE);
      const guards = dressOf(b, parts, 1).gnomes;
      for (const g of guards) {
        expect(Math.sign(g.at[1])).toBe(dress === 'back' ? 1 : -1);
        expect(Math.abs(g.at[1])).toBeGreaterThan(b.d / 2);
      }
      expect(guards[0].at[0]).toBe(-guards[1].at[0]);
    }
  });

  it('finds the whole wall a piece is of, and no other', () => {
    const near = ring(0, 0);
    const far = ring(400, 0);
    const all = [...near, ...far, stand('cottage', { id: 'c', x: 5, y: 45 })];
    for (const from of [near[0], near[1], near.find(isGatehouse)!]) expect(new Set(wallAbout(from, all, ONE).map((b) => b.id))).toEqual(new Set(near.map((b) => b.id)));
    expect(wallAbout(all[all.length - 1], all, ONE)).toEqual([]);
  });

  it('turns each piece of a closed wall outwards, whichever way it was laid', () => {
    const wall = ring(0, 0);
    for (const turned of [0, Math.PI])
      for (const b of wall.map((o) => ({ ...o, rot: o.rot + turned }))) {
        const s = outwards(b, wall, ONE) === 'back' ? 1 : -1;
        // the side's way out, against the way from the middle
        const out = [-Math.sin(b.rot) * s, Math.cos(b.rot) * s];
        expect(out[0] * b.x + out[1] * b.y, b.id).toBeGreaterThan(-1e-6);
      }
  });

  it('goes with a wall in hand to the towers at its corners', () => {
    const at = { x: 0, y: 0, joint: null, end: null };
    expect(cornerTower({ ...kindOf('wall')!.shape, kind: 'wall', dress: 'front' }, at, 't').dress).toBe('front');
    expect('dress' in cornerTower({ ...kindOf('wall')!.shape, kind: 'wall' }, at, 't')).toBe(false);
  });
});
