import { WORLD } from './RoadGenerator.js';
import { bandAxisToHz, SPECTRUM_DB_RANGE } from './audioData.js';
import { DRIVE } from './Timeline.js';
import { DEFAULTS, ruggednessFromSpread, ruggednessFromPeaks, isMountainous } from './Calibration.js';

/**
 * Biomes are large-scale things, so each audio file gets ONE biome and keeps it, chosen from the sound of the whole
 * file. (Only a file that is plainly a compilation of unrelated pieces gets more than one; see COMPILATION.)
 *
 *   TEMPERATURE is judged holistically, from the whole file's long-term average spectrum, as the average of four
 *                cues, each on a fixed physical scale (Hz, dB per octave, dB; nothing is normalized to the file itself):
 *                where the sound's balance point sits, how steeply the spectrum falls toward the treble, how much
 *                energy there is up in the treble, and how tonal (versus noisy) it is. Dark, mellow, tonal sound is
 *                warm; bright, thin, icy, noisy sound is cold.
 *   MOISTURE    is how SUSTAINED the low half is: its average level against its own typical peaks. Steady, flowing
 *                sound is wet; punchy, sparse sound is dry.
 *   Each is measured so that it does not depend on the other, or on how loud the file's single loudest moment was.
 *   MOUNTAINS   are not a biome of their own but a variant of every biome: when the file's dynamics make the hills span a large range of
 *                heights the land is mountainous, and keeps the climate (the biome) that its temperature and moisture point to.
 *
 * Inside the biome, WATER still appears locally: pools and streams where the low half's steadiness spikes far above its
 * surroundings (an oasis in a desert, a lake in a forest).
 */

/* ----------------------------- tuning knobs ----------------------------- */
// Water: local moisture spikes, measured across the road (see createBiomeMap).
export const BIOME_SETTINGS = {
  roadBandSpan: 55,         // world units either side of the road that are spread over the low half's frequency range
  smoothBeats: 6,           // blur along the road, in beats (a beat is DRIVE.unitsPerBeat long)
  smoothX: 6,               // blur across the road in world units
  anomalyBeats: 20,         // size of the "surroundings" used to decide whether moisture is extreme locally
  anomalyX: 20,
  waterPercentLow: 0.94,    // a cell starts becoming water only if its moisture-above-surroundings is in the top 6% of the file...
  waterPercentHigh: 0.985,  // ...and is fully water in the top 1.5%
  waterFloorLow: 0.12,      // but never for a spike smaller than this, so a steady file gets no water at all
  waterFloorHigh: 0.24,
};

// Which biome a file gets. The levels are of the spectrum (0..1 = 0 to 80 dB below the file's loudest moment).
export const BIOME_CHOICE = {
  // Temperature cues: [value that counts as coldest, value that counts as warmest]. Each is on a fixed physical scale.
  centroidHz: [1400, 100],     // balance point of the sound's ENERGY (Hz, judged by octaves; bass carries most of the energy, so it sits low)
  slopeDbPerOct: [-2.5, -7],   // how fast the spectrum falls with frequency; typical mixes fall about 3 to 6 dB per octave
  trebleDb: [-5, -26],         // energy above 4 kHz relative to all energy (dB)
  tonality: [0.25, 0.75],      // 0 = noise-like, 1 = one clear tone stands out (the average of the per-moment values)
  sustainDry: -0.20, sustainWet: -0.03, // low-half average level minus its own 95th-percentile level: at or below sustainDry (-16 dB, a very dynamic file) is the driest, at or above sustainWet (-2 dB, a steady, heavily compressed one) the wettest
  thinBassDb: [-12, -16],              // THIN BASS: a bass-register share (dB) that counts as none of the effect and as the full effect...
  loudWarmth: 0.2,                     // STEADY LOUDNESS warms the temperature by up to this much: a file that is loud on average (loudDb: none of the effect at the first level, all of it at the second)...
  loudDb: [-26, -14],
  steadyShare: [0.5, 0.9],             // ...and that keeps to that level: the share of the time spent within troughDb[0] (6 dB) of its loud level counts as none of the effect at the first share, all of it at the second
  fullBassDb: -5,                      // FULL BASS: the opposite of thin bass: a bass-register share (dB) from thinBassDb[0] (none of the effect) up to this level (all of it)...
  fullBassLoudDb: [-24, -16],          // ...but only in LOUD music: the effect is none at the first average loudness (dBFS) and all of it at the second (a strong low end in quiet music is not warm)...
  fullBassWarmth: 0.6,                 // ...and at full effect it warms the temperature by up to this much
  barrenShare: [0.18, 0.26],           // BARRENNESS: the share of the time spent more than troughDb[0] (6 dB) below the loud level counts as none of the effect at the first share, all of it at the second...
  barrenDry: 0.34,                     // ...and at full barrenness the moisture cut between the dry row and the next rises by this much (a sparse, mostly quiet sound is barren: drier)
  thinChill: 0.35,                     // ...which cools the temperature by this much at the full effect (music with no low end sounds wintry: thin, high, sparse)
  troughDb: [6, 12],                   // how far below the file's loud level (95th percentile of loudness) a moment counts as a trough, for the quiet-time share logged in chooseBiome
  shapeWeight: 0.8,                    // how much the terrain's shape counts beside temperature and moisture (0 = not at all): a file close to the border of two biomes goes to the one whose usual ground suits its hills (see `rough` below)
  peakDb: 3,                           // a peak is counted once the loudness has risen this many dB above the valley before it and dropped this far again (so swells count, not flicker)
  peakWindow: 10,                      // ...and peaks are counted per this many seconds
  activityDb: 10,                      // TIME OF DAY (independent of the biome): night needs quiet, calm, dark sound. A steady, clear beat counts as this many dB louder (at full beat clarity)...
  stillQuiet: [0.12, 0.25],            // STILLNESS: the share of the sound spent more than 12 dB below its loud level that counts as none of the effect and as the full effect...
  stillDb: 4,                          // ...which counts as this many dB quieter (long, hushed passages between swells are night music, whatever their overall loudness)
  brightDb: 6,                         // ...and so does bright sound, by this much at full brightness
  brightTreble: [-26, -5],             // brightness 0 .. 1: the energy above 4 kHz (dB, relative to all energy) that counts as none and as full
  silenceDb: -50,                      // quieter than this isn't sound, and is left out of every average
};

