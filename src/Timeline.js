/**
 * The road is laid out in BEATS: every beat of the song is DRIVE.unitsPerBeat world units long.
 * So the driving speed is simply  unitsPerBeat * tempo / 60  (faster tempo = faster drive), and everything
 * built along the road (hills, biomes) stretches by that same one number.
 * A song with no detectable beat is driven at DRIVE.defaultBpm.
 */
export const DRIVE = {
  unitsPerBeat: 7,   // ~12 units/s at 100 BPM: roughly a slow car drive if one unit is a meter
  defaultBpm: 100,
  ramp: 0.5,         // seconds the car takes to pull away from rest or to stop (at the start, the end, and when paused)
};

// Builds the mapping between song time and position on the road. The song itself always lies on the road from position 0 to
// `length`, the same whether or not the road loops, so changing that never moves anything in between.
//   loops : the road repeats (position past the end is the start again, blended across the join); otherwise the road has an end,
//           and positions past it are held at the end.
// The car pulls away from rest in the cul-de-sac behind the start, and (on a road with ends) stops in the one past the end. Each takes
// DRIVE.ramp seconds, with the speed easing between 0 and the song's speed there, so the cul-de-sac is that far from the start (or end)
// of the road: culStart and culEnd, in road units. (The speed itself is main.js's business: this only says where the rests are.)
export function createTimeline(features, { loops = true } = {}) {
  const { samples } = features;
  const n = samples.length;
  const times = Float64Array.from(samples, s => s.time);
  const end = samples[n - 1]?.time ?? 0;
  const speeds = Float64Array.from(samples, s => (DRIVE.unitsPerBeat * (s.tempo || DRIVE.defaultBpm)) / 60);
  const distance = new Float64Array(n); // distance[i] = road position at times[i]
  for (let i = 1; i < n; i++) distance[i] = distance[i - 1] + ((speeds[i] + speeds[i - 1]) / 2) * (times[i] - times[i - 1]);

  // Position of x in the increasing array `xs`, as an interpolated index.
  function lookup(xs, x) {
    if (x <= xs[0]) return 0;
    if (x >= xs[n - 1]) return n - 1;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid; else hi = mid;
    }
    return lo + (x - xs[lo]) / (xs[hi] - xs[lo]);
  }
  const blend = (arr, p) => { const i = Math.floor(p); return i >= n - 1 ? arr[n - 1] : arr[i] + (arr[i + 1] - arr[i]) * (p - i); };
  const length = distance[n - 1];

  const first = speeds[0], last = speeds[n - 1];
  const timeline = {
    loops,
    endTime: end,                                         // song time at the end of the road
    length,
    distance,                                             // road position at each sample time
    first, last,                                          // the song's speed at its start and at its end
    culStart: first * DRIVE.ramp / 2,                     // the start's cul-de-sac is this far behind position 0...
    culEnd: last * DRIVE.ramp / 2,                        // ...and the end's this far past `length`
    timeAt: z => blend(times, lookup(distance, z)),
    zAt: t => blend(distance, lookup(times, t)),
    speedAt: t => blend(speeds, lookup(times, t)),
  };
  return timeline;
}

export function attachTimeline(features, options) {
  return { ...features, timeline: createTimeline(features, options) };
}

// Whether road position z is seen by the world's generators as wrapped round (the road before its start always is: it carries on
// from the end of the song, so the start of the road looks the same however the song ends). Past the end of a road with ends the
// ground is held at its end instead.
export function wraps(features, z) {
  return !features.timeline || features.timeline.loops !== false || z < 0;
}
// The same features seen as if the road looped (whatever the mode): used for the ground, so the land past either end of a road with ends
// is exactly what a looping road would have there (only without the road). Cached, so each features object has one view.
const loopingViews = new WeakMap();
export function loopingView(features) {
  if (!features.timeline || features.timeline.loops !== false) return features;
  if (!loopingViews.has(features)) loopingViews.set(features, { ...features, timeline: { ...features.timeline, loops: true } });
  return loopingViews.get(features);
}
export function loopZ(features, z) {
  const length = features.timeline?.length ?? 620;
  if (!(length > 0)) return 0;
  return wraps(features, z) ? ((z % length) + length) % length : Math.min(length, z);
}

// Song time at road position z. (Without a timeline, assume the old fixed layout: the song spread over 620 units.)
//updated to include song looping for "infinite" terrain generation
// export function timeAtZ(features, z) {
//   if (features.timeline) {  
//     const length = features.timeline.length;

//     //wrap global world position to current song loop
//     const localZ = ((z % length) + length);
//     return features.timeline.timeAt(z);
//   }
//   const localZ = ((z  % 620) + 620) % 620;
//   return (localZ / 620) * features.duration;
// }
export function timeAtZ(features, z) {
  const timeline = features.timeline;

  if (timeline) {
    if (!(timeline.length > 0)) return 0;

    return timeline.timeAt(loopZ(features, z));
  }

  const length = 620;
  const localZ = ((z % length) + length) % length;

  return (localZ / length) * features.duration;
}