/**
 * A memory of the files this browser has analyzed, so the biome map spreads itself evenly over whatever music you actually
 * load. Fixed thresholds can't suit every library, so each decision point here is a sensible default pulled toward the
 * library's own quantiles as it grows (the first few files use the defaults; from about twelve files on, the library decides):
 *
 *   temperature  cut points at the library's terciles (cold / mild / hot)
 *   moisture     cut points among the library files of the SAME temperature band, so each of the nine cells gets about a
 *                ninth of the files whatever the relationship between temperature and moisture
 *   mountains    the widest-hilled tenth of files
 *   night        files quieter than a fixed absolute level (not learned from the library)
 *
 * The readings themselves (the four temperature cues, the sustain) stay on fixed physical scales; only the cut points move.
 * A file's biome can therefore shift as the library grows. `reset()` forgets everything.
 */
const KEY = 'audio-world.calibration.v2'; // (v2: readings and hill ranges changed meaning, so files remembered under v1 are dropped)
const MAX_FILES = 300;    // how many files are remembered
const RAMP = 12;          // the defaults stand in for the library until this many files have been seen
// Set to false to stop learning from the library and use DEFAULTS alone (e.g. once you have pasted in cutoffs from report()).
export const LEARN_FROM_LIBRARY = true;

// Starting cutoffs, ESTIMATED from published figures for typical music (loudness by genre and era, loudness range, and the near-pink
// average spectrum of music) plus two measured tracks. They are not measured from a large library, so treat them as informed
// guesses; the library (below) refines them as you use the app.
export const DEFAULTS = {
  // Raw warmth, 0..1. Typical music averages about 0.57 with a spread near 0.12, so terciles fall near 0.52 and 0.63.
  temperatureCuts: [0.52, 0.63],
  // Moisture for the cold, mild and hot bands. Bright music is usually also loud and sustained (wetter); dark, old or
  // classical recordings are usually more dynamic (drier), so the cold band's cuts sit higher and the hot band's lower.
  moistureCuts: [[0.55, 0.78], [0.44, 0.70], [0.38, 0.62]],
  // Hill range grows with loudness range: about 6 LU for rock and pop, 10 for ballads, 15 to 25 for classical. The widest
  // tenth of a mixed library is the classical and the most dynamic stage and screen music, at roughly 33 and up.
  mountainSpread: 27,
  // The share of files that are mountains, the most rugged by either measure (hills tall, or the music peaking often).
  mountainShare: 0.1,
  // Loudness peaks per 10 s (see countPeaks) at which music is rugged enough to be mountains, whatever its hill range. An absolute
  // figure, like the night level, so it does not move as the library grows. Set between three Billy Joel songs: Movin' Out 6.60
  // (mountains), Only the Good Die Young 4.89 and She's Always a Woman 4.17 (not). Refine it from reportBiomeLibrary().
  mountainPeaks: 5.7,
  // Night (time of day, see timeOfDay): average loudness plus 10 dB x beat clarity plus 6 dB x brightness (BIOME_CHOICE). Fitted to
  // five approved Billy Joel songs: three quiet ballads score -24.4 to -21.4 (night), two lively songs -18.7 and above (day).
  nightLevel: -20,
};

// How rugged a file is by each measure, 0 (flat) .. 1, scaled so that the default mountain cut falls at 1 - mountainShare.
export const ruggednessFromSpread = spread => (1 - DEFAULTS.mountainShare) * spread / DEFAULTS.mountainSpread;
export const ruggednessFromPeaks = peaks => (1 - DEFAULTS.mountainShare) * peaks / DEFAULTS.mountainPeaks;