// A file counts as a compilation of unrelated pieces only with strong evidence: ALL of these at once.
// Biomes are large-scale, so the pieces must be long: a biome never changes on a local scale.
export const COMPILATION = {
  gapSeconds: 1.5,       // true silence at least this long separates two pieces...
  minPartSeconds: 60,    // ...each of the two must itself run at least this long (a minute or more of road)...
  minDifference: 0.10,   // ...and their average spectra must differ by at least this (about 8 dB per band on average).
  blendUnits: 30,        // road length over which one piece's biome hands over to the next
};

// Every biome has a night version, chosen by the same temperature and moisture as its day version (the temperature a little
// cooler) but only for audio that is quieter overall. This is how night looks: the ground tinted cool, the sky and fog darkened
// to deep blue, sunlight replaced by dim moonlight and weaker sky light.
export const NIGHT = {
  tint: [0.9, 0.96, 1.12],        // ground colors are multiplied by this
  sky: [0.1, 0.13, 0.24],       // the biome's FOG color is multiplied by this (linear rgb)
  deepSky: 0x03050f,            // the sky itself, behind the stars: nearly black, a hint of blue
  moonColor: 0xa9bdf0, moonLight: 0.55,  // moonlight color, and its strength as a share of full sunlight
  ambient: 0.7, exposure: 1.4,                 // sky light as a share of the day's
  skyLight: 0x6577ad, groundLight: 0x2c3650,
};

/* ----------------------------- biome table ------------------------------ */
// Anchors: T = temperature (0 cold .. 1 hot), M = moisture (0 dry .. 1 wet).
// Mountains are not on the grid: any biome can be mountainous (a variant of it), see pickBiome.
// Colors are sRGB hex. Tree shapes: 'cone' | 'round' | 'umbrella' | 'cactus' | 'shrub' | 'reed'.
// Sunny biomes (steppe, temperate forest, desert) have no falling or suspended particles at all. Forest cover is not a
// setting here: the trees themselves hide the sky from view and cast the shade.
// `weather` (0..1 each, fog, sun and ambient are multipliers): snow, rain and dust set the falling particles; fog scales the
// fog thickness; sun scales the sunlight (overcast < 1 < bright) and ambient the sky light (default 1).
// Snow biomes (tundra, taiga) are winter-colored: snow-covered ground, frosted conifers; the tundra is also largely barren.
// The rainforest is deliberately extreme: so many tall trees, plus a leafy ceiling over the road, that the sky is mostly
// hidden (`dense`; see PropGenerator), with little light getting through (`sun`, `ambient`) and constant heavy rain.
// `rough` is the biome's usual terrain, 0 (as flat as a plain) .. 1 (rugged): savanna and marsh are flat, steppe, tundra and desert
// rolling, forests hillier. It does two things: a file's hills (see chooseBiome) count towards the biome it gets, and the ground
// keeps only `reliefKept(rough)` of the song's hills, so flat biomes are flat. Mountainous land always keeps all of it.
// Each biome is modeled on real references: tundra is treeless plain of mosses, lichens and sedges; taiga is dense dark
// conifers with pointed crowns; desert is sand and sandstone with sparse cacti; savanna is tufted grass with scattered
// umbrella-shaped acacias; rainforest is a dense layered canopy under heavy rain; bogs are peat moss and sparse spruce
// under fog; marshes are reeds, sedges and open water.
// Trees are tall: in every biome but the rainforest (whose trees are far taller still) a tree (a pine, a leafy tree or an acacia, not a bush, cactus or reed) stands 3 to 5 times as high as the car.
// A tree's `size` is a scale that PropGenerator's shapes turn into a height; TREE_TOP is each shape's height in units of that size
// (the top of its highest part), so the size that gives a wanted height is height / TREE_TOP. Keep both in step with the shapes.
export const CAR_HEIGHT = 2.8;
export const TREE_HEIGHT = [3, 5];
const TREE_TOP = { cone: 1.345, round: 1.45, umbrella: 1.13 };
const treeSize = shape => TREE_HEIGHT.map(h => +(h * CAR_HEIGHT / TREE_TOP[shape]).toFixed(2));

