import { sampleAudioFeatures } from './audioData.js';
import { timeAtZ } from './Timeline.js';

const BLEND_DISTANCE = 20;

function smoothstep(t) {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
}

export function sampleLoopedFeatures(features, globalZ) {
  const length = features.timeline.length;

  if (length <= 0) {
    return sampleAudioFeatures(features, 0);
  }

  const localZ = ((globalZ % length) + length) % length;

  const current = sampleAudioFeatures(
    features,
    timeAtZ(features, globalZ)
  );

  // Outside the last 20 units of the loop,
  // return the ordinary audio features.
  const blendStart = Math.max(0, length - BLEND_DISTANCE);

  if (localZ < blendStart) {
    return current;
  }

  const first = sampleAudioFeatures(features, 0);

  const t = smoothstep(
    (localZ - blendStart) / (length - blendStart)
  );

  const result = { ...current };

  // Smooth numerical features toward the
  // beginning of the next song loop.
  for (const key of [
    'relief',
    'volume',
    'energy',
    'pitch',
    'complexity',
    'melodySay',
    'rhythmSay',
    'pulse',
    'tonality'
  ]) {
    if (
      Number.isFinite(current[key]) &&
      Number.isFinite(first[key])
    ) {
      result[key] =
        current[key] * (1 - t) +
        first[key] * t;
    }
  }

  return result;
}
