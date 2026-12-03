import * as THREE from 'three';
import { makeFakeAudioFeatures, sampleAudioFeatures, analyzeAudioFile, isSilentAt } from './audioData.js';
import { createTerrain } from './TerrainGenerator.js';
import { createRoad, roadCenterX, setWorldLength, WORLD } from './RoadGenerator.js';
import { createScenery } from './PropGenerator.js';
import { BIOMES, BIOME_CHOICE, MOUNTAIN, NIGHT, createBiomeMap, blendBiomeColor, blendBiomeWeather, biomeCss } from './BiomeGenerator.js';
import { createSky, skyDirection, SKY } from './Sky.js';
import { createCalibration } from './Calibration.js';
import { createWeather } from './Weather.js';
import { prepareFeatures } from './FeatureShaper.js';
import { TerrainChunkManager } from './TerrainChunkManager.js'; 
import { timeAtZ, DRIVE } from './Timeline.js';
import './style.css';

const app = document.querySelector('#app');
const loading = document.querySelector('#loading');
const timeLabel = document.querySelector('#time');
const energyLabel = document.querySelector('#energy');
const playButton = document.querySelector('#play-pause');
const jumpButton = document.querySelector('#jump-button');
const viewButton = document.querySelector('#view-toggle');
const audioDropBox = document.querySelector('#audio-file');
const volumeSlider = document.querySelector('#volume-slider');
const volumeValue = document.querySelector('#volume-value');
const toggleUIButton = document.querySelector('#toggle-ui');
const showUIButton = document.querySelector('#show-ui');
const loadingDefaultText = loading.textContent;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8d5d9);
scene.fog = new THREE.FogExp2(0xb8d5d9, 0.0027);
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1600);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
app.prepend(renderer.domElement);

const vehicle = new THREE.Group();
vehicle.name = 'hill-climb-vehicle';
const vehicleBodyMaterial = new THREE.MeshStandardMaterial({ color: 0xf2f2ed, roughness: 0.38, metalness: 0.16 });
const vehicleTrimMaterial = new THREE.MeshStandardMaterial({ color: 0x202521, roughness: 0.72 });
const vehicleGlassMaterial = new THREE.MeshStandardMaterial({ color: 0x31434a, roughness: 0.24, metalness: 0.12 });
const vehicleWheelMaterial = new THREE.MeshStandardMaterial({ color: 0x20211f, roughness: 0.88 });
const vehicleHubMaterial = new THREE.MeshStandardMaterial({ color: 0xb9c0bd, metalness: 0.62, roughness: 0.3 });
const vehicleLightMaterial = new THREE.MeshStandardMaterial({ color: 0xffe6a8, emissive: 0x664a1d, roughness: 0.25 });
const vehicleBody = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.9, 4.5), vehicleBodyMaterial);
vehicleBody.position.y = 1.22;
vehicleBody.castShadow = true;
vehicleBody.receiveShadow = true;
vehicle.add(vehicleBody);
const vehicleCab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.08, 2.65), vehicleBodyMaterial);
vehicleCab.position.set(0, 2.12, -0.18);
vehicleCab.castShadow = true;
vehicle.add(vehicleCab);
const vehicleRoof = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.14, 2.78), vehicleBodyMaterial);
vehicleRoof.position.set(0, 2.73, -0.18);
vehicleRoof.castShadow = true;
vehicle.add(vehicleRoof);
for (const x of [-1.14, 1.14]) {
  for (const z of [-0.92, 0.18]) {
    const sideWindow = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.62, 0.92), vehicleGlassMaterial);
    sideWindow.position.set(x, 2.22, z);
    vehicle.add(sideWindow);
  }
  const rearSideWindow = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.62, 0.48), vehicleGlassMaterial);
  rearSideWindow.position.set(x, 2.22, -1.65);
  vehicle.add(rearSideWindow);

  const sideStep = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 1.65), vehicleTrimMaterial);
  sideStep.position.set(x * 1.02, 0.92, -0.05);
  vehicle.add(sideStep);

  for (const z of [-0.58, 0.56]) {
    const doorSeam = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.7, 0.025), vehicleTrimMaterial);
    doorSeam.position.set(x * 1.006, 1.28, z);
    vehicle.add(doorSeam);
  }

  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.08, 0.27), vehicleTrimMaterial);
  handle.position.set(x * 1.015, 1.52, -0.02);
  vehicle.add(handle);

  const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.2, 0.32), vehicleTrimMaterial);
  mirror.position.set(x * 1.17, 2.02, 1.0);
  mirror.castShadow = true;
  vehicle.add(mirror);

  for (const z of [-1.28, 1.28]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.72, 0.38, 20), vehicleWheelMaterial);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0.72, z);
    wheel.castShadow = true;
    vehicle.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.4, 16), vehicleHubMaterial);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(x, 0.72, z);
    hub.castShadow = true;
    vehicle.add(hub);
  }
}
const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.46, 0.08), vehicleTrimMaterial);
frontGrille.position.set(0, 1.5, 2.29);
vehicle.add(frontGrille);
for (let i = -2; i <= 2; i++) {
  const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.38, 0.09), vehicleHubMaterial);
  grilleBar.position.set(i * 0.14, 1.5, 2.34);
  vehicle.add(grilleBar);
}
// The tail lights glow dim red; the brake lights (see animate) make them bright.
const tailLightMaterial = new THREE.MeshStandardMaterial({ color: 0xc74737, emissive: 0x35100a });
const BRAKE_OFF = new THREE.Color(0x35100a), BRAKE_ON = new THREE.Color(0xff2a18);
for (const x of [-0.88, 0.88]) {
  const headlight = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.1), vehicleLightMaterial);
  headlight.position.set(x, 1.72, 2.3);
  vehicle.add(headlight);

  const tailLight = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.1), tailLightMaterial);
  tailLight.position.set(x, 1.65, -2.3);
  vehicle.add(tailLight);
}
const spareTire = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.2, 20), vehicleWheelMaterial);
spareTire.rotation.x = Math.PI / 2;
spareTire.position.set(0, 1.9, -2.36);
spareTire.castShadow = true;
vehicle.add(spareTire);
const spareHub = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.22, 16), vehicleHubMaterial);
spareHub.rotation.x = Math.PI / 2;
spareHub.position.set(0, 1.9, -2.48);
vehicle.add(spareHub);
scene.add(vehicle);