export const BIOMES = [
  { id: 'tundra', name: 'Tundra', T: 0.15, M: 0.15, rough: 0.3, plainMountains: true,
    ground: [0xdce6ec, 0x9ea4a6], water: 0xa9c7d6, fog: 0xe0e9ef, rock: 0x6f7679, rockDensity: 0.45,
    tree: { shape: 'shrub', colors: [0x8a8f86, 0x9a9486], density: 0.04, size: [0.7, 1.3] },
    weather: { snow: 0.9, rain: 0, dust: 0, fog: 1.4, sun: 0.75 } },
  { id: 'steppe', name: 'Steppe', T: 0.5, M: 0.15, rough: 0.45, hillsOnly: true,
    ground: [0xa7a458, 0xb7a964], water: 0x6fa3b2, fog: 0xd9dcc0, rock: 0x908a74, rockDensity: 0.5,
    grass: { colors: [0xc2b26a, 0xb09f58, 0xd0c07a, 0x9c9a52], density: 0.8, size: [0.45, 0.9] }, // (short dry grass across the ground, with shrubs among it)
    tree: { shape: 'shrub', colors: [0x9aa04e, 0xb0a85a], density: 0.22, size: [0.9, 1.9] },
    weather: { snow: 0, rain: 0, dust: 0, fog: 0.9, sun: 1.1 } },
  { id: 'desert', name: 'Desert', T: 0.85, M: 0.15, rough: 0.35,
    ground: [0xe0bd70, 0xb8693e], water: 0x35b3a8, fog: 0xf2dcae, rock: 0xb87850, rockDensity: 0.9,
    tree: { shape: 'cactus', colors: [0x5d8f4e, 0x6b9a58], density: 0.12, size: [1.8, 3.6] },
    weather: { snow: 0, rain: 0, dust: 0, fog: 0.8, sun: 1.3 } },
  { id: 'taiga', name: 'Taiga', T: 0.15, M: 0.5, rough: 0.5, plainMountains: true,
    ground: [0xe8eff2, 0xf4f8fa], water: 0x9bbccb, fog: 0xd2dde2, rock: 0x7a8187, rockDensity: 0.3,
    tree: { shape: 'cone', colors: [0xcfddda, 0xe9f0ef, 0x2c4d40, 0xbdd0cb], density: 0.9, size: treeSize('cone') },
    weather: { snow: 0.8, rain: 0, dust: 0, fog: 1.3, sun: 0.8 } },
  { id: 'forest', name: 'Temperate forest', T: 0.5, M: 0.5, rough: 0.55, rockPeaks: true,
    ground: [0x3f7d3f, 0x6e8c4b], water: 0x4f8fa8, fog: 0xbcd7d9, rock: 0x777d76, rockDensity: 0.4,
    tree: { shape: 'round', colors: [0x3c7a3c, 0x4f8f3a, 0x6aa03f, 0xc08a2e], density: 0.75, thick: 4, size: treeSize('round') }, // (`thick`: dense woodland, about 4 times the trees, still well short of the rainforest),
    weather: { snow: 0, rain: 0, dust: 0, fog: 1.0, sun: 1.0 } },
  { id: 'savanna', name: 'Savanna', T: 0.85, M: 0.5, rough: 0.1,
    ground: [0xc9a94a, 0xa88b4a], water: 0x6da08c, fog: 0xeadcb4, rock: 0x9a8160, rockDensity: 0.5,
    tree: { shape: 'umbrella', colors: [0x7f8f34, 0x95a23c], density: 0.14, size: treeSize('umbrella') },
    weather: { snow: 0, rain: 0, dust: 0.35, fog: 0.8, sun: 1.2 } },
  { id: 'boreal-bog', name: 'Boreal bog', T: 0.15, M: 0.85, rough: 0.15, plainMountains: true,
    ground: [0x5e6e4a, 0x806a4f], water: 0x2f4a50, fog: 0xb4c2c6, rock: 0x6f777a, rockDensity: 0.25,
    tree: { shape: 'cone', colors: [0x2b4a3d, 0x34574a], density: 0.3, size: treeSize('cone') },
    weather: { snow: 0.25, rain: 0.35, dust: 0, fog: 1.9, sun: 0.6 } },
  { id: 'marsh', name: 'Marsh', T: 0.5, M: 0.85, rough: 0.1, plainMountains: true,
    ground: [0x5f7a45, 0x7e8a50], water: 0x4d7048, fog: 0xb6c8b4, rock: 0x6f7468, rockDensity: 0.1,
    tree: { shape: 'reed', colors: [0xb8a864, 0x7e9a4a, 0x6a7f3c], density: 0.6, size: [1.6, 3.0] },
    weather: { snow: 0, rain: 0.3, dust: 0, fog: 1.7, sun: 0.8 } },
  { id: 'rainforest', name: 'Rainforest', T: 0.85, M: 0.85, rough: 0.6, hillsOnly: true,
    ground: [0x123f1f, 0x1f5a2b], water: 0x24574a, fog: 0x5c8a6c, rock: 0x4a5a48, rockDensity: 0.15,
    tree: { shape: 'round', colors: [0x145a28, 0x1c6e32, 0x104a22, 0x23803a], density: 1.0, size: [34, 64], dense: true },
    weather: { snow: 0, rain: 1.0, dust: 0, fog: 1.9, sun: 0.6 } },
  { id: 'mountains', name: 'Mountains', T: null, M: null, rough: 1, peakSnow: 1,
    ground: [0x7d817a, 0x8d8178], water: 0x6fa0b8, fog: 0xc4d0d8, rock: 0x80868a, rockDensity: 1.0,
    tree: { shape: 'cone', colors: [0x264a3a, 0x30584a], density: 0.15, size: treeSize('cone') }, // (no trees above the tree line)
    weather: { snow: 0, rain: 0, dust: 0, fog: 0.9, sun: 1.0 } },
];
export const MOUNTAIN = BIOMES.length - 1;
// Mountainous land (see pickBiome): its peaks are bare rock above the tree line, and capped with snow in proportion to the climate's precipitation
// (its snow and rain, or `peakSnow`), so a desert's or a temperate forest's stay bare while a rainforest's are white. Cold climates snow lower down.
// A mountain variant has to be something that exists. Montane forest, montane savanna and sky islands in the desert all
// do, as do tropical mountains (lowland rainforest, then stunted cloud forest, then bare alpine ground, then snow). Four biomes have none and get the
// standard Mountains instead: the tundra (alpine tundra, the treeless ground above the tree line of any mountain, IS tundra, and it merges with the polar
// tundra at high latitude), the taiga (a boreal mountain is conifers on its lower slopes and alpine tundra above them, which is just what the standard
// Mountains are), and the bog and the marsh (wetlands that form on flat, poorly drained ground, in basins and gentle hollows, not on rugged slopes).
// Those four are marked `plainMountains`. Two more biomes are only ever HILLY (`hillsOnly`): the steppe (an arid plain, which a mountain contradicts) and the rainforest
// (tropical highlands are hills under the canopy). A hilly biome keeps all of the song's relief, as wide, rounded hills (see HILL_SHAPE in TerrainGenerator.js), never as peaks.
export const TREE_LINE = 35;          // no trees on mountainous ground higher than this
const BARE = [0.55, 0.85];            // the ground turns to bare rock between these heights (0 .. 1, see biomeGroundColor)
// How tall the hills of a hilly song are, as a share (0 .. 1) of the full hill height, along a spectrum of ruggedness: a hilly song at the mountain mark (0.9) has hills
// 45% as tall as the roughest song's, and they grow steadily from there to full height at 1.6. (Songs that are not hilly get no extra hills, only the song's own relief,
// so even the flattest hilly song is hillier than an unrugged one. Mountains are unaffected: they are always at full height.)
export const hillAmount = ruggedness => 0.45 + 0.55 * smoothstep(0.9, 1.6, ruggedness);
// How steep the hills of a hilly song are: the slope angle (degrees) that the steepest tenth of its ground reaches, from 30 at the mountain mark to 60 at 1.6 and above.
export const hillSlope = ruggedness => 30 + 30 * smoothstep(0.9, 1.6, ruggedness);
export const biomeLabel = (index, mountain) => BIOMES[index].name + (mountain && index !== MOUNTAIN ? ' mountains' : '');
// The share of the song's hills that the ground of a biome keeps (flat biomes keep a quarter, rugged ones all of it).
export const reliefKept = rough => 0.25 + 0.75 * rough;
const SNOW = [0.9, 0.93, 0.94]; // linear rgb

// Precompute linear-light rgb for every color (vertex colors are interpreted as linear by three.js).
for (const b of BIOMES) {
  b.lin = { low: hexToLinear(b.ground[0]), high: hexToLinear(b.ground[1]), water: hexToLinear(b.water), fog: hexToLinear(b.fog), rock: hexToLinear(b.rock) };
}

export function hexToLinear(hex) {
  const c = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
}

