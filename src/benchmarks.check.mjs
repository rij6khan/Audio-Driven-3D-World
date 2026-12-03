// Checks the approved benchmarks (benchmarks.json) against the app's own decision functions.  Run from the project folder:
//   node benchmarks.check.mjs
import { readFileSync } from 'node:fs';
import { BIOMES, pickBiome, timeOfDay, thinChill, biomeLabel } from './BiomeGenerator.js';
import { DEFAULTS, ruggednessFromSpread, ruggednessFromPeaks } from './Calibration.js';

const { biome, timeOfDay: times } = JSON.parse(readFileSync(new URL('./benchmarks.json', import.meta.url), 'utf8'));
let failed = 0, skipped = 0;
const report = (ok, kind, song, detail) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${kind.padEnd(9)} ${song.padEnd(32)} ${detail}`); };

for (const b of biome) {
  const r = b.readings;
  if (b.stale) { skipped++; console.log(`skip  biome     ${b.song.padEnd(32)} (readings are from an older version of the app: record its new [biome] line)`); continue; }
  if (!b.cuts || r.loudnessPeaksPer10s == null) { skipped++; console.log(`skip  biome     ${b.song.padEnd(32)} (needs its [biome] line, with cut points and peaks)`); continue; }
  const warmth = r.temperature - (r.registerDb ? thinChill(r.registerDb.bass) : 0), [t0, t1] = DEFAULTS.temperatureCuts;
  const mCuts = DEFAULTS.moistureCuts[warmth < t0 ? 0 : warmth < t1 ? 1 : 2]; // (the app's fixed cuts, not the ones logged when the song was recorded)
  const ruggedness = Math.max(ruggednessFromSpread(r.hillRange), ruggednessFromPeaks(r.loudnessPeaksPer10s));
  const picked = pickBiome({ warmth, moisture: r.moisture, ruggedness }, DEFAULTS.temperatureCuts, mCuts);
  const got = biomeLabel(picked.biome, picked.mountain);
  report(got === b.expect, 'biome', b.song, `${got} (want ${b.expect}; ruggedness ${ruggedness.toFixed(2)})`);
}
for (const t of times) {
  const r = t.readings, got = timeOfDay({ loudness: r.loudnessDb, beatClarity: r.beatClarity, trebleDb: r.trebleDb, quiet: r.quiet12 ?? 0 });
  report((got.night ? 'night' : 'day') === t.expect, 'time', t.song, `${got.night ? 'night' : 'day'} (want ${t.expect}; score ${got.score.toFixed(1)})`);
}
console.log(failed ? `\n${failed} FAILED` : `\nall checked benchmarks pass${skipped ? ` (${skipped} biome benchmark(s) skipped)` : ''}`);
process.exit(failed ? 1 : 0);
