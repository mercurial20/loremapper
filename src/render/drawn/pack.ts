import { colour, MIPS, MIPS_AT_ONCE, type Art, type ArtRole, type Texture } from './art';
import { DRAWN_STYLES } from './styles';
import type { DrawnStyleId } from '../../model/drawn/types';
import { getAll, tryAgain } from './fetching';

/*
 * The pack of drawings, as the page holds it: read from its list (public/drawn/<pack>/pack.json),
 * coloured as the map's style has it, and made into pictures of several sizes. A pack is files
 * only: replace a drawing by a better one, SVG or PNG, and nothing here need be changed.
 */

export interface PackRole {
  group: 'land' | 'plants' | 'places' | 'small' | 'marks';
  heightM: number;
  foot: number;
  flat?: boolean;
  files: string[];
}

interface PackList {
  name: string;
  roles: Record<string, PackRole>;
  textures: Record<string, string>;
}

/** A picture the user brought: a drawing to set down, or a ground's texture. */
export interface OwnArt {
  id: string;
  kind: 'drawing' | 'texture';
  name: string;
  blob: Blob;
  /** Width by height. */
  aspect: number;
  /** A drawing: it stands on its foot, or lies flat. */
  flat: boolean;
}

const BASE = `${import.meta.env.BASE_URL}drawn/chronicle/`;
const TEXTURE = 512;

// A production build has a sheet. Loose packs and older hosts need only the files.
async function readSheet(): Promise<Record<string, string>> {
  if (!import.meta.env.PROD) return {};
  try {
    const response = await fetch(BASE + 'drawings.json');
    if (response.ok) return await response.json();
  } catch {
    // The individual drawings below still have their usual retries.
  }
  return {};
}

const loadImage = async (src: string): Promise<HTMLImageElement> => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

const sheet = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

export class Pack {
  readonly art: Art = { roles: new Map(), textures: new Map(), wanted: new Set() };
  list: PackList | null = null;
  private images = new Map<string, HTMLImageElement[]>();
  private style: DrawnStyleId = 'chronicle';
  private making = new Set<string>();

  /** Reads the list and the drawings. */
  load(style: DrawnStyleId): Promise<void> {
    // (asked for twice at once, it is fetched once)
    this.loading ??= this.fetched().catch((e) => {
      // (nothing could be got at all: the next to ask tries anew)
      this.loading = null;
      throw e;
    });
    return this.loading.then(() => this.dress(style));
  }
  private loading: Promise<void> | null = null;

  private async fetched() {
    const sheet = readSheet();
    const list = await tryAgain(async () => {
      const r = await fetch(BASE + 'pack.json');
      if (!r.ok) throw new Error(`pack.json: ${r.status}`);
      return (await r.json()) as PackList;
    });
    this.list = list;
    const textures = Object.entries(list.textures);
    const files = [...Object.values(list.roles).flatMap((r) => r.files), ...textures.map(([, f]) => f)];
    const svg = await sheet;
    const images = await getAll(files, async (file) => {
      if (svg[file]) {
        try {
          return await loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg[file]));
        } catch {
          delete svg[file];
        }
      }
      return loadImage(BASE + file);
    });
    const got = new Map(files.map((f, i) => [f, images[i]]));
    // (a drawing that could not be got is left out: its others stand for it, and the map is shown without it at the worst)
    for (const [id, r] of Object.entries(list.roles)) {
      const own = r.files.map((f) => got.get(f)).filter((i) => !!i);
      if (own.length) this.images.set(id, own);
    }
    for (const [id, f] of textures) {
      const img = got.get(f);
      if (img) this.art.textures.set(id, texel(img, false));
    }
  }

  /** The address of a role's drawing, for the interface. */
  url = (role: string, variant = 0): string | null => {
    const r = this.list?.roles[role];
    if (!r?.files.length) return null;
    const index = variant % r.files.length;
    return this.images.get(role)?.[index]?.src ?? BASE + r.files[index];
  };
  textureUrl = (id: string): string | null => (this.list?.textures[id] ? BASE + this.list.textures[id] : null);

  /** A role's drawing as it was made, in the pack's own colours. */
  image(role: string, variant: number): HTMLImageElement | undefined {
    return this.images.get(role)?.[variant];
  }

  /** Makes every drawing's small pictures anew in a style's colours. */
  async dress(style: DrawnStyleId) {
    this.style = style;
    const roles = [...this.images.keys()];
    const made = await Promise.all(roles.map(async (id) => [id, await this.role(id)] as const));
    if (this.style !== style) return;
    this.art.roles.clear();
    for (const [id, r] of made) this.art.roles.set(id, r);
  }

  /** Takes in a picture of the user's. */
  async own(a: OwnArt) {
    const url = URL.createObjectURL(a.blob);
    try {
      const img = await loadImage(url);
      const key = `user:${a.id}`;
      if (a.kind === 'texture') this.art.textures.set(key, texel(img, true));
      else {
        this.images.set(key, [img]);
        this.list!.roles[key] = { group: 'marks', heightM: 100, foot: a.flat ? 0.5 : 0.97, flat: a.flat, files: [] };
        this.art.roles.set(key, await this.role(key));
      }
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
  }

  private async role(id: string): Promise<ArtRole> {
    const r = this.list!.roles[id];
    const variants = await Promise.all(
      this.images.get(id)!.map(async (img, i) => ({
        aspect: img.naturalWidth / img.naturalHeight,
        most: this.most(id, img),
        mips: await Promise.all(MIPS.filter((h) => h <= MIPS_AT_ONCE).map(async (h) => ({ h, img: await this.picture(id, i, h) }))),
      })),
    );
    return { foot: r.foot, flat: !!r.flat, land: r.group === 'land' && !/^rock/.test(id), variants };
  }

  /** (a drawing in lines is as large as is asked; a user's photograph no larger than it is) */
  private most = (id: string, img: HTMLImageElement) => (id.startsWith('user:') ? (MIPS.find((m) => m >= img.naturalHeight) ?? MIPS[MIPS.length - 1]) : MIPS[MIPS.length - 1]);

  private picture(id: string, variant: number, h: number): Promise<ImageBitmap> {
    const img = this.images.get(id)![variant];
    const c = sheet((h * img.naturalWidth) / img.naturalHeight, h);
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    // (the user's own pictures keep their colours)
    const a = DRAWN_STYLES[this.style].art;
    if (!id.startsWith('user:') && (a.saturate !== 1 || a.light !== 1 || a.amount)) {
      const d = ctx.getImageData(0, 0, c.width, c.height);
      colour(d.data, a);
      ctx.putImageData(d, 0, 0);
    }
    return createImageBitmap(c);
  }

  /** Makes a greater picture that was wanted (`role|variant|height`); null while it is being made or was already. */
  async greater(want: string): Promise<{ role: string; variant: number; h: number; img: ImageBitmap } | null> {
    if (this.making.has(want)) return null;
    this.making.add(want);
    const [role, vs, hs] = want.split('|');
    const variant = Number(vs);
    const h = Number(hs);
    const style = this.style;
    try {
      const v = this.art.roles.get(role)?.variants[variant];
      if (!v || v.mips.some((m) => m.h === h)) return null;
      const img = await this.picture(role, variant, h);
      if (style !== this.style) return null;
      v.mips.push({ h, img });
      v.mips.sort((a, b) => a.h - b.h);
      return { role, variant, h, img };
    } finally {
      this.making.delete(want);
    }
  }
}

