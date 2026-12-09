// place-name generator: an onset, an optional middle syllable and a suffix
// chosen by settlement kind
const ONSETS = ['Bel', 'Cor', 'Dra', 'Eld', 'Fal', 'Gor', 'Hal', 'Ister', 'Kel', 'Lor', 'Mar', 'Nor', 'Os', 'Pell', 'Quel', 'Ros', 'Sel', 'Tam', 'Ul', 'Var', 'Wyn', 'Yr'];
const MIDDLES = ['a', 'en', 'i', 'o', 'ar', 'el', ''];
const SUFFIXES: Record<string, string[]> = {
  town: ['bridge', 'mere', 'brook', 'haven', 'vale', 'moor', 'wick', 'ley', 'stow', 'cross'],
  castle: ['guard', 'spire', 'helm', 'rock', 'wall', 'mount'],
  tower: ['watch', 'beacon', 'sight'],
  ruin: ['dust', 'grave', 'shade'],
  river: ['water', 'run', 'burn', 'rill', 'flow', 'wash', 'bourne'],
  realm: ['ia', 'land', 'mark', 'ria', 'heim', 'ost', 'ance', 'wyn'],
};
export function makeName(kind: keyof typeof SUFFIXES, rnd: () => number = Math.random): string {
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const name = pick(ONSETS) + pick(MIDDLES) + pick(SUFFIXES[kind] ?? SUFFIXES.town);
  if (kind === 'castle' && rnd() < 0.35) return `${name} Keep`;
  if (kind === 'ruin' && rnd() < 0.5) return `Old ${name}`;
  return name;
}