export function createCalibration(storage = globalThis.localStorage) {
  let seen = [];
  let leftOut = null; // the file being placed right now, which must not help to set its own cut points (see leaveOut)
  try { seen = JSON.parse(storage?.getItem(KEY) ?? '[]'); } catch { seen = []; }
  const save = () => { try { storage?.setItem(KEY, JSON.stringify(seen)); } catch { /* storage full or unavailable: carry on without remembering */ } };

  const quantile = (values, q) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.floor(q * (sorted.length - 1))]; };
  // The default, handed over to the library's own value over the first few files. (It must hand over completely: a default
  // that lingers pulls a narrow library, whose whole spread may be tiny, off balance.)
  const blend = (fallback, values, q) => {
    if (!LEARN_FROM_LIBRARY || !values.length) return fallback;
    const w = Math.min(1, values.length / RAMP);
    return (1 - w) * fallback + w * quantile(values, q);
  };

  // Mountains are decided first, and (being the files with the widest dynamics, which also read as dry) they take a
  // lopsided share of some cells, so the temperature and moisture cut points are learned from the rest of the files only.
  const pool = () => (leftOut == null ? seen : seen.filter(o => o.name !== leftOut));
  const grid = () => pool().filter(o => !o.mountain);
  const temperatureCuts = () => {
    const ts = grid().map(o => o.t);
    return [blend(DEFAULTS.temperatureCuts[0], ts, 1 / 3), blend(DEFAULTS.temperatureCuts[1], ts, 2 / 3)];
  };
  const bandOf = t => { const [c1, c2] = temperatureCuts(); return t < c1 ? 0 : t < c2 ? 1 : 2; };

  return {
    count: () => seen.length,
    // Set the name of the file about to be placed (or null once it is): a file already remembered, loaded again, would otherwise
    // sit exactly on the cut points it helped to set and get a different result from its first time.
    leaveOut(name) { leftOut = name; },
    temperatureCuts,
    moistureCuts(band) {
      const ms = grid().filter(o => bandOf(o.t) === band).map(o => o.m);
      return [blend(DEFAULTS.moistureCuts[band][0], ms, 1 / 3), blend(DEFAULTS.moistureCuts[band][1], ms, 2 / 3)];
    },
    // How rugged a file's ground is, 0 (flattest) .. 1: the larger of two measures. The hill range is ranked among the library's
    // files (the default scale until the library has enough of them); the loudness-peak rate is on a fixed scale (see
    // DEFAULTS.mountainPeaks). The most rugged files, at 1 - mountainShare or more, are mountains.
    ruggedness(spread, peaks) {
      const values = pool().map(o => o.spread);
      const fallback = ruggednessFromSpread(spread);
      const bySpread = !LEARN_FROM_LIBRARY || !values.length
        ? fallback
        : (1 - Math.min(1, values.length / RAMP)) * fallback + Math.min(1, values.length / RAMP) * (values.filter(x => x < spread).length / values.length);
      // Wide hills alone never make mountains (Piano Man's hills are wide, but it is a forest): only the peak rate can cross the line.
      return Math.max(Math.min(bySpread, 1 - DEFAULTS.mountainShare - 0.01), ruggednessFromPeaks(peaks));
    },
    nightLevel: () => DEFAULTS.nightLevel, // night is for music that is quiet in absolute terms, whatever else you have loaded
    // Remember a file (a file already remembered isn't counted twice).
    record(obs) {
      if (seen.some(o => Math.abs(o.t - obs.t) < 1e-6 && Math.abs(o.m - obs.m) < 1e-6 && Math.abs(o.level - obs.level) < 1e-6)) return;
      seen.push(obs);
      if (seen.length > MAX_FILES) seen.shift();
      save();
    },
    // Print every remembered file's readings, and the cutoffs that would split THIS library evenly, ready to paste into DEFAULTS
    // above (then set LEARN_FROM_LIBRARY to false to make them fixed). Temperature is the raw warmth, before night's allowance.
    report(activityDb = 10) {
      console.table(seen.map(o => ({
        file: o.name ?? '', warmth: o.warmth?.toFixed(3), nightScore: o.score?.toFixed(1), moisture: o.m.toFixed(3), hills: o.spread.toFixed(1),
        loudness: o.level.toFixed(1), beat: o.activity?.toFixed(2), peaks10s: o.peaks?.toFixed(2), mountain: !!o.mountain,
      })));
      // The same table as text, to copy in one piece from the console.
      console.info('[calibration] csv\n' + ['file,warmth,moisture,hills,loudness,beat,peaks_per_10s,mountain', ...seen.map(o => [JSON.stringify(o.name ?? ''), o.warmth?.toFixed(3), o.m.toFixed(3), o.spread.toFixed(1), o.level.toFixed(1), o.activity?.toFixed(2), o.peaks?.toFixed(2), !!o.mountain].join(','))].join('\n'));
      const rest = seen.filter(o => !o.mountain && o.warmth != null);
      const tCuts = [quantile(rest.map(o => o.warmth), 1 / 3), quantile(rest.map(o => o.warmth), 2 / 3)];
      const band = w => (w < tCuts[0] ? 0 : w < tCuts[1] ? 1 : 2);
      const mCuts = [0, 1, 2].map(b => { const ms = rest.filter(o => band(o.warmth) === b).map(o => o.m); return [quantile(ms, 1 / 3), quantile(ms, 2 / 3)]; });
      const fmt = v => (v == null ? 'n/a' : +v.toFixed(3));
      const scores = seen.map(o => o.score ?? (o.activity != null ? o.level + activityDb * o.activity : NaN)).filter(Number.isFinite);
      console.info(`[calibration] suggested cutoffs from ${seen.length} files (${rest.length} not mountains):
  temperatureCuts: [${tCuts.map(fmt)}],
  moistureCuts: [${mCuts.map(m => `[${m.map(fmt)}]`)}],
  mountainSpread: ${fmt(quantile(seen.map(o => o.spread), 0.9))},      // widest-hilled tenth
  mountainPeaks: ${fmt(quantile(seen.map(o => o.peaks).filter(Number.isFinite), 0.9))},      // peakiest tenth (loudness peaks per 10 s)
  nightLevel: ${fmt(quantile(scores, 0.3))},          // quietest, calmest, darkest third (see timeOfDay)`);
    },
    reset() { seen = []; try { storage?.removeItem(KEY); } catch { /* nothing to forget */ } },
  };
}