// Ground color of one biome at a normalized height h01 (0 = valley, 1 = high), written into out[0..2]. `mountain` (0 .. 1) is how mountainous the
// land is: the standard Mountains and forest mountains turn to bare rock up high, any other variant keeps its own ground color (its peaks are only free of plants), and both are snow-capped as far as the climate has precipitation.
export function biomeGroundColor(index, h01, T, mountain, out) {
  const { low, high, rock } = BIOMES[index].lin;
  const rocky = index === MOUNTAIN || BIOMES[index].rockPeaks;
  const k = smoothstep(0.35, 0.9, h01) * (rocky ? 1 : 1 - mountain); // (a variant without rock peaks keeps its base color to the top, instead of shading towards the high-ground color)
  for (let c = 0; c < 3; c++) out[c] = low[c] + (high[c] - low[c]) * k;
  if (mountain > 0) {
    if (rocky) { // (other variants keep their own ground color all the way up: "barren" there means no plants, not a different color)
      const bare = mountain * smoothstep(BARE[0], BARE[1], h01);
      for (let c = 0; c < 3; c++) out[c] += (rock[c] - out[c]) * bare;
    }
    const { snow, rain } = BIOMES[index].weather;
    const cap = mountain * (BIOMES[index].peakSnow ?? Math.min(1, snow + rain)) * smoothstep(0.55, 0.85, h01 + (0.5 - T) * 0.5); // (colder climates snow lower down)
    for (let c = 0; c < 3; c++) out[c] += (SNOW[c] - out[c]) * cap;
  }
  return out;
}

// Weighted average of the weather settings of every biome present: { snow, rain, dust, fog, sun }.
export function blendBiomeWeather(weights, out = {}) {
  out.snow = out.rain = out.dust = out.fog = out.sun = out.ambient = 0;
  for (let i = 0; i < BIOMES.length; i++) {
    const w = weights[i];
    if (w < 0.002) continue;
    const wx = BIOMES[i].weather;
    out.snow += w * wx.snow; out.rain += w * wx.rain; out.dust += w * wx.dust; out.fog += w * wx.fog; out.sun += w * wx.sun;
    out.ambient += w * (wx.ambient ?? 1);
  }
  return out;
}

// A biome's signature color as CSS, for the on-screen label.
export function biomeCss(index) {
  return '#' + BIOMES[index].ground[0].toString(16).padStart(6, '0');
}

// Weighted average of a per-biome rgb triple ('water' or 'fog'), written into out[0..2].
export function blendBiomeColor(weights, key, out) {
  out[0] = out[1] = out[2] = 0;
  for (let i = 0; i < BIOMES.length; i++) {
    const w = weights[i];
    if (w < 0.002) continue;
    const rgb = BIOMES[i].lin[key];
    out[0] += w * rgb[0]; out[1] += w * rgb[1]; out[2] += w * rgb[2];
  }
  return out;
}

// Features from other sources may lack `spectrum`; synthesize a plausible one from pitch and volume so
// the biome system never crashes (the result is only a rough stand-in).
function ensureSpectrum(samples) {
  if (samples[0]?.spectrum?.length) return samples;
  const B = 32;
  return samples.map(s => ({
    ...s,
    spectrum: Array.from({ length: B }, (_, b) => {
      const d = (b / (B - 1) - s.pitch) / 0.18;
      return clamp(0.15 + s.volume * 0.5 * Math.exp(-d * d), 0, 1);
    }),
  }));
}


/* ------------------------------ choosing a biome --------------------------- */

const silent = s => (s.loudness ?? 0) < BIOME_CHOICE.silenceDb; // (the demo has no loudness, so it is never silent)

// Average spectrum shape of the sound between two times, with the overall level removed; null if it is all silence.
function profile(samples, from, to) {
  const sound = samples.filter(s => s.time >= from && s.time < to && !silent(s));
  if (!sound.length) return null;
  const bands = sound[0].spectrum.length, mean = new Float64Array(bands);
  for (const s of sound) for (let b = 0; b < bands; b++) mean[b] += s.spectrum[b] / sound.length;
  const level = mean.reduce((a, v) => a + v, 0) / bands;
  return Array.from(mean, v => v - level);
}

// Split the file only if it is plainly several unrelated pieces joined together (see COMPILATION). Normally: one part.
export function findParts(samples, duration) {
  const gaps = [];
  let start = null;
  for (const s of samples) {
    if (silent(s)) { if (start === null) start = s.time; }
    else if (start !== null) { if (s.time - start >= COMPILATION.gapSeconds) gaps.push({ from: start, to: s.time }); start = null; }
  }
  // (silence running to the very end is just an ending, so it never counts as a gap between pieces)

  const parts = [{ from: 0, to: duration }];
  gaps.forEach((gap, g) => {
    const current = parts[parts.length - 1];
    const nextStart = g + 1 < gaps.length ? gaps[g + 1].from : duration;
    if (gap.from - current.from < COMPILATION.minPartSeconds || nextStart - gap.to < COMPILATION.minPartSeconds) return;
    const before = profile(samples, current.from, gap.from), after = profile(samples, gap.to, nextStart);
    if (!before || !after) return;
    let difference = 0;
    for (let b = 0; b < before.length; b++) difference += Math.abs(before[b] - after[b]) / before.length;
    if (difference < COMPILATION.minDifference) return;
    const boundary = (gap.from + gap.to) / 2;
    current.to = boundary;
    parts.push({ from: boundary, to: duration });
  });
  return parts;
}

// The long-term average spectrum of the sound, and four absolute descriptions of it.
// Registers as musicians name them, not the audio engineer's bands: bass below C3 (130.8 Hz), middle from C3 to C5 (523.3 Hz, around middle
// C, where tenor, alto and most instruments sit), treble from C5 up (the soprano's and flute's high register). Logged only.
const REGISTER_HZ = [130.81, 523.25];