const hemisphere = new THREE.HemisphereLight(0xe7f4ff, 0x65714e, 2.0);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight(0xffe2b5, 3.0);
sun.position.set(-70, 120, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -150;
sun.shadow.camera.right = 150;
sun.shadow.camera.top = 200;
sun.shadow.camera.bottom = -100;
scene.add(sun, sun.target);
const UP = new THREE.Vector3(0, 1, 0), lightDirection = new THREE.Vector3(), lightRight = new THREE.Vector3(), lightUp = new THREE.Vector3(), lightCentre = new THREE.Vector3();

// The sky: sun, moon and stars, fixed in the world relative to the starting point (see Sky.js).
const sky = createSky(scene);
const sunDirection = skyDirection(SKY.sun.azimuth, SKY.sun.elevation);
const moonDirection = skyDirection(SKY.moon.azimuth, SKY.moon.elevation);

const weather = createWeather(scene);

// The memory of files analyzed so far, which spreads the biomes evenly over your own music (see Calibration.js).
// To start fresh, run  resetBiomeCalibration()  in the browser console.
const calibration = createCalibration();
window.resetBiomeCalibration = () => { calibration.reset(); console.info('[calibration] forgotten; the next files use the defaults again'); };

// The biome label, upper right.
const badge = document.createElement('div');
badge.id = 'biome-badge';
badge.setAttribute('role', 'status');
const badgeLabel = document.createElement('span');
badgeLabel.className = 'badge-label';
const badgeName = document.createElement('strong');
badge.appendChild(badgeLabel);
badge.appendChild(badgeName);
document.body.appendChild(badge);
function setBadge(label, name, color) {
  if (badgeName.textContent === name) return;
  badgeLabel.textContent = label;
  badgeName.textContent = name;
  badge.style.setProperty('--biome-color', color);
}

// The current audio file's name, as a full-width box in the HUD's stat grid.
const DEMO_NAME = 'Demo (simulated audio)';
const audioNameBox = document.createElement('div');
audioNameBox.className = 'wide';
const audioNameLabel = document.createElement('span');
audioNameLabel.className = 'stat-label';
audioNameLabel.textContent = 'AUDIO FILE';
const audioName = document.createElement('strong');
audioName.id = 'audio-name';
audioNameBox.appendChild(audioNameLabel);
audioNameBox.appendChild(audioName);
(document.querySelector('.stats') ?? document.querySelector('#hud') ?? document.body).appendChild(audioNameBox);
function setAudioName(name) {
  audioName.textContent = name;
  audioName.title = name; // the full name on hover, in case it is too long to fit
}
setAudioName(DEMO_NAME);

// The on-screen controls, kept in step with what the keys actually do.
const helpBox = document.querySelector('#help');
//if (helpBox) helpBox.innerHTML = 'Drive: <b>W/S</b> or \u2191\u2193 \u00b7 Look: <b>A/D</b> or \u2190\u2192 \u00b7 Recenter view: <b>C</b> \u00b7 Restart: <b>R</b>';

const seed = 1;
let features;
let worldGroup;
let terrainInfo = null;
let roadMesh;
let scenery;
let elapsed = 0;
let playing = true;
let thirdPerson = true;              // the 3rd-person view (the car seen from outside, orbited with the same controls as the driver's head); false = driver's seat
let jumpHeight = 0;
let jumpVelocity = 0;
let playerZ = -3;                 // the journey starts at rest at the center of the cul-de-sac behind the road's start (see Timeline.js)
// How much of the song's speed the car has: 0 at rest .. 1 at full speed. It eases (over DRIVE.ramp seconds) to 0 when the journey is
// paused or reaches the end of a road with ends, and back to 1 when it starts or resumes.
let driveLevel = 0, driveFrom = 0, driveTo = null, driveClock = 0;
let audioPlan = null;             // { delay, offset }: when (seconds from now) and where to start the song, so it is in step as the car reaches full speed
let speedNow = 0, brakeAccel = 0; // the car's speed (units/s) and how fast it is slowing (units/s^2, smoothed), for the brake lights
let playerX = 0;
// What happens when the song ends (the button cycles these). 'extend': the road and terrain simply carry on (the song loops).
// 'restart': the car slows to a stop in a cul-de-sac at the road's end, then the journey begins again. 'stop': it stops there for good.
const END_MODES = [
  { id: 'extend', label: 'Extend terrain' },
  { id: 'stop', label: 'Stop car' },
  { id: 'restart', label: 'Restart journey' },
];
let endMode = 'extend';
let sourceFeatures = null;        // the file's features as analyzed, so the world can be rebuilt when the end mode changes
// How many times the song has played through while the terrain extends (a loop is the car crossing the end of the song in 'extend' mode).
// It counts only there, and starts from zero whenever the mode is changed away from it, or the journey restarts.
let loopCount = 0, lapSeen = 0;
let seeking = false;              // the playhead is being dragged (the sound is silent meanwhile)
let arrivedAt = null;             // `elapsed` when the car came to rest at the end of a road with ends
let brakeShown = 0;               // 0..1, how brightly the brake lights are lit
const RESTART_HOLD = 0.6;         // seconds the car sits at the end before the picture fades out
const FADE_TIME = 0.45;
const END_REBUILD = 124;          // the end of the road (its last stretch, the road's smoothing, and the ground graded to it) reaches this far back
let shownBiome = -1;  // the biome named in the badge (it only changes once another clearly takes over)
let chunkManager = null;
const BASE_FOG = 0.0027, BASE_SUN = 3.0, BASE_AMBIENT = 2.0;
const weatherNow = {};
const keys = new Set();
const clock = new THREE.Clock();
const fogRgb = [0, 0, 0];
let nightSmooth = 0; // 0 = day .. 1 = night
const dayLight = new THREE.Color(0xffe2b5), moonLight = new THREE.Color(NIGHT.moonColor), lightTarget = new THREE.Color();
const daySky = new THREE.Color(0xe7f4ff), dayGround = new THREE.Color(0x65714e);
const nightSky = new THREE.Color(NIGHT.skyLight), nightGround = new THREE.Color(NIGHT.groundLight), skyTarget = new THREE.Color(), groundTarget = new THREE.Color();
const fogTarget = new THREE.Color(), backgroundTarget = new THREE.Color(), deepSky = new THREE.Color(NIGHT.deepSky);

function jump() {
  if (jumpHeight === 0 && jumpVelocity === 0) jumpVelocity = 9.5;
}

function clearWorld() {
  if (chunkManager) {
    chunkManager.dispose();
    chunkManager = null;
  }
  terrainInfo = null;
}

// With no argument it builds the demo world from fake data; with a features object it builds from that.
// The new world is fully built BEFORE the old one is removed, so if generation throws the old world stays.
function buildWorld(newFeatures = makeFakeAudioFeatures(seed, 48, 0.25)) {
  loading.classList.remove('hidden');
  const previousLength = WORLD.length;
  let nextManager = null;
  try {
    const worldFeatures = prepareFeatures(newFeatures, { loops: endMode === 'extend' }); // adds the timeline; shapes real audio's terrain
    setWorldLength(worldFeatures.timeline.length);           // the road is as long as the song takes to drive
    nextManager = new TerrainChunkManager({ features: worldFeatures, seed, calibration });
    const startingChunk = nextManager.update(0);

    if(!startingChunk) {
      throw new Error('failed to create initial terrain');
    }

    clearWorld();

    features = worldFeatures;
    sourceFeatures = newFeatures;
    arrivedAt = null;
    fadeOverlay.style.opacity = '0';
    chunkManager = nextManager;
    scene.add(chunkManager.group);
    console.log('Chunk manager attached:', {
    parentIsScene: chunkManager.group.parent === scene,
    chunkCount: chunkManager.chunks.size,
    children: chunkManager.group.children.length
  });

  chunkManager.group.traverse(obj => {
    if (obj.isMesh) {
      console.log('World mesh:', {
        name: obj.name,
        visible: obj.visible,
        vertices: obj.geometry.attributes.position?.count
      });
    }
  });
    // The reading behind the biome, so it can be checked and the scales tuned (see BIOME_CHOICE in BiomeGenerator.js).
    terrainInfo = startingChunk.terrain;
    terrainInfo.biomeMap.parts.forEach(p => console.info(
      `[biome] ${BIOMES[p.biome].name}${p.night ? ' (night)' : ''} (${p.from.toFixed(0)}-${p.to.toFixed(0)} s) | loudness ${p.level.toFixed(1)} dBFS, beat clarity ${p.activity.toFixed(2)} | temperature ${p.T.toFixed(2)} = average of`,
      `centroid ${p.cues.centroidHz?.toFixed(0)} Hz -> ${p.scores[0]?.toFixed(2)},`,
      `slope ${p.cues.slope?.toFixed(1)} dB/oct -> ${p.scores[1]?.toFixed(2)},`,
      `treble ${p.cues.trebleDb?.toFixed(1)} dB -> ${p.scores[2]?.toFixed(2)},`,
      `tonality ${p.cues.tonality?.toFixed(2)} -> ${p.scores[3]?.toFixed(2)}`,
      `minus thin-bass chill ${(p.chill ?? 0).toFixed(2)}`,
      `| moisture ${p.M.toFixed(2)} (sustain ${(p.sustain * 80).toFixed(1)} dB, quiet time ${(p.quiet ?? [0, 0]).map(v => v.toFixed(2)).join(' / ')} (below peak level by 6 / 12 dB)) | loudness range ${(p.dynamicDb ?? 0).toFixed(1)} dB | energy by register: bass ${(p.cues?.bassDb ?? 0).toFixed(1)} / middle ${(p.cues?.midDb ?? 0).toFixed(1)} / treble ${(p.cues?.highDb ?? 0).toFixed(1)} dB (below C3 / C3-C5 / C5 and up) | loudest band ${(p.cues?.pitchHz ?? [0, 0, 0]).map(Math.round).join(' / ')} Hz (10th / 50th / 90th percentile) | hill range ${p.spread.toFixed(1)} | loudness peaks ${p.peaks.toFixed(2)} per 10 s`,
      `| biome decided by: temperature ${p.warmth.toFixed(3)} (cuts ${p.cuts.temperature.map(v => v.toFixed(3))}), moisture ${p.moisture.toFixed(3)} (cuts ${p.cuts.moisture.map(v => v.toFixed(3))}), ruggedness ${p.ruggedness.toFixed(2)} (shape ${p.rough.toFixed(2)})`,
      `| time of day decided by: score ${p.nightScore.toFixed(1)} = loudness ${p.level.toFixed(1)} + beat ${p.activity.toFixed(2)} x ${BIOME_CHOICE.activityDb} + brightness ${p.brightness.toFixed(2)} x ${BIOME_CHOICE.brightDb} - stillness ${(p.stillness ?? 0).toFixed(2)} x ${BIOME_CHOICE.stillDb} (night below ${calibration.nightLevel()})`));
    playerZ = -features.timeline.culStart;
    playerX = roadCenterX(playerZ, features, seed);
    driveLevel = 0; driveTo = null;
    loopCount = 0; lapSeen = 0;
    planAudio();
    elapsed = 0;
    shownBiome = -1;
    nightSmooth = terrainInfo.biomeMap.nightAt(playerZ);
    console.log("endless terrain generated");
  } catch (err) {
    nextManager?.dispose();
    setWorldLength(previousLength); // the old world stays on screen, so keep its length
    throw err;
  } finally {
    loading.classList.add('hidden');
  }
}

/* --------------------------------- sound --------------------------------- */

const DRIFT_LIMIT = 0.35;     // seconds the sound may drift from the playhead before it is re-synced
const RESYNC_COOLDOWN = 2.0;
let lastResyncAt = -Infinity;

const SILENCE_WINDOW = 1;     // seconds of upcoming audio checked when the user turns sound on

let audioBuffer = null;       // the submitted file, decoded. null until a file is submitted
let soundOn = false;
let audioContext = null;
let masterGain = null;
let source = null;            // the currently playing AudioBufferSourceNode (they are single-use)
let sourceGain = null;
let sourceStartedAt = 0;      // audioContext time when `source` started
let sourceOffset = 0;         // position in the file (seconds) where `source` started
let scrubbing = false;        // true while the user holds forward/back, which moves the playhead far faster than real time
let volume = 0.5;

// adjusting volume
volumeSlider.addEventListener('input', () => {
  volume = Number(volumeSlider.value) / 100;
  volumeValue.textContent = `${volumeSlider.value}%`;

  if(masterGain && audioContext) {
    masterGain.gain.setTargetAtTime(
      volume,
      audioContext.currentTime, 
      0.01
    );
  }
});

// hide ui
let uiHidden = false;
function toggleUI() {
  uiHidden = !uiHidden;

  document.body.classList.toggle('ui-hidden', uiHidden);
  toggleUIButton.textContent = uiHidden ? 'Show UI' : "Hide UI";
}

toggleUIButton.addEventListener('click', toggleUI);

showUIButton.addEventListener('click', toggleUI);

// Find the button and message line in index.html if they exist; otherwise create them.
const soundButton = document.querySelector('#sound-toggle') ?? (() => {
  const b = document.createElement('button');
  b.id = 'sound-toggle';
  b.type = 'button';
  b.className = 'secondary';
  playButton.insertAdjacentElement('afterend', b);
  return b;
})();
const caption = document.querySelector('#caption') ?? (() => {
  const p = document.createElement('p');
  p.id = 'caption';
  p.setAttribute('role', 'status');
  document.body.appendChild(p);
  return p;
})();

let captionTimer = null;
function showCaption(text, ms = 2800) {
  caption.textContent = text;
  caption.classList.add('visible');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => caption.classList.remove('visible'), ms);
}

