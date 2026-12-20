import { describe, expect, it } from 'vitest';

/*
 * How the app is built, held by a test.
 *
 * The code under src/ stands in layers, a folder each, the lowest first. A file imports from its
 * own layer and from the layers below it, never from one above: the land's arithmetic knows
 * nothing of the picture, the picture nothing of the tools, a tool nothing of the panels. What is
 * needed on both sides of a line lives below it.
 *
 * This is checked on the sources' own text, so a slip fails here by name, not months later as a
 * knot nobody can undo. (Tests are free to borrow from above: the model's rivers are tried on the
 * terrain's scenes.)
 */
const LAYERS = [
  'i18n', //        the words: what is shown is translated
  'shared', //      what every layer may know: the version, the links, the telemetry
  'core', //        arithmetic: numbers, noise, the planet's measures, units
  'model', //       the map's document: what is on a map, and the lines and shapes its points stand for
  'terrain', //     the land: its rasters, the rules that shape it, the generators
  'persistence', // where a map is kept: the browser's store, the project file and its versions
  'assets', //      the symbols' artwork, and a placed symbol's shape
  'store', //       the app's state: the document in hand, the editor's settings
  'render', //      the picture: the map drawn
  'editor', //      what can be done to a map: the editor and its commands
  'presets', //     built-in worlds
  'tools', //       the pointer's tools
  'ui', //          panels, dialogs, bars
  'app', //         the page itself
] as const;
type Layer = (typeof LAYERS)[number];

/** The files that lie in src/ itself, and the layer each belongs to. */
const ROOT: Record<string, Layer> = {
  'analytics.ts': 'shared',
  'announcement.ts': 'shared',
  'community.ts': 'shared',
  'device.ts': 'shared',
  'online.ts': 'shared',
  'version.ts': 'shared',
  'App.tsx': 'app',
  'main.tsx': 'app',
  'env.d.ts': 'app',
  'architecture.test.ts': 'app',
  'analytics.test.ts': 'shared',
  'device.test.ts': 'shared',
  'online.test.ts': 'shared',
};

/** Every source file's text, by its path under src/. */
const files: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })).map(([path, text]) => [path.replace(/^\.\//, ''), text]),
);

/** A test, or the scenes tests are run on. */
const isTest = (file: string) => /\.test\.tsx?$/.test(file) || /Fixtures\.ts$/.test(file);

function layerOf(file: string): Layer | null {
  const [top, ...rest] = file.split('/');
  if (!rest.length) return ROOT[top] ?? null;
  return (LAYERS as readonly string[]).includes(top) ? (top as Layer) : null;
}

/** The source file an import's words name, or null: a package, a stylesheet, a file outside src/. */
function target(from: string, spec: string): string | null {
  const parts = from.split('/').slice(0, -1);
  for (const p of spec.replace(/\?.*$/, '').split('/')) {
    if (p === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else if (p !== '.') parts.push(p);
  }
  const path = parts.join('/');
  return [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`].find((p) => p in files) ?? null;
}

/** The source files a file leans on: what it imports (now or when asked), and the workers it starts. */
function importsOf(file: string): string[] {
  const words = /\bfrom\s+['"](\.[^'"]*)['"]|\bimport\s*\(\s*['"](\.[^'"]*)['"]\s*\)|\bimport\s+['"](\.[^'"]*)['"]|new URL\(\s*['"](\.[^'"]*)['"]\s*,\s*import\.meta\.url/g;
  const out: string[] = [];
  for (const m of files[file].matchAll(words)) {
    const to = target(file, m[1] ?? m[2] ?? m[3] ?? m[4]);
    if (to) out.push(to);
  }
  return out;
}

/** Every import of the app's own code (tests left out), as "from -> to", that `wrong` finds fault with. */
function faults(wrong: (from: string, to: string) => boolean): string[] {
  const out: string[] = [];
  for (const from of Object.keys(files)) {
    if (isTest(from)) continue;
    for (const to of importsOf(from)) if (wrong(from, to)) out.push(`${from} -> ${to}`);
  }
  return out.sort();
}

describe('the app’s layers', () => {
  it('has every file in a layer', () => {
    expect(Object.keys(files).filter((f) => !layerOf(f))).toEqual([]);
    // (the reading of imports is alive: it finds what this very folder is known to lean on)
    expect(importsOf('ui/format.ts')).toEqual(['core/geo.ts', 'core/units.ts']);
  });

  it('imports from its own layer and the ones below, never from above', () => {
    const height = (file: string) => LAYERS.indexOf(layerOf(file)!);
    expect(faults((from, to) => height(to) > height(from))).toEqual([]);
  });
});

describe('the workers', () => {
  it('are started from files that are there', () => {
    // (a worker is named by a path in a string, which no type check follows)
    const lost: string[] = [];
    for (const [file, text] of Object.entries(files)) {
      if (isTest(file)) continue;
      for (const m of text.matchAll(/new URL\(\s*['"](\.[^'"]*)['"]\s*,\s*import\.meta\.url/g)) if (!target(file, m[1])) lost.push(`${file} -> ${m[1]}`);
    }
    expect(lost).toEqual([]);
  });
});

describe('the world generators', () => {
  const HOME = 'terrain/generators/';
  /** The generator a file belongs to (its folder's name), or null: the contract and what is shared by all. */
  const generatorOf = (file: string) => (file.startsWith(HOME) && file.slice(HOME.length).includes('/') ? file.slice(HOME.length).split('/')[0] : null);

  it('import nothing of one another', () => {
    expect(faults((from, to) => !!generatorOf(from) && !!generatorOf(to) && generatorOf(from) !== generatorOf(to))).toEqual([]);
  });

  it('are known to the app by their contract alone: none is imported from outside', () => {
    expect(faults((from, to) => !from.startsWith(HOME) && !!generatorOf(to))).toEqual([]);
  });

  it('keep the release’s generator on its own code, and on the few shared files it was released with', () => {
    const RELEASE = `${HOME}procedural/release/`;
    const LEANS_ON = ['core/math.ts', 'core/noise3.ts', 'core/planet.ts', 'model/rivers.ts', 'terrain/rangeUplift.ts'];
    expect(faults((from, to) => from.startsWith(RELEASE) && !to.startsWith(RELEASE) && !LEANS_ON.includes(to))).toEqual([]);
  });
});