function describeSpectrum(sound, bands) {
  const hz = [], width = [], power = new Float64Array(bands);
  for (let b = 0; b < bands; b++) {
    hz.push(bandAxisToHz((b + 1) / (bands + 1)));
    width.push((bandAxisToHz((b + 2) / (bands + 1)) - bandAxisToHz(b / (bands + 1))) / 2);
  }
  for (const s of sound) for (let b = 0; b < bands; b++) power[b] += Math.pow(10, ((s.spectrum[b] - 1) * SPECTRUM_DB_RANGE) / 10) / sound.length; // power per bin
  const energy = power.map((p, b) => p * width[b]);                        // power in each band
  const total = energy.reduce((a, v) => a + v, 0) || 1e-12;
  const octave = hz.map(Math.log2), db = Array.from(power, p => 10 * Math.log10(p + 1e-12));
  const meanOct = octave.reduce((a, v) => a + v, 0) / bands, meanDb = db.reduce((a, v) => a + v, 0) / bands;
  let cov = 0, variance = 0;
  octave.forEach((o, b) => { cov += (o - meanOct) * (db[b] - meanDb); variance += (o - meanOct) ** 2; });
  // Pitch range (logged only): the frequency of the loudest band in each sample, which for tonal music follows the main partial.
  const loudest = sound.map(s => { let best = 0; for (let b = 1; b < bands; b++) if (s.spectrum[b] > s.spectrum[best]) best = b; return hz[best]; }).sort((a, b) => a - b);
  const at = f => loudest[Math.floor(f * (loudest.length - 1))];
  let treble = 0, bass = 0, mid = 0, high = 0;
  hz.forEach((f, b) => { if (f >= 4000) treble += energy[b]; if (f < REGISTER_HZ[0]) bass += energy[b]; else if (f < REGISTER_HZ[1]) mid += energy[b]; else high += energy[b]; });
  return {
    centroidHz: Math.pow(2, octave.reduce((a, o, b) => a + o * energy[b], 0) / total),   // where the energy balances, by octaves
    slope: cov / variance,                                                                  // dB per octave
    trebleDb: 10 * Math.log10(treble / total + 1e-12),                                      // share of energy above 4 kHz
    bassDb: 10 * Math.log10(bass / total + 1e-12),                                         // share of energy in the bass register, below C3 (logged only)
    midDb: 10 * Math.log10(mid / total + 1e-12),                                           // share of energy in the middle register, C3 to C5 (logged only)
    highDb: 10 * Math.log10(high / total + 1e-12),                                         // share of energy in the treble register, C5 and above (logged only)
    pitchHz: [at(0.1), at(0.5), at(0.9)],                                                   // 10th, 50th and 90th percentile of the loudest band
    tonality: sound.reduce((a, s) => a + (s.tonality ?? 0.5), 0) / sound.length,
  };
}

// The number of peaks in `values` that stand out by at least `prominence` from the valleys on both sides of them.
function countPeaks(values, prominence) {
  let count = 0, rising = null, high = values[0], low = values[0];
  for (const v of values) {
    if (rising === null) { // not yet known which way the series first moves
      high = Math.max(high, v); low = Math.min(low, v);
      if (high - v >= prominence) { rising = false; low = v; } else if (v - low >= prominence) { rising = true; high = v; }
    } else if (rising) {
      if (v > high) high = v; else if (high - v >= prominence) { count++; rising = false; low = v; }
    } else if (v < low) low = v; else if (v - low >= prominence) { rising = true; high = v; }
  }
  return count;
}

// The biome for a file's readings, and whether its land is mountainous. For the most rugged files (ruggedness 1 - mountainShare or more)
// the land is mountainous, whatever the biome; the biome is then simply the grid cell the file falls in (or the standard Mountains, where the cell has no mountain variant of its own, see TREE_LINE). For every other file, where it sits
// on the grid (in cell widths: temperature `warmth` across between the cut points `tCuts`, `moisture` down between `mCuts`) is compared with
// each biome's own cell and usual ruggedness, and the closest wins. With shapeWeight 0 that is exactly the cell the file falls in; otherwise
// only files near a border can change cell, and only towards a biome whose ground fits their hills better. `rough` (0 .. 1) is the
// ruggedness among files that are not mountainous.
export function pickBiome({ warmth, moisture, ruggedness }, tCuts, mCuts) {
  const rough = clamp(ruggedness / (1 - DEFAULTS.mountainShare), 0, 1);
  const mountain = isMountainous(ruggedness);
  const shapeWeight = mountain ? 0 : BIOME_CHOICE.shapeWeight; // (mountains supply the hills themselves, so they don't pull the climate towards hilly biomes)
  const along = (v, [lo, hi]) => clamp(v < lo ? 1 - (lo - v) / Math.max(hi - lo, 1e-6) : v < hi ? 1 + (v - lo) / (hi - lo) : 2 + (v - hi) / Math.max(hi - lo, 1e-6), 0, 3);
  const gx = along(warmth, tCuts), gy = along(moisture, mCuts);
  let biome = 0, best = Infinity;
  for (let i = 0; i < MOUNTAIN; i++) {
    const cost = (gx - (i % 3) - 0.5) ** 2 + (gy - Math.floor(i / 3) - 0.5) ** 2 + shapeWeight * (rough - BIOMES[i].rough) ** 2;
    if (cost < best) { best = cost; biome = i; }
  }
  const b = BIOMES[biome];
  if (mountain && b.hillsOnly) return { biome, mountain: false, hilly: true, rough: 1 };
  if (mountain && b.plainMountains) {
    if (ruggedness >= (1 - DEFAULTS.mountainShare) * DEFAULTS.hillyFactor) biome = MOUNTAIN;
    else return { biome, mountain: false, hilly: true, rough: 1 }; // hilly: the biome stays, with all of the song's relief
  }
  return { biome, mountain, hilly: false, rough };
}

// Day or night. This depends only on how the music sounds (never on the biome, and the biome never on this): night is quiet,
// calm and dark. `score` is the loudness (dBFS), plus a bonus for a clear beat and for a bright sound, less an allowance for long hushed
// passages (`quiet`: the share of time 12 dB or more below the loud level), so a loud or lively or bright piece is day; night is a score below `level`.
export function timeOfDay({ loudness, beatClarity, trebleDb, quiet = 0 }, level = DEFAULTS.nightLevel) {
  const [dark, bright] = BIOME_CHOICE.brightTreble;
  const brightness = clamp((trebleDb - dark) / (bright - dark), 0, 1);
  const [still0, still1] = BIOME_CHOICE.stillQuiet;
  const stillness = clamp((quiet - still0) / (still1 - still0), 0, 1);
  const score = loudness + BIOME_CHOICE.activityDb * beatClarity + BIOME_CHOICE.brightDb * brightness - BIOME_CHOICE.stillDb * stillness;
  return { night: score < level, score, brightness, stillness };
}