function updateSoundButton() {
  soundButton.textContent = soundOn ? 'Sound on' : 'Sound off';
  soundButton.setAttribute('aria-pressed', String(soundOn));
  // Locked looks disabled but still receives clicks, so we can explain *why* it is locked.
  soundButton.classList.toggle('locked', !audioBuffer);
  soundButton.setAttribute('aria-disabled', String(!audioBuffer));
}

const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
// The song's speed on the road at position z (the car's speed at full drive).
function roadSpeed(z) {
  const timeline = features.timeline;
  if (z < 0) return timeline.first;
  if (timeline.loops === false && z > timeline.length) return timeline.last;
  return timeline.speedAt(timeAtZ(features, z));
}
// The song time at road position z (negative before the start, as if the road ran on at the song's first speed).
function songTimeAt(z) { return z < 0 ? z / features.timeline.first : timeAtZ(features, z); }

// Plan when and where the song starts, so that it is in step with the road at the moment the car is back to full speed. The car, at
// drive level l, takes DRIVE.ramp seconds to reach full speed and covers about  speed x ramp x (1 + l) / 2  of road doing it, so
// that is where it will be then; the song, played from `offset` for that many seconds, has to be at that place's time. That gives
// offset = (song time there) - ramp. (From rest, in the middle of a song, this is half a ramp before where the car stopped, so the
// song picks up where it left off, with no delay. At the start of the road it is before the song's beginning, so the song waits.)
function planAudio() {
  const ramp = DRIVE.ramp, steps = 20;
  let z = playerZ;
  for (let k = 0; k < steps; k++) z += roadSpeed(z) * (driveLevel + (1 - driveLevel) * ease((k + 0.5) / steps)) * ramp / steps;
  const start = songTimeAt(z) - ramp;
  audioPlan = { delay: Math.max(0, -start), offset: Math.max(0, start) };
}

