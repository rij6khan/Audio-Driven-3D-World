/**
 * The fixed cutoffs the biome and time-of-day decisions are judged against (see BiomeGenerator.js). The readings themselves (the four
 * temperature cues, the sustain) are on fixed physical scales too, so a file's result depends on that file alone.
 *
 *   temperature  cut points between cold / mild / hot
 *   moisture     cut points between dry / middle / wet, separately for each temperature band
 *   mountains    the most rugged files, by hill range or by how often the music peaks
 *   night        files quieter than a fixed absolute level
 */

// The cutoffs. They began as estimates from published figures for typical music and were settled by the approved benchmarks
// (benchmarks.json, checked with `node benchmarks.check.mjs`): every approved song lands where it was approved with these values.
// Nothing is learned from the files you load, so a song always gets the same biome.
export const DEFAULTS = {
  // Raw warmth, 0..1. Typical music averages about 0.57 with a spread near 0.12, so terciles fall near 0.52 and 0.63.
  temperatureCuts: [0.52, 0.63],
  // Moisture for the cold, mild and hot bands (the same rows in each: dry, middle, wet). Bright music is usually also loud and sustained
  // (wetter); dark, old or classical recordings are usually more dynamic (drier), so the cold band's cuts sit higher and the hot band's lower.
  // The cold band's dry/middle cut (0.40) puts Lullabye (0.49) in the middle row (Taiga) and Isle of Innisfree (0.23) in the dry (Tundra). The mild
  // band's dry/middle cut at 0.695 puts We Will Rock You (0.687) in the dry row (Steppe) while River of Dreams (0.72) stays in the middle row.
  moistureCuts: [[0.40, 0.78], [0.695, 0.80], [0.38, 0.62]],
  // Hill range grows with loudness range: about 6 LU for rock and pop, 10 for ballads, 15 to 25 for classical. The widest
  // tenth of a mixed library is the classical and the most dynamic stage and screen music, at roughly 33 and up.
  mountainSpread: 27,
  // The share of files that are mountains, the most rugged by either measure (hills tall, or the music peaking often).
  mountainShare: 0.1,
  // Between the biome and the mountains: a mountainous file in a biome that has no mountain variant (see plainMountains) is only HILLY, still
  // that biome with all of the song's relief, until its ruggedness passes this multiple of the mountain mark. Then it is the standard Mountains.
  hillyFactor: 1.25,
  // Loudness peaks per 10 s (see countPeaks) at which music is rugged enough to be mountains, whatever its hill range. An absolute
  // figure, like the night level. Set between three Billy Joel songs: Movin' Out 6.60 (mountains), Only the Good Die Young 4.89
  // and She's Always a Woman 4.17 (not).
  mountainPeaks: 5.7,
  // Night (time of day, see timeOfDay): average loudness plus 10 dB x beat clarity plus 6 dB x brightness (BIOME_CHOICE). Fitted to
  // five approved Billy Joel songs: three quiet ballads score -24.4 to -21.4 (night), two lively songs -18.7 and above (day).
  nightLevel: -20,
};

// How rugged a file is by each measure, 0 (flat) .. 1, scaled so that the default mountain cut falls at 1 - mountainShare.
export const ruggednessFromSpread = spread => (1 - DEFAULTS.mountainShare) * spread / DEFAULTS.mountainSpread;
export const ruggednessFromPeaks = peaks => (1 - DEFAULTS.mountainShare) * peaks / DEFAULTS.mountainPeaks;

// Whether a ruggedness reading is mountainous.
export const isMountainous = ruggedness => ruggedness >= 1 - DEFAULTS.mountainShare;