// How much loud, steady sound warms the temperature reading (0 .. loudWarmth): loud on average AND steady, that is spending most of its time (`steady`, 0 .. 1) within
// 6 dB of its loud level, rather than dipping well below it.
export const loudWarmth = (loudnessDb, steady) => BIOME_CHOICE.loudWarmth
  * clamp((loudnessDb - BIOME_CHOICE.loudDb[0]) / (BIOME_CHOICE.loudDb[1] - BIOME_CHOICE.loudDb[0]), 0, 1)
  * clamp((steady - BIOME_CHOICE.steadyShare[0]) / (BIOME_CHOICE.steadyShare[1] - BIOME_CHOICE.steadyShare[0]), 0, 1);

// How much a strong low end warms the temperature reading (0 .. fullBassWarmth): none at a bass share of thinBassDb[0] or less, all of it at fullBassDb or more,
// and in proportion to how loud the music is (fullBassLoudDb).
export const fullBassWarmth = (bassDb, loudnessDb) => BIOME_CHOICE.fullBassWarmth
  * clamp((bassDb - BIOME_CHOICE.thinBassDb[0]) / (BIOME_CHOICE.fullBassDb - BIOME_CHOICE.thinBassDb[0]), 0, 1)
  * clamp((loudnessDb - BIOME_CHOICE.fullBassLoudDb[0]) / (BIOME_CHOICE.fullBassLoudDb[1] - BIOME_CHOICE.fullBassLoudDb[0]), 0, 1);

// The moisture cuts (dry/middle, middle/wet) of a band, with the dry row expanded by barrenness: the share of the time `quiet` (0 .. 1) spent well below the loud level.
// The cut between the dry and middle rows rises (up to barrenDry), and the other keeps a gap above it so the middle row never vanishes.
export const barrenness = quiet => clamp((quiet - BIOME_CHOICE.barrenShare[0]) / (BIOME_CHOICE.barrenShare[1] - BIOME_CHOICE.barrenShare[0]), 0, 1);
export const barrenCuts = ([dry, middle], quiet) => {
  const rise = BIOME_CHOICE.barrenDry * barrenness(quiet), gap = middle - dry;
  return [dry + rise, Math.max(middle, dry + rise + 0.5 * gap)];
};

// How much a thin low end cools the temperature reading (0 .. thinChill): none at a bass share of thinBassDb[0] or more, all of it at thinBassDb[1] or less.
export const thinChill = bassDb => BIOME_CHOICE.thinChill * clamp((bassDb - BIOME_CHOICE.thinBassDb[0]) / (BIOME_CHOICE.thinBassDb[1] - BIOME_CHOICE.thinBassDb[0]), 0, 1);

// Temperature, moisture and hill range of the sound between two times, and the biome they point to.
function chooseBiome(samples, from, to) {
  const sound = samples.filter(s => s.time >= from && s.time < to && !silent(s));
  if (!sound.length) return { biome: 0, night: false, nightScore: 0, brightness: 0, T: 0.5, M: 0.5, warmth: 0.5, moisture: 0.5, rough: 0, ruggedness: 0, peaks: 0, activity: 0, quiet: [0, 0], dynamicDb: 0, chill: 0, stillness: 0, spread: 0, sustain: 0, level: -18, cuts: { temperature: DEFAULTS.temperatureCuts, moisture: DEFAULTS.moistureCuts[0] }, cues: {}, scores: [] };
  const bands = sound[0].spectrum.length, half = Math.floor(bands / 2);
  const level = (s, from, to) => { let sum = 0; for (let b = from; b < to; b++) sum += s.spectrum[b]; return sum / (to - from); };
  const mean = v => v.reduce((a, x) => a + x, 0) / v.length;
  // The climate readings (temperature and moisture) of a stretch of sound.
  const readClimate = snd => {
    const lows = snd.map(s => level(s, 0, half));
    const sorted = [...lows].sort((a, b) => a - b);

    // Moisture: the low half's average level against its own peaks.
    const sustain = mean(lows) - sorted[Math.floor(0.95 * (sorted.length - 1))];
    const M = clamp((sustain - BIOME_CHOICE.sustainDry) / (BIOME_CHOICE.sustainWet - BIOME_CHOICE.sustainDry), 0, 1);
    // For deciding the biome, the readings are not clamped to 0..1 (a gentle slope carries on past the ends), so files that
    // overshoot a scale still keep their order instead of piling up on one value and tying at a cut point.
    const soft = x => (x < 0 ? 0.1 * x : x > 1 ? 1 + 0.1 * (x - 1) : x);
    const moisture = soft((sustain - BIOME_CHOICE.sustainDry) / (BIOME_CHOICE.sustainWet - BIOME_CHOICE.sustainDry));

    // Temperature: four cues from the file's long-term average spectrum, each scored 0 (cold) to 1 (warm) on its own
    // fixed physical scale, then averaged.
    const cues = describeSpectrum(snd, bands);
    const score = (value, [cold, warm]) => clamp((value - cold) / (warm - cold), 0, 1);
    const scores = [
      score(Math.log2(cues.centroidHz), BIOME_CHOICE.centroidHz.map(Math.log2)),
      score(cues.slope, BIOME_CHOICE.slopeDbPerOct),
      score(cues.trebleDb, BIOME_CHOICE.trebleDb),
      score(cues.tonality, BIOME_CHOICE.tonality),
    ];
    const chill = thinChill(cues.bassDb);
    const T = Math.max(0, scores.reduce((a, v) => a + v, 0) / scores.length - chill);
    const open = (value, [cold, warm]) => soft((value - cold) / (warm - cold));
    const warmth = -chill + (open(Math.log2(cues.centroidHz), BIOME_CHOICE.centroidHz.map(Math.log2)) + open(cues.slope, BIOME_CHOICE.slopeDbPerOct)
      + open(cues.trebleDb, BIOME_CHOICE.trebleDb) + open(cues.tonality, BIOME_CHOICE.tonality)) / 4;

    return { sustain, M, moisture, cues, scores, chill, T, warmth };
  };
  const whole = readClimate(sound);
  const { cues } = whole; // (the time of day is judged from the whole file)
  const heights = sound.map(s => s.relief ?? 0).sort((a, b) => a - b);
  const spread = heights[Math.floor(0.95 * (heights.length - 1))] - heights[Math.floor(0.05 * (heights.length - 1))];
  const overall = mean(sound.map(s => s.loudness ?? -18)); // overall loudness, dBFS (the demo has none, and counts as day)

  // Time of day, from how the music sounds (see timeOfDay). Nothing below depends on it.
  const activity = mean(sound.map(s => s.pulse ?? 0)); // beat clarity, 0 (no clear beat) .. 1 (steady, driving beat)
  const loudAll = sound.map(s => s.loudness).filter(Number.isFinite), loudTop = [...loudAll].sort((x, y) => x - y)[Math.floor(0.95 * (loudAll.length - 1))] ?? 0;
  const hushed = loudAll.length ? loudAll.filter(v => v < loudTop - BIOME_CHOICE.troughDb[1]).length / loudAll.length : 0;
  const { night, score: nightScore, brightness, stillness } = timeOfDay({ loudness: overall, beatClarity: activity, trebleDb: cues.trebleDb, quiet: hushed },
    DEFAULTS.nightLevel);

  // The terrain's shape also counts, in two ways: how TALL the hills are (the hill range) and how often the music PEAKS (swells of
  // loudness per 10 seconds, counted before the ground is smoothed, which would erase the short ones). A file is as rugged as the
  // larger of the two (see Calibration.js); the most rugged are mountainous, and the rest of the biomes also take it into account.
  const loud = sound.map(s => s.loudness).filter(Number.isFinite);
  // Quiet time (logged only, not yet used to decide anything): the share of the sound spent in troughs, more than 6 and more than 12 dB
  // below the file's loud level. A sparse song (a stomp and a clap, with silence between) spends most of its time there; a dense one, little.
  const loudSorted = [...loud].sort((x, y) => x - y);
  const loudLevel = loudSorted.length ? loudSorted[Math.floor(0.95 * (loudSorted.length - 1))] : 0;
  const quiet = BIOME_CHOICE.troughDb.map(db => (loud.length ? loud.filter(v => v < loudLevel - db).length / loud.length : 0));
  const spacing = samples.length > 1 ? (samples[samples.length - 1].time - samples[0].time) / (samples.length - 1) : 0.25; // seconds between samples
  const dynamicDb = loudSorted.length ? loudLevel - loudSorted[Math.floor(0.05 * (loudSorted.length - 1))] : 0; // loudness range, 95th minus 5th percentile (logged only)
  const peaks = loud.length > 1 ? (countPeaks(loud, BIOME_CHOICE.peakDb) * BIOME_CHOICE.peakWindow) / (loud.length * spacing) : 0;
  const ruggedness = Math.max(ruggednessFromSpread(spread), ruggednessFromPeaks(peaks));
  const { M, moisture, sustain, scores, chill } = whole;
  // Which cell of the 3 x 3 grid (temperature across, moisture down) the file falls in, by the fixed cut points in Calibration.js.
  const loudBonus = loudWarmth(overall, 1 - quiet[0]), bassBonus = fullBassWarmth(cues.bassDb, overall), warmth = whole.warmth + loudBonus + bassBonus, T = clamp(whole.T + loudBonus + bassBonus, 0, 1);
  const tCuts = DEFAULTS.temperatureCuts;
  const column = warmth < tCuts[0] ? 0 : warmth < tCuts[1] ? 1 : 2;
  const mCuts = barrenCuts(DEFAULTS.moistureCuts[column], quiet[0]);
  const row = moisture < mCuts[0] ? 0 : moisture < mCuts[1] ? 1 : 2;

  const { biome, mountain, hilly, rough } = pickBiome({ warmth, moisture, ruggedness }, tCuts, mCuts);
  return { biome, mountain, hilly, rough, ruggedness, peaks, loudBonus, bassBonus, barren: barrenness(quiet[0]), cuts: { temperature: tCuts, moisture: mCuts }, night, nightScore, brightness, T, M, warmth, moisture, spread, sustain, level: overall, activity, quiet, dynamicDb, chill, stillness, cues, scores };
}