// Where the user is on the road, as a time in the song.
function worldTime() { return Math.max(0, songTimeAt(playerZ)); } // (in the run-out before the start the song has not begun)

function ensureAudioContext() {
  if (!audioContext) {
    audioContext = new AudioContext();
    masterGain = audioContext.createGain();
    masterGain.gain.value = volume;
    masterGain.connect(audioContext.destination);
  }
  if (audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

function audioClock() {
  if(!audioBuffer || !audioContext) return 0;

  const elapsedAudio = sourceOffset + (audioContext.currentTime - sourceStartedAt);
  const duration = audioBuffer.duration;

  return ((elapsedAudio % duration) + duration) % duration;
}

// Start playing the file from `offset` seconds (replacing whatever was playing).
function startAudioAt(offset) {
  stopAudio();
  const ctx = ensureAudioContext();
  const node = ctx.createBufferSource();
  const gain = ctx.createGain();
  node.buffer = audioBuffer;
  node.loop = features.timeline.loops !== false; // only a road that loops has a song that does
  node.connect(gain);
  gain.connect(masterGain);
  const now = ctx.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(1, now + 0.03); // tiny fade-in so starting mid-sound doesn't click
  const start = THREE.MathUtils.clamp(offset, 0, Math.max(0, audioBuffer.duration - 0.05));
  node.start(0, start);
  node.onended = () => { if (source === node) { source = null; sourceGain = null; } };
  source = node;
  sourceGain = gain;
  sourceStartedAt = now;
  sourceOffset = start;
}

function stopAudio() {
  if (!source) return;
  const node = source, gain = sourceGain, now = audioContext.currentTime;
  source = null;
  sourceGain = null;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setTargetAtTime(0, now, 0.01);          // quick fade-out so stopping doesn't click
  node.onended = () => { node.disconnect(); gain.disconnect(); };
  node.stop(now + 0.06);
}

// Called every frame: keep the sound exactly where the user is, and silent whenever it shouldn't play.
function syncAudio(dt) {
  if (audioPlan) audioPlan.delay -= dt;
  const shouldPlay =
    soundOn &&
    audioBuffer &&
    playing &&
    !scrubbing &&
    !seeking &&
    !document.hidden;

  if (!shouldPlay) {
    stopAudio();
    if (audioPlan && audioPlan.delay <= 0) audioPlan = null; // (the moment passed while the sound could not play)
    return;
  }

  // The song has played out on a road with ends (it does not repeat there): stay silent, rather than start its last instant again.
  if (!source && features.timeline.loops === false && (arrivedAt !== null || worldTime() >= Math.min(features.duration, features.timeline.endTime) - 0.1)) return; // (the last sample is up to a sample interval before the file's end)

  if (!source) {
    if (audioPlan) {
      if (audioPlan.delay > 0) return;
      const { offset } = audioPlan;
      audioPlan = null;
      startAudioAt(offset);
    } else if (playerZ >= 0) startAudioAt(worldTime()); // (before the start of the road the song has not begun)
  }
}



function toggleSound() {
  if (!audioBuffer) {
    showCaption('Sound is disabled because no audio was submitted.');
    return;
  }
  soundOn = !soundOn;
  if (soundOn) {
    ensureAudioContext(); // created inside the click, which is what lets the browser allow audio
    if (isSilentAt(audioBuffer, worldTime(), SILENCE_WINDOW)) showCaption('This section is silent.');
  } else {
    stopAudio();
  }
  updateSoundButton();
}

soundButton.addEventListener('click', toggleSound);
updateSoundButton();
// A hidden tab stops animating, so stop the sound too; syncAudio restarts it at the right spot on return.
document.addEventListener('visibilitychange', () => { if (document.hidden) stopAudio(); });

/* ------------------------------ audio upload ------------------------------ */

function setLoading(text) {
  loading.textContent = text;
  loading.classList.remove('hidden');
}
const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

// What the library remembers about one piece of music (see Calibration.js).
const observation = (p, name) => ({ name, t: p.warmth, warmth: p.warmth, score: p.nightScore, m: p.moisture, spread: p.spread, peaks: p.peaks, level: p.level, activity: p.activity, mountain: p.biome === MOUNTAIN });

// Select several files at once to MEASURE them without building a world: their readings go into the library, and a table plus
// suggested cutoffs are printed to the console (run  reportBiomeLibrary()  to print them again at any time).
async function measureLibrary(files) {
  const keepLength = WORLD.length;
  try {
    for (let i = 0; i < files.length; i++) {
      setLoading(`Measuring ${i + 1} of ${files.length}: ${files[i].name}`);
      await nextFrame();
      try {
        const { features } = await analyzeAudioFile(files[i]);
        const shaped = prepareFeatures(features);
        setWorldLength(shaped.timeline.length);
        createBiomeMap({ features: shaped, seed: 1, calibration: null }).parts.forEach(p => calibration.record(observation(p, files[i].name)));
      } catch (err) { console.warn(`[calibration] skipped ${files[i].name}: ${err.message}`); }
    }
  } finally {
    setWorldLength(keepLength);
    loading.classList.add('hidden');
    loading.textContent = loadingDefaultText;
  }
  calibration.report(BIOME_CHOICE.activityDb);
}
window.reportBiomeLibrary = () => calibration.report(BIOME_CHOICE.activityDb);

async function handleAudioFile(file) {
  if (!file) return;
  setLoading('Analyzing audio…');
  try {
    const { features: newFeatures, audioBuffer: newBuffer } = await analyzeAudioFile(file); // slow part: decode + spectrum
    setLoading(loadingDefaultText);
    await nextFrame();                                  // let the overlay paint before the heavy build
    calibration.leaveOut(file.name); // (a file loaded again must not help to set its own cut points)
    try { buildWorld(newFeatures); } finally { calibration.leaveOut(null); }
    // Remember this file, so later files are placed among it (it did not influence its own biome).
    terrainInfo.biomeMap.parts.forEach(p => calibration.record(observation(p, file.name)));
    console.info(`[calibration] ${calibration.count()} file(s) remembered`);
    stopAudio();                                        // the new song replaces any sound that was playing
    audioBuffer = newBuffer;                            // only after the world built, so a failure keeps the old audio
    console.log('Audio timing:', {
      audioDuration: audioBuffer.duration,
      featureDuration: features.duration,
      timelineLength: features.timeline.length,
      initialWorldTime: worldTime(),
      initialSpeed: features.timeline.speedAt(worldTime())
    });
    updateSoundButton();                                // unlocks the toggle (it stays Off until the user turns it on)
    setAudioName(file.name);
  } catch (err) {
    console.error(err);                                 // the old world stays on screen
    setLoading(`Couldn't use that file: ${err.message}`);
    setTimeout(() => {
      loading.textContent = loadingDefaultText;
      loading.classList.add('hidden');
    }, 3500);
  }
}

if (audioDropBox) {
  const fileInput = audioDropBox.matches?.('input') ? audioDropBox : audioDropBox.querySelector?.('input');
  if (fileInput) fileInput.multiple = true; // several files at once are measured, not played
  // 'change' bubbles, so this works whether #audio-file is the file input itself or a wrapper around it.
  audioDropBox.addEventListener('change', event => {
    const input = event.target;
    const files = [...(input.files ?? [])];
    (files.length > 1 ? measureLibrary(files) : handleAudioFile(files[0])).finally(() => { input.value = ''; }); // lets the same file be picked again
  });
} else {
  console.warn('No element with id "new-audio" found: audio upload is disabled.');
}

/* ------------------- drop files or a folder to measure a library ------------------- */

// Drop audio files, or a folder, anywhere on the page. One file is played, as if chosen with the file input; several files, or a
// folder (such as iTunes' Music folder, with one folder per artist), are MEASURED: about one random track per artist folder, up
// to MEASURE_LIMIT of them, then the table and suggested cutoffs are printed to the console.
const AUDIO_FILE = /\.(mp3|m4a|aac|wav|flac|aif|aiff|ogg|opus)$/i;
const SKIPPED_FOLDERS = /^(audiobooks|podcasts|books|voice memos)$/i; // spoken word would bend the cutoffs
const MEASURE_LIMIT = 60;

const listEntries = reader => new Promise((resolve, reject) => {
  const all = [];
  const next = () => reader.readEntries(batch => { if (!batch.length) return resolve(all); all.push(...batch); next(); }, reject);
  next();
});
const audioIn = async entry => { // every audio file at or below this entry
  if (entry.isFile) return AUDIO_FILE.test(entry.name) ? [entry] : [];
  if (SKIPPED_FOLDERS.test(entry.name)) return [];
  const found = [];
  for (const child of await listEntries(entry.createReader())) found.push(...await audioIn(child));
  return found;
};
const fileOf = entry => new Promise((resolve, reject) => entry.file(resolve, reject));

async function filesFromDrop(entries) {
  const groups = []; // one per artist folder, or per loose file
  for (const entry of entries) {
    if (entry.isFile) { groups.push(await audioIn(entry)); continue; }
    const children = await listEntries(entry.createReader());
    if (children.some(c => c.isDirectory)) for (const child of children) groups.push(await audioIn(child)); // a folder of artist folders
    else groups.push(...(await audioIn(entry)).map(f => [f]));                                              // a folder of loose songs
  }
  const chosen = groups.filter(g => g.length).sort(() => Math.random() - 0.5).slice(0, MEASURE_LIMIT).map(g => g[Math.floor(Math.random() * g.length)]);
  return Promise.all(chosen.map(fileOf));
}

window.addEventListener('dragover', event => event.preventDefault()); // required for the page to accept a drop
window.addEventListener('drop', async event => {
  event.preventDefault();
  const entries = [...(event.dataTransfer?.items ?? [])].map(item => item.webkitGetAsEntry?.()).filter(Boolean); // read before any await
  const loose = [...(event.dataTransfer?.files ?? [])];
  try {
    const files = entries.length ? await filesFromDrop(entries) : loose.filter(f => AUDIO_FILE.test(f.name));
    if (files.length > 1) await measureLibrary(files);
    else if (files.length === 1) await handleAudioFile(files[0]);
    else {
      setLoading('No audio files found in what was dropped');
      setTimeout(() => { loading.textContent = loadingDefaultText; loading.classList.add('hidden'); }, 3000);
    }
  } catch (err) { console.error(err); }
});

/* ---------------------------- atmosphere & camera ---------------------------- */

// Fog, sky, sunlight and weather drift toward the biome just ahead of the car, and the badge names it.
function updateAtmosphere(dt) {
  // (A road with ends keeps the atmosphere of its last biome right to the end: the land beyond it is the looped land, but the sky is not.)
  const ahead = features.timeline.loops === false ? Math.min(playerZ + 12, features.timeline.length - 0.01) : playerZ + 12;
  const info = terrainInfo.biomeAt(playerX, ahead);
  const k = 1; // the atmosphere changes the instant the biome does: no easing anywhere
  nightSmooth += (terrainInfo.biomeMap.nightAt(ahead) - nightSmooth) * k;

  // Fog and sky take the biome's color, darkened to deep blue at night. (Whether it is day or night decides the sky; whether
  // the sun, moon or stars can be SEEN is a separate matter, below.)
  blendBiomeColor(info.weights, 'fog', fogRgb);
  backgroundTarget.setRGB(fogRgb[0], fogRgb[1], fogRgb[2]).lerp(deepSky, nightSmooth); // the sky: the day's color, fading to near-black blue at night
  for (let c = 0; c < 3; c++) fogRgb[c] *= 1 + (NIGHT.sky[c] - 1) * nightSmooth;
  fogTarget.setRGB(fogRgb[0], fogRgb[1], fogRgb[2]);
  scene.fog.color.lerp(fogTarget, k);
  scene.background.lerp(backgroundTarget, k);

  const wx = blendBiomeWeather(info.weights, weatherNow);
  wx.snow += info.weights[MOUNTAIN] * Math.max(0, 0.5 - info.T) * 1.6; // mountains snow only when the music is cold (none at or above 0.5)
  scene.fog.density += (BASE_FOG * wx.fog - scene.fog.density) * k;
  weather.update(dt, camera, wx);

  // Light: sunlight by day, dim moonlight by night, each from the direction of its body in the sky; weaker sky light at night.
  const dayStrength = BASE_SUN * wx.sun, moonStrength = BASE_SUN * NIGHT.moonLight * Math.min(1, wx.sun + 0.3);
  sun.intensity += (dayStrength * (1 - nightSmooth) + moonStrength * nightSmooth - sun.intensity) * k;
  lightTarget.copy(dayLight).lerp(moonLight, nightSmooth);
  sun.color.lerp(lightTarget, k);
  hemisphere.intensity += (BASE_AMBIENT * wx.ambient * (1 - nightSmooth * (1 - NIGHT.ambient)) - hemisphere.intensity) * k;
  skyTarget.copy(daySky).lerp(nightSky, nightSmooth);
  groundTarget.copy(dayGround).lerp(nightGround, nightSmooth);
  hemisphere.color.lerp(skyTarget, k);
  hemisphere.groundColor.lerp(groundTarget, k);
  let dx = sunDirection.x + (moonDirection.x - sunDirection.x) * nightSmooth;
  let dy = sunDirection.y + (moonDirection.y - sunDirection.y) * nightSmooth;
  let dz = sunDirection.z + (moonDirection.z - sunDirection.z) * nightSmooth;
  const length = Math.hypot(dx, dy, dz);
  dx /= length; dy /= length; dz /= length;
  // The light comes from the sun's (or moon's) place in the sky, so shadows agree with it. Its shadow map follows the car, but only in whole
  // texels of the map: the map is a fixed grid in the world's own frame, so an object's shadow is always drawn from the same samples and does
  // not crawl or shimmer as the car moves (as it did when the map's centre slid smoothly with the car).
  lightDirection.set(dx, dy, dz);
  lightRight.crossVectors(UP, lightDirection).normalize();
  lightUp.crossVectors(lightDirection, lightRight);
  lightCentre.set(playerX, 0, playerZ);
  const texelX = (sun.shadow.camera.right - sun.shadow.camera.left) / sun.shadow.mapSize.x;
  const texelY = (sun.shadow.camera.top - sun.shadow.camera.bottom) / sun.shadow.mapSize.y;
  const snapX = Math.round(lightCentre.dot(lightRight) / texelX) * texelX - lightCentre.dot(lightRight);
  const snapY = Math.round(lightCentre.dot(lightUp) / texelY) * texelY - lightCentre.dot(lightUp);
  lightCentre.addScaledVector(lightRight, snapX).addScaledVector(lightUp, snapY);
  sun.target.position.copy(lightCentre);
  sun.position.copy(lightCentre).addScaledVector(lightDirection, 150);

  // How much of the sky can be seen: rain, snow and dust, thick fog and forest cover all hide it.
  const precipitation = Math.max(wx.rain, wx.snow * 0.8, wx.dust * 0.6);
  const foggy = THREE.MathUtils.clamp((wx.fog - 1.2) / 0.8, 0, 1);
  const clear = (1 - 0.92 * precipitation) * (1 - 0.7 * foggy);
  renderer.toneMappingExposure = 1.12 + (NIGHT.exposure - 1.12) * nightSmooth; // a little brighter at night so the road stays easy to see
  // The moon's dimming, in astronomical magnitudes: up to 3 mag in the heaviest precipitation. Fog doesn't dim it, and neither does
  // forest cover; only a tree or hill actually in the way hides it.
  // Haze does not hide the sun: whatever the fog, a little circle of clear sky is kept behind it (see Sky.js); only rain, snow and dust dim
  // that circle. The disk itself is still dimmed by fog, through `clear`.
  const sunClear = 1 - 0.92 * precipitation;
  sky.update(camera, { night: nightSmooth, clear, sunClear, skyColor: scene.background, moonExtinction: 3 * precipitation });
  window.skyDebug = () => ({ night: nightSmooth, precipitation, ...sky.moonState() });

  // The biome is large-scale, so it only changes at the handover between pieces of a compilation; the hysteresis just
  // keeps the label steady through that handover.
  if (shownBiome < 0 || (info.dominant !== shownBiome && info.weights[info.dominant] > info.weights[shownBiome] + 0.08)) shownBiome = info.dominant;
  setBadge('Biome:', BIOMES[shownBiome].name + (nightSmooth > 0.5 ? ' \u00b7 Night' : ''), biomeCss(shownBiome));
}


// The camera is a driver's eye: it rides the road exactly. Its position and base orientation are a pure function of the
// position along the road (no smoothing, so it can't lag or wander): always on the centerline, a constant height above
// the road surface, facing the direction of travel (its yaw follows the road's bends, its pitch the road's grade), and
// never rolling. The only thing added on top is the driver turning their head left and right (A/D or left/right arrows).
const EYE_HEIGHT = 2.4;
const LOOK_SPEED = 1.6;              // radians per second the view turns while a look key is held
const LOOK_LIMIT = Math.PI * 0.9;    // how far round the driver can look
let lookYaw = 0;                     // how far the view is turned from the road's direction (positive = right)
const roadPoint = {};
let cAngleX = 0;
let cAngleY = 0;
function updateCamera(dt) {
  const forward = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const turn = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  scrubbing = forward !== 0;
  if (forward !== 0) {
    playerZ = Math.max(-features.timeline.culStart, playerZ + forward * dt * 60);
    if (features.timeline.loops === false) playerZ = Math.min(playerZ, features.timeline.length + features.timeline.culEnd);
    if (arrivedAt !== null && playerZ < features.timeline.length + features.timeline.culEnd - 0.5) arrivedAt = null;
  }
  lookYaw = THREE.MathUtils.clamp(lookYaw + turn * dt * LOOK_SPEED, -LOOK_LIMIT, LOOK_LIMIT);

  const currChunk = chunkManager.update(playerZ);
  if(!currChunk) throw new Error('Current terrain chunk is missing');
  terrainInfo = currChunk.terrain;
  const road = terrainInfo.roadProfile.surfaceAt(playerZ, roadPoint);
  playerX = road.x;
  jumpVelocity -= 22 * dt;
  jumpHeight = Math.max(0, jumpHeight + jumpVelocity * dt);
  if (jumpHeight === 0) jumpVelocity = 0;
  vehicle.position.set(road.x, road.y + jumpHeight, road.z);
  vehicle.rotation.set(-Math.asin(THREE.MathUtils.clamp(road.ty, -1, 1)), Math.atan2(road.tx, road.tz), 0);
  vehicle.visible = thirdPerson;
  const sensitivity = 0.5;
  const maxPitch = Math.PI / 2 - 0.01;
  cAngleY -= mdX * sensitivity * dt;
  cAngleX -= mdY * sensitivity * dt;
  cAngleX = Math.max(-maxPitch, Math.min(maxPitch, cAngleX));
  mdX = 0;
  mdY = 0;
  if (thirdPerson) {
    // The camera orbits the car. Reset (C) is the original side view: 34 to the side and 13 up, looking at the car. The look keys and
    // dragging turn the view exactly as in the driver's seat (A/left looks left, dragging down looks down), only the camera swings round the car.
    if (camera.fov !== 55) {
      camera.fov = 55;
      camera.updateProjectionMatrix();
    }
    const aim = new THREE.Vector3(road.x, road.y + 1.4 + jumpHeight, road.z);
    const heading = Math.PI / 2 - lookYaw + cAngleY;                       // the view's direction, from the side (+x) by default
    const pitch = THREE.MathUtils.clamp(-Math.atan2(13 - 1.4, 34) + cAngleX, -maxPitch, maxPitch);
    const distance = Math.hypot(34, 13 - 1.4);
    camera.position.set(
      aim.x - Math.sin(heading) * Math.cos(pitch) * distance,
      aim.y - Math.sin(pitch) * distance,
      aim.z - Math.cos(heading) * Math.cos(pitch) * distance,
    );
    const ground = terrainInfo?.getHeight?.(camera.position.x, camera.position.z);
    if (Number.isFinite(ground)) camera.position.y = Math.max(camera.position.y, ground + 1.2); // never below the ground
    camera.lookAt(aim);
    return;
  }
  if (camera.fov !== 65) {
    camera.fov = 65;
    camera.updateProjectionMatrix();
  }
  camera.position.set(road.x, road.y + EYE_HEIGHT + jumpHeight, road.z);
  if(Math.random() < 0.005) {
    console.log("Camera: ", {playerZ, postion:camera.position.toArray(), roadHeight: road.y, chunkIndex: chunkManager.getChunkAt(playerZ)?.index});
  }
  // Heading is the road's, turned by the driver's head; the road's grade tilts the view less the further they look to the side.
  const heading = Math.atan2(road.tx, road.tz) - lookYaw;
  const pitch = Math.asin(road.ty) * Math.cos(lookYaw);
  camera.lookAt(
    road.x + Math.sin(heading) * Math.cos(pitch),
    road.y + EYE_HEIGHT + jumpHeight + Math.sin(pitch),
    road.z + Math.cos(heading) * Math.cos(pitch),
  );
  camera.rotateY(cAngleY);
  camera.rotateX(cAngleX);
}

// Back to the start of the road, at rest.
function restartJourney() {
  loopCount = 0; lapSeen = 0;
  playerZ = -features.timeline.culStart;
  driveLevel = 0;
  driveTo = null;
  playerX = roadCenterX(playerZ, features, seed);
  jumpHeight = 0;
  jumpVelocity = 0; // (the camera's orientation is kept: the journey starting again does not reset where the person is looking)
  arrivedAt = null;
  stopAudio();
  planAudio(); // (the song starts again as the car leaves the cul-de-sac)
}

// The playback bar, in the same box as the song's time: click anywhere along it, or drag the playhead, to move to that point of the song
// (in the lap the car is in, when the song loops). The sound stays silent while the playhead is held and starts from the new place when it is let go.
const seekBar = document.createElement('input');
seekBar.type = 'range';
seekBar.min = '0';
seekBar.step = '0.05';
seekBar.value = '0';
seekBar.setAttribute('aria-label', 'Song position');
seekBar.style.cssText = 'display:block;width:100%;margin:8px 0 0;accent-color:#c2f0d2;cursor:pointer';
const loopLabel = document.createElement('span');
loopLabel.className = 'stat-label';
loopLabel.style.cssText = 'margin:6px 0 0;display:none';
timeLabel.parentElement.append(seekBar, loopLabel);
function seekTo(t) {
  const timeline = features.timeline;
  const lap = timeline.loops === false ? 0 : Math.max(0, Math.floor(playerZ / timeline.length));
  playerZ = lap * timeline.length + timeline.zAt(THREE.MathUtils.clamp(t, 0, timeline.endTime));
  arrivedAt = null;
  stopAudio();
  audioPlan = playing ? { delay: 0, offset: THREE.MathUtils.clamp(t, 0, timeline.endTime) } : null;
}
seekBar.addEventListener('pointerdown', () => { seeking = true; });
seekBar.addEventListener('input', () => { seeking = true; seekTo(Number(seekBar.value)); });
const endSeek = () => { if (seeking) { seeking = false; if (playing) seekTo(Number(seekBar.value)); } };
seekBar.addEventListener('change', endSeek);
window.addEventListener('pointerup', endSeek);

// The "at song end" button: cycles what happens when the song ends. It changes the road itself (ends or no ends), so the world is rebuilt.
const endModeButton = document.querySelector('#end-mode') ?? (() => {
  const b = document.createElement('button');
  b.id = 'end-mode';
  b.type = 'button';
  b.className = 'secondary';
  viewButton.insertAdjacentElement('afterend', b);
  return b;
})();
const fadeOverlay = document.createElement('div');
fadeOverlay.style.cssText = `position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:50;transition:opacity ${FADE_TIME}s ease`;
document.body.appendChild(fadeOverlay);
function updateEndModeButton() {
  const at = END_MODES.findIndex(mode => mode.id === endMode);
  const hint = document.createElement('small');
  hint.textContent = ` (click for ${END_MODES[(at + 1) % END_MODES.length].label})`;
  hint.style.cssText = 'font-size:0.8em;opacity:0.55;font-weight:400';
  endModeButton.textContent = `At song end: ${END_MODES[at].label}`;
  endModeButton.append(hint);
}
endModeButton.addEventListener('click', () => {
  const next = END_MODES[(END_MODES.findIndex(mode => mode.id === endMode) + 1) % END_MODES.length];
  const timeline = features.timeline;
  const nowLooping = next.id === 'extend';
  endMode = next.id;
  updateEndModeButton();
  console.info(`[end-mode] ${endMode}: road ${nowLooping ? 'continues past the song' : 'ends in a cul-de-sac'} (timeline.loops was ${timeline.loops}, car at ${playerZ.toFixed(1)} of ${timeline.length.toFixed(1)})`);
  fadeOverlay.style.opacity = '0';
  if (source) source.loop = nowLooping;
  applyRoadEnds();
});

// The road has ends in 'restart' and 'stop', and none in 'extend'. This makes the world match the mode (it runs on every mode change, and
// every frame as a check, so the road can never disagree with what the button says).
// 'restart' and 'stop' differ only in what the car does at the end, so nothing is rebuilt between them. Between them and
// 'extend' only the end of the road differs (nothing behind the last stretch of the song does), so only the chunks there are made again.
function applyRoadEnds() {
  const timeline = features.timeline, nowLooping = endMode === 'extend';
  if ((timeline.loops !== false) === nowLooping) return;
  console.info(`[end-mode] road set to match "${endMode}" (timeline.loops was ${timeline.loops})`);
  const beyond = timeline.length - END_REBUILD;
  if (!nowLooping && (loopCount > 0 || playerZ > timeline.length + timeline.culEnd)) {
    // The song has already looped (or the car is past where an end could be), so there is no way for it to end where the car is: start over.
    timeline.loops = false;
    chunkManager.clear();
    restartJourney();
    showCaption('The song is past its end, so the journey restarts.');
  } else {
    timeline.loops = nowLooping;
    loopCount = 0;
    lapSeen = Math.max(0, Math.floor(playerZ / timeline.length)); // (a car already past the song's end has not looped in this mode)
    chunkManager.invalidateBeyond(beyond);
    if (nowLooping && arrivedAt !== null) { arrivedAt = null; planAudio(); } // a car waiting at the end drives on
    showCaption(nowLooping ? 'The terrain will extend past the end of the song.' : 'The road will end in a cul-de-sac.');
  }
}
updateEndModeButton();

function togglePlaying() {
  playing = !playing;
  playButton.textContent = playing ? 'Pause journey' : 'Resume journey';
  if (playing) planAudio();                // the song resumes, timed to be in step as the car is back to full speed
  else { stopAudio(); audioPlan = null; }  // the sound stops at once; the car slows to rest over the next DRIVE.ramp seconds
}
playButton.addEventListener('click', togglePlaying);
jumpButton.addEventListener('click', jump);
// The legend words follow the current view: C is 'Recenter view' in the driver's seat but 'Reset Camera' in 3rd person, and the look keys
// are 'Look Around' in both (the page's 'Look in driver view' is no longer true: the 3rd-person view turns the same way).
const legendWords = new WeakMap();
let legendMissing = false;
const LEGEND_RULES = [
  { find: /re-?cent(er|re)( view)?|reset camera/i, wording: () => (thirdPerson ? 'Reset Camera' : null) },
  { find: /\blook( in driver view| around)?\b/i,     wording: () => 'Look Around' }, // (the look keys work the same in both views now)
];
function updateCameraLegend() {
  let found = false;
  const walk = node => {
    if (node.nodeType === 3) {
      if (!legendWords.has(node) && LEGEND_RULES.some(rule => rule.find.test(node.nodeValue))) legendWords.set(node, node.nodeValue);
      const original = legendWords.get(node);
      if (original !== undefined) {
        found = true;
        node.nodeValue = LEGEND_RULES.reduce((text, rule) => text.replace(rule.find, rule.wording() ?? '$&'), original);
      }
    } else node.childNodes?.forEach(walk);
  };
  document.querySelectorAll('#help').forEach(walk);
  if (!found && !legendMissing) { legendMissing = true; console.warn("[legend] no 'Recenter view' or 'Look' text found to relabel"); }
}
function setSideView(enabled) {
  thirdPerson = enabled;
  viewButton.textContent = thirdPerson ? 'View: 3rd person' : 'View: Driver';
  updateCameraLegend();
  lookYaw = 0;
  cAngleX = 0;
  cAngleY = 0;
  mdX = 0;
  mdY = 0;
}
viewButton.addEventListener('click', () => setSideView(!thirdPerson));
viewButton.textContent = thirdPerson ? 'View: 3rd person' : 'View: Driver';
updateCameraLegend();
// The legend says what P does (added to the end of the page's legend, in the same style as its other entries).
const legendBox = document.querySelector('#help');
if (legendBox && legendBox.appendChild) {
  const pauseHint = document.createElement('span');
  pauseHint.append(' \u00b7 Pause/Resume: ');
  const pauseKey = document.createElement('b');
  pauseKey.textContent = 'P';
  pauseHint.append(pauseKey);
  legendBox.appendChild(pauseHint);
}
window.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  if (key === ' ' && !event.repeat) jump();
  keys.add(key);
  if (key === 'r') restartJourney();
  if (key === 'p' && !event.repeat) togglePlaying();
  if (key === 'c') {
    lookYaw = 0; // recenter the view along the road
    cAngleX = 0;
    cAngleY = 0;
  }
  if (key === 'v') setSideView(!thirdPerson);
});
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let isDragging = false;
let previousMousePosition = {x:0, y:0};
let mdX = 0;
let mdY = 0;

