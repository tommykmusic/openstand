// Historic temperaments for the tuner. Each is defined the way its author described it, by the
// size of the twelve fifths around the circle or by just ratios above the tonic, and turned into
// each note's distance from equal temperament in cents. temperamentOffsets() puts the tonic on any
// root and keeps A at 0 cents, so Concert A stays the reference whatever the temperament.

const cents = (ratio) => 1200 * Math.log2(ratio);
const PURE_FIFTH = cents(3 / 2); // 701.955
const SYNTONIC_COMMA = cents(81 / 80); // 21.506
const PYTHAGOREAN_COMMA = cents(3 ** 12 / 2 ** 19); // 23.460
const SCHISMA = PYTHAGOREAN_COMMA - SYNTONIC_COMMA; // 1.954

// The fifths around the circle, in this order: C–G, G–D, D–A, A–E, E–B, B–F♯, F♯–C♯, C♯–G♯,
// G♯–E♭, E♭–B♭, B♭–F, F–C. CIRCLE[i] is the pitch class the i-th fifth starts from.
const CIRCLE = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5];

// Fifths tempered by `share` of a comma where `tempered` says so, pure elsewhere; the last of the
// others (`wolf`, if given) takes whatever closes the circle at seven octaves.
function fifths(tempered, share, { wolf = null } = {}) {
  const sizes = CIRCLE.map((_, i) => (tempered.includes(i) ? PURE_FIFTH - share : PURE_FIFTH));
  if (wolf !== null) sizes[wolf] = 8400 - sizes.reduce((sum, size, i) => (i === wolf ? sum : sum + size), 0);
  return sizes;
}

// Each pitch class's distance from equal temperament with the tonic on C, from the twelve fifths.
function fromFifths(sizes) {
  const offsets = new Array(12);
  let position = 0;
  CIRCLE.forEach((pc, i) => {
    offsets[pc] = position - 1200 * Math.floor(position / 1200) - 100 * pc;
    position += sizes[i];
  });
  return offsets.map((offset) => offset - 1200 * Math.round(offset / 1200));
}

// The same from just ratios above the tonic, by pitch class.
const fromRatios = (ratios) => ratios.map((ratio, pc) => cents(ratio) - 100 * pc);

// Meantone: every fifth but G♯–E♭ (the wolf) narrower than pure by `share` cents.
const meantone = (share) => fromFifths(fifths([0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11], share, { wolf: 8 }));

// In the picker's order: equal temperament, then the meantones, the well temperaments by date, and the
// untempered tunings, under the picker's headings (`group`). id: what the setting stores, so a saved
// choice keeps whatever the order. label: the name in the picker, and on the meter.
const MEANTONE = "Meantone";
const WELL = "Well-tempered";
const UNTEMPERED = "Just and Pythagorean";
export const TEMPERAMENTS = [
  { id: "equal", label: "Equal temperament", group: null, offsets: new Array(12).fill(0) },
  // Every fifth but the wolf a quarter of a syntonic comma narrow: pure major thirds.
  { id: "meantone-4", label: "¼-comma meantone", group: MEANTONE, offsets: meantone(SYNTONIC_COMMA / 4) },
  { id: "meantone-6", label: "⅙-comma meantone", group: MEANTONE, offsets: meantone(SYNTONIC_COMMA / 6) },
  // Werckmeister III (1691): C–G, G–D, D–A and B–F♯ a quarter Pythagorean comma narrow.
  { id: "werckmeister-3", label: "Werckmeister III", group: WELL, offsets: fromFifths(fifths([0, 1, 2, 5], PYTHAGOREAN_COMMA / 4)) },
  // Rameau's "tempérament ordinaire" (1726), as a modified meantone: the seven fifths from C to C♯
  // a quarter syntonic comma narrow, the five from C♯ round to C equally wide to close the circle.
  { id: "rameau", label: "Rameau", group: WELL, offsets: fromFifths(rameauFifths()) },
  // Vallotti (18th century): F–C–G–D–A–E–B a sixth of a Pythagorean comma narrow.
  { id: "vallotti", label: "Vallotti", group: WELL, offsets: fromFifths(fifths([11, 0, 1, 2, 3, 4], PYTHAGOREAN_COMMA / 6)) },
  // Kirnberger III (1779): C–G–D–A–E a quarter syntonic comma narrow, F♯–C♯ a schisma narrow.
  { id: "kirnberger-3", label: "Kirnberger III", group: WELL, offsets: fromFifths(fifths([0, 1, 2, 3], SYNTONIC_COMMA / 4).map((size, i) => (i === 6 ? size - SCHISMA : size))) },
  // Thomas Young (1800): C–G–D–A–E–B–F♯ a sixth of a Pythagorean comma narrow.
  { id: "young", label: "Young", group: WELL, offsets: fromFifths(fifths([0, 1, 2, 3, 4, 5], PYTHAGOREAN_COMMA / 6)) },
  // Kellner (1975): C–G–D–A–E and B–F♯ a fifth of a Pythagorean comma narrow.
  { id: "kellner", label: "Kellner", group: WELL, offsets: fromFifths(fifths([0, 1, 2, 3, 5], PYTHAGOREAN_COMMA / 5)) },
  // Five-limit just intonation above the tonic, for music in a major key and in a minor key.
  { id: "just-major", label: "Just major", group: UNTEMPERED, offsets: fromRatios([1, 25 / 24, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 25 / 18, 3 / 2, 25 / 16, 5 / 3, 9 / 5, 15 / 8]) },
  { id: "just-minor", label: "Just minor", group: UNTEMPERED, offsets: fromRatios([1, 27 / 25, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 36 / 25, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8]) },
  // Pure fifths throughout, the wolf on G♯–E♭.
  { id: "pythagorean", label: "Pythagorean", group: UNTEMPERED, offsets: fromFifths(fifths([], 0, { wolf: 8 })) },
];

function rameauFifths() {
  const meantoneFifth = PURE_FIFTH - SYNTONIC_COMMA / 4;
  const wide = (8400 - 7 * meantoneFifth) / 5;
  return CIRCLE.map((_, i) => (i < 7 ? meantoneFifth : wide));
}

const byId = new Map(TEMPERAMENTS.map((t) => [t.id, t]));
export const temperamentById = (id) => byId.get(id) || null;

// The twelve offsets (cents from equal temperament, by pitch class C = 0 … B = 11) of a temperament
// with its tonic on `root`, shifted so that A is at 0. Equal temperament (or an unknown id) is all
// zeros.
export function temperamentOffsets(id, root = 0) {
  const temperament = byId.get(id);
  if (!temperament || id === "equal") return new Array(12).fill(0);
  const r = ((Math.round(root) % 12) + 12) % 12;
  const turned = Array.from({ length: 12 }, (_, pc) => temperament.offsets[(pc - r + 12) % 12]);
  const a = turned[9];
  return turned.map((offset) => offset - a);
}