/** A picture as a ground's texture: a square of it; `mend`: made to repeat without a seam. */
export function texel(img: CanvasImageSource & { naturalWidth?: number; naturalHeight?: number; width: unknown; height: unknown }, mend: boolean): Texture {
  const w = img.naturalWidth ?? Number(img.width);
  const h = img.naturalHeight ?? Number(img.height);
  const side = Math.min(w, h);
  const c = sheet(TEXTURE, TEXTURE);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, TEXTURE, TEXTURE);
  const d = ctx.getImageData(0, 0, TEXTURE, TEXTURE).data;
  const px = new Uint8ClampedArray(TEXTURE * TEXTURE * 3);
  const n = TEXTURE;
  // (what is broad in a texture shows its repeat as a chequer, so it is evened out: the sheet has its own light and shade)
  const flat = levelled(d, n, !mend);
  if (!mend) {
    px.set(flat);
    return { size: n, px };
  }
  // The same picture moved by half its side meets itself at the edges; it is laid over the picture
  // where the picture is far from its own middle, so each hides the other's seams.
  for (let y = 0, k = 0; y < n; y++)
    for (let x = 0; x < n; x++, k += 3) {
      const away = Math.max(Math.abs(x - n / 2), Math.abs(y - n / 2)) / (n / 2);
      let a = (away - 0.55) / 0.4;
      a = a < 0 ? 0 : a > 1 ? 1 : a * a * (3 - 2 * a);
      const m = (y * n + x) * 3;
      const o = (((y + n / 2) % n) * n + ((x + n / 2) % n)) * 3;
      for (let q = 0; q < 3; q++) px[k + q] = flat[m + q] * (1 - a) + flat[o + q] * a;
    }
  return { size: n, px };
}

/** A picture with its broad light and shade evened out. `round`: its edges meet already. */
function levelled(d: Uint8ClampedArray, n: number, round: boolean): Float32Array {
  const g = 8;
  const cell = n / g;
  const low = new Float32Array(g * g * 3);
  const mean = [0, 0, 0];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      for (let q = 0; q < 3; q++) {
        const v = d[(y * n + x) * 4 + q];
        low[(Math.floor(y / cell) * g + Math.floor(x / cell)) * 3 + q] += v / (cell * cell);
        mean[q] += v / (n * n);
      }
  const out = new Float32Array(n * n * 3);
  const cellOf = (v: number) => (round ? (v + g) % g : Math.max(0, Math.min(g - 1, v)));
  const at = (i: number, j: number, q: number) => low[(cellOf(j) * g + cellOf(i)) * 3 + q];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / cell - 0.5;
      const v = y / cell - 0.5;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const fu = u - i;
      const fv = v - j;
      for (let q = 0; q < 3; q++) {
        const b = (at(i, j, q) * (1 - fu) + at(i + 1, j, q) * fu) * (1 - fv) + (at(i, j + 1, q) * (1 - fu) + at(i + 1, j + 1, q) * fu) * fv;
        out[(y * n + x) * 3 + q] = d[(y * n + x) * 4 + q] + (mean[q] - b) * 0.85;
      }
    }
  return out;
}