renderer.domElement.addEventListener('mousedown', (e) => {
  isDragging = true;
  previousMousePosition = {x: e.clientX, y: e.clientY};
});
window.addEventListener('mousemove', (e) => {
  if(!isDragging) return;

  mdX += e.clientX - previousMousePosition.x;
  mdY += e.clientY - previousMousePosition.y;

  previousMousePosition = {x: e.clientX, y: e.clientY};
});

window.addEventListener('mouseup', () => {
  isDragging = false;
})

const BRAKE_DECEL = 1.2; // units/s^2: slowing faster than this lights the brake lights

// The car's motion: its speed is the song's speed at its place, times the drive level (see driveLevel).
function updateDrive(dt) {
  applyRoadEnds();
  const timeline = features.timeline;
  const atEnd = timeline.loops === false && playerZ >= timeline.length; // (a road with ends: the car stops once it is past the song)
  const target = playing && !atEnd ? 1 : 0;
  if (target !== driveTo) { driveTo = target; driveFrom = driveLevel; driveClock = 0; }
  driveClock += dt;
  driveLevel = driveFrom + (driveTo - driveFrom) * ease(driveClock / DRIVE.ramp);
  if (arrivedAt === null) playerZ += dt * roadSpeed(playerZ) * driveLevel;
  if (timeline.loops === false) {
    playerZ = Math.min(playerZ, timeline.length + timeline.culEnd);
    if (arrivedAt === null && atEnd && playing && driveLevel === 0) { playerZ = timeline.length + timeline.culEnd; arrivedAt = elapsed; console.info(`[end-mode] ${endMode}: car stopped in the end cul-de-sac`); } // at rest in the cul-de-sac's center
    if (arrivedAt !== null && endMode === 'restart') {
      const waited = elapsed - arrivedAt;
      if (waited > RESTART_HOLD) fadeOverlay.style.opacity = '1';
      if (waited > RESTART_HOLD + FADE_TIME + 0.05) { restartJourney(); fadeOverlay.style.opacity = '0'; }
    }
  }
  if (timeline.loops === false) loopCount = 0;
  else {
    const lap = Math.max(0, Math.floor(playerZ / timeline.length));
    if (lap !== lapSeen) loopCount = Math.max(0, loopCount + lap - lapSeen); // rewinding back past a loop point counts it back down
    lapSeen = lap;
  }
  const speed = arrivedAt === null ? roadSpeed(playerZ) * driveLevel : 0;
  if (dt > 0) brakeAccel += ((speedNow - speed) / dt - brakeAccel) * Math.min(1, dt * 8);
  speedNow = speed;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (playing) elapsed += dt;
  updateDrive(dt);
  if (playing) {
    console.log('Playback state:', {
      playing,
      scrubbing,
      soundOn,
      documentHidden: document.hidden,
      playerZ,
      worldTime: worldTime(),
      audioContextState: audioContext?.state,
      audioSourceActive: !!source
    });
  }
  chunkManager?.update(playerZ);

  if (Math.random() < 0.005 && features?.timeline) {
    const length = features.timeline.length;
    const localZ = ((playerZ % length) + length) % length;

    console.log('Timeline debug:', {
      playerZ,
      timelineLength: length,
      localZ,
      worldTime: worldTime(),
      directTime: features.timeline.timeAt(localZ),
      featureDuration: features.duration,
      audioDuration: audioBuffer?.duration
    });
  }

  updateCamera(dt);
  // Brake lights: on while the car is slowing down (by more than the song's own tempo changes would) and while it is at rest.
  const braking = speedNow < 0.3 || brakeAccel > BRAKE_DECEL;
  brakeShown += ((braking ? 1 : 0) - brakeShown) * Math.min(1, dt * 14);
  tailLightMaterial.emissive.copy(BRAKE_OFF).lerp(BRAKE_ON, brakeShown);
  tailLightMaterial.emissiveIntensity = 1 + 2.2 * brakeShown;
  updateAtmosphere(dt);
  syncAudio(dt);
  const time = worldTime();
  const current = sampleAudioFeatures(features, time);
  const shown = features.timeline.loops === false ? Math.min(time, features.duration) : time % features.duration; // (a song that ends stays at its end, not back at 0)
  timeLabel.textContent = `${formatTime(shown)} / ${formatTime(features.duration)}`;
  seekBar.max = String(features.duration);
  if (!seeking) seekBar.value = String(shown);
  loopLabel.style.display = endMode === 'extend' && loopCount > 0 ? 'block' : 'none';
  loopLabel.textContent = `Loops ${loopCount}`;
  energyLabel.textContent = current.energy.toFixed(2);
  renderer.render(scene, camera);
}
function formatTime(seconds) {
  const s = Math.floor(seconds);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

buildWorld();
playerX = roadCenterX(playerZ, features, seed);
updateCamera(1);
animate();