/* ------------------------------ the biome map ------------------------------ */

export function createBiomeMap({ features, seed = 1 }) {
  const samples = ensureSpectrum(features.samples);
  const N = samples.length;
  const B = samples[0].spectrum.length;
  const H = Math.floor(B / 2);                     // bands per half
  const duration = features.duration;
  const dt = N > 1 ? duration / (N - 1) : 1;       // seconds between rows
  const bandSpacing = (2 * BIOME_SETTINGS.roadBandSpan) / Math.max(1, H - 1); // world units between sub-bands

  const loopLength = features.timeline?.length ?? WORLD.length;

  function wrapZ(z) {
    if (loopLength <= 0) return 0;
    if (features.timeline?.loops === false && z >= 0) return Math.min(z, loopLength); // a road with ends holds its end biomes beyond them

    return ((z % loopLength) + loopLength) % loopLength;
  }

  // The file's biome(s), and where along the road each applies.
  const zOf = t => (features.timeline ? features.timeline.zAt(t) : (t / duration) * WORLD.length);
  const parts = findParts(samples, duration).map(p => ({ ...p, ...chooseBiome(samples, p.from, p.to), zFrom: zOf(p.from), zTo: zOf(p.to) }));

  // Biome weights at road position z (a single 1, except in the short handover between two pieces of a compilation).
  // Returns the index of the strongest biome.
  // How much of the road at z belongs to part k of the file (1 inside it, easing over blendUnits at each boundary).
  const partWeight = (k, z) => {
    const p = parts[k], blend = COMPILATION.blendUnits;
    const entered = k === 0 ? 1 : smoothstep(p.zFrom - blend, p.zFrom + blend, z);
    const left = k === parts.length - 1 ? 0 : smoothstep(p.zTo - blend, p.zTo + blend, z);
    return entered - left;
  };
  function weightsAt(z, out) {
    z = wrapZ(z);
    out.fill(0);
    let best = parts[0].biome, bestWeight = -1;
    parts.forEach((p, k) => { out[p.biome] += partWeight(k, z); });
    for (let i = 0; i < out.length; i++) if (out[i] > bestWeight) { bestWeight = out[i]; best = i; }
    return best;
  }
  // How mountainous the road at z is (0..1): the terrain asks this to know where to raise peaks.
  const hasMountains = parts.some(p => p.mountain);
  const hasHills = parts.some(p => p.hilly);
  const hillyAt = z => { z = wrapZ(z); let w = 0; parts.forEach((p, k) => { if (p.hilly) w += partWeight(k, z) * hillAmount(p.ruggedness); }); return w; }; // how tall the wide, rounded hills at z are, 0..1 (see hillAmount)
  const hillSlopeAt = z => { z = wrapZ(z); let w = 0, a = 0; parts.forEach((p, k) => { if (p.hilly) { const pw = partWeight(k, z); w += pw; a += pw * hillSlope(p.ruggedness); } }); return w > 0 ? a / w : 30; }; // the weighted slope angle of the hills at z (degrees)
  const mountainAt = z => { z = wrapZ(z); let w = 0; parts.forEach((p, k) => { if (p.mountain) w += partWeight(k, z); }); return w; };
  const partAt = z => { 
    const localZ = wrapZ(z); 
    if(parts.length === 0) throw new Error("Biome map contains no parts");
    return parts.find((p, k) => k === parts.length - 1 || z < p.zTo) ?? parts[parts.length - 1]; 
  };

  // Water: the low half of the spectrum, laid across the road (time along it, frequency across it).
  const low = new Float32Array(N * H);
  samples.forEach((s, i) => { for (let u = 0; u < H; u++) low[i * H + u] = s.spectrum[u]; });
  const secondsPerUnit = duration / loopLength;
  const sigmaT = (BIOME_SETTINGS.smoothBeats * DRIVE.unitsPerBeat * secondsPerUnit) / dt;
  const sigmaB = BIOME_SETTINGS.smoothX / bandSpacing;
  const bigT = (BIOME_SETTINGS.anomalyBeats * DRIVE.unitsPerBeat * secondsPerUnit) / dt;
  const bigB = BIOME_SETTINGS.anomalyX / bandSpacing;
  const moist = normalizeBands(blur2D(low, N, H, sigmaT, sigmaB), N, H);

  // Moisture that stands far above its surroundings becomes water. "Extremely high" is judged against this file: the
  // thresholds are percentiles of its own spikes, but never below an absolute floor (so a steady file gets no water).
  const surroundings = blur2D(moist, N, H, bigT, bigB);
  const anomaly = new Float32Array(N * H);
  for (let k = 0; k < anomaly.length; k++) anomaly[k] = moist[k] - surroundings[k];
  const sortedAnomaly = Float32Array.from(anomaly).sort();
  const pct = p => sortedAnomaly[Math.floor(p * (sortedAnomaly.length - 1))];
  const waterLo = Math.max(BIOME_SETTINGS.waterFloorLow, pct(BIOME_SETTINGS.waterPercentLow));
  const waterHi = Math.max(BIOME_SETTINGS.waterFloorHigh, pct(BIOME_SETTINGS.waterPercentHigh), waterLo + 0.05);
  const water = new Float32Array(N * H);
  for (let k = 0; k < water.length; k++) water[k] = smoothstep(waterLo, waterHi, anomaly[k]);

  // Bilinear lookup of the water field at a ground position. Writes `water` into `out`.
  function fieldsAt(x, z, roadX, out = {}) {
    const localZ = wrapZ(z);
    const time = features.timeline ? features.timeline.timeAt(localZ) : (localZ / loopLength) * duration;

    const ti = clamp(time/duration, 0, 1) * (N-1);
    const u = clamp((x - roadX) / BIOME_SETTINGS.roadBandSpan, -1, 1); // +1 = far +x bank
    const bi = (0.5 - u / 2) * (H - 1);                                  // +x bank = bottom of the range
    const i0 = Math.max(0, Math.min(N - 2, Math.floor(ti))), b0 = Math.max(0, Math.min(H - 2, Math.floor(bi)));
    const i1 = Math.min(N - 1, i0 + 1), b1 = Math.min(H - 1, b0 + 1);
    const ft = N > 1 ? ti - i0 : 0, fb = H > 1 ? bi - b0 : 0;
    const top = water[i0 * H + b0] * (1 - fb) + water[i0 * H + b1] * fb;
    const bottom = water[i1 * H + b0] * (1 - fb) + water[i1 * H + b1] * fb;
    out.water = top * (1 - ft) + bottom * ft;
    return out;
  }

  // How much of the road at z is night (0..1; fractional only in the short handover between pieces of a compilation).
  const nightAt = z => { z = wrapZ(z); let w = 0; parts.forEach((p, k) => { if (p.night) w += partWeight(k, z); }); return w; };
  // How much of the song's hills the ground keeps at z (1 = all, less where the biome is flat).
  const reliefAt = z => { z = wrapZ(z); let g = 0; parts.forEach((p, k) => { g += partWeight(k, z) * (p.mountain || p.hilly ? 1 : reliefKept(BIOMES[p.biome].rough)); }); return g; };
  return { fieldsAt, weightsAt, partAt, parts, hasMountains, hasHills, mountainAt, hillyAt, hillSlopeAt, nightAt, reliefAt };
}

/* -------------------------------- helpers ------------------------------- */

function gaussianKernel(sigma) {
  if (sigma < 0.3) return [1];
  const radius = Math.min(Math.ceil(3 * sigma), 60);
  const k = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) { const v = Math.exp(-0.5 * (i / sigma) ** 2); k.push(v); sum += v; }
  return k.map(v => v / sum);
}

// Separable Gaussian blur of an N rows x B bands grid; edges repeat their nearest value.
function blur2D(data, N, B, sigmaRows, sigmaBands) {
  const kr = gaussianKernel(sigmaRows), rr = (kr.length - 1) / 2;
  const kb = gaussianKernel(sigmaBands), rb = (kb.length - 1) / 2;
  const tmp = new Float32Array(N * B);
  for (let i = 0; i < N; i++) {
    for (let b = 0; b < B; b++) {
      let s = 0;
      for (let j = -rr; j <= rr; j++) s += kr[j + rr] * data[clamp(i + j, 0, N - 1) * B + b];
      tmp[i * B + b] = s;
    }
  }
  const out = new Float32Array(N * B);
  for (let i = 0; i < N; i++) {
    for (let b = 0; b < B; b++) {
      let s = 0;
      for (let j = -rb; j <= rb; j++) s += kb[j + rb] * tmp[i * B + clamp(b + j, 0, B - 1)];
      out[i * B + b] = s;
    }
  }
  return out;
}

// Rescale each band separately across time so its 5th..95th percentile spans 0..1.
function normalizeBands(data, N, B) {
  const out = new Float32Array(N * B);
  const column = new Float32Array(N);
  for (let b = 0; b < B; b++) {
    for (let i = 0; i < N; i++) column[i] = data[i * B + b];
    const sorted = Float32Array.from(column).sort();
    const lo = sorted[Math.floor(0.05 * (N - 1))];
    const hi = sorted[Math.floor(0.95 * (N - 1))];
    const range = hi - lo;
    for (let i = 0; i < N; i++) out[i * B + b] = range < 1e-6 ? 0.5 : clamp((column[i] - lo) / range, 0, 1);
  }
  return out;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
