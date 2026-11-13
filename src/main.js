import * as THREE from 'three';
import { makeFakeAudioFeatures, sampleAudioFeatures, analyzeAudioFile, isSilentAt } from './audioData.js';
import { createTerrain } from './TerrainGenerator.js';
import { createRoad, roadCenterX, setWorldLength, WORLD } from './RoadGenerator.js';
import { createScenery } from './PropGenerator.js';
import { BIOMES, MOUNTAIN, blendBiomeColor, blendBiomeWeather, biomeCss } from './BiomeGenerator.js';
import { createWeather } from './Weather.js';
import { prepareFeatures } from './FeatureShaper.js';
import { TerrainChunkManager } from './TerrainChunkManager.js'; 
import { timeAtZ } from './Timeline.js';
import './style.css';

const app = document.querySelector('#app');
const loading = document.querySelector('#loading');
const timeLabel = document.querySelector('#time');
const energyLabel = document.querySelector('#energy');
const playButton = document.querySelector('#play-pause');
const audioDropBox = document.querySelector('#audio-file');
const volumeSlider = document.querySelector('#volume-slider');
const volumeValue = document.querySelector('#volume-value');
const toggleUIButton = document.querySelector('#toggle-ui');
const showUIButton = document.querySelector('#show-ui');
const loadingDefaultText = loading.textContent;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8d5d9);
scene.fog = new THREE.FogExp2(0xb8d5d9, 0.0027);
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 1200);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
app.prepend(renderer.domElement);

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

// A visible sun disk helps the scene feel less like a bare technical demo.
const sunDisk = new THREE.Mesh(new THREE.SphereGeometry(8, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffedc2 }));
sunDisk.position.set(95, 95, 500);
scene.add(sunDisk);

const weather = createWeather(scene);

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
let playerZ = 3;
let playerX = 0;
let shownBiome = -1;  // the biome named in the badge (it only changes once another clearly takes over)
let chunkManager = null;
const BASE_FOG = 0.0027, BASE_SUN = 3.0, BASE_AMBIENT = 2.0;
const weatherNow = {};
const keys = new Set();
const clock = new THREE.Clock();
const fogTarget = new THREE.Color();
const fogRgb = [0, 0, 0];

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
    const worldFeatures = prepareFeatures(newFeatures);      // adds the timeline; shapes real audio's terrain
    setWorldLength(worldFeatures.timeline.length);           // the road is as long as the song takes to drive
    nextManager = new TerrainChunkManager({ features: worldFeatures, seed });
    const startingChunk = nextManager.update(3);

    if(!startingChunk) {
      throw new Error('failed to create initial terrain');
    }

    clearWorld();

    features = worldFeatures;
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
    playerZ = 3;
    playerX = roadCenterX(playerZ, features, seed);
    elapsed = 0;
    shownBiome = -1;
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

// Where the user is on the road, as a time in the song.
function worldTime() { return timeAtZ(features, playerZ); }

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
  node.loop = true; //allows for audio looping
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
// function syncAudio() {
//   const t = worldTime();
//   const shouldPlay = soundOn && audioBuffer && playing && !scrubbing && !document.hidden;
//   if (!shouldPlay) { stopAudio(); return; }
//   if (!source) { startAudioAt(t); return;}

//   const duration = audioBuffer.duration;
//   const diff = Math.abs(audioClock() - t);
//   const drift = Math.min(diff, Math.abs(duration - diff));

//   if (drift > DRIFT_LIMIT) startAudioAt(t);

//   if (source && Math.random() < 0.005) {
//     console.log('Audio sync status:', {
//       worldTime: worldTime(),
//       audioTime: audioClock(),
//       playerZ,
//       contextState: audioContext.state
//     });
//   }
// }


function syncAudio() {
  const shouldPlay =
    soundOn &&
    audioBuffer &&
    playing &&
    !scrubbing &&
    !document.hidden;

  if (!shouldPlay) {
    stopAudio();
    return;
  }

  if (!source) {
    startAudioAt(worldTime());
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

async function handleAudioFile(file) {
  if (!file) return;
  setLoading('Analyzing audio…');
  try {
    const { features: newFeatures, audioBuffer: newBuffer } = await analyzeAudioFile(file); // slow part: decode + spectrum
    setLoading(loadingDefaultText);
    await nextFrame();                                  // let the overlay paint before the heavy build
    buildWorld(newFeatures);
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
  // 'change' bubbles, so this works whether #audio-file is the file input itself or a wrapper around it.
  audioDropBox.addEventListener('change', event => {
    const input = event.target;
    handleAudioFile(input.files?.[0]).finally(() => { input.value = ''; }); // lets the same file be picked again
  });
} else {
  console.warn('No element with id "new-audio" found: audio upload is disabled.');
}

/* ---------------------------- atmosphere & camera ---------------------------- */

// Fog, sky, sunlight and weather drift toward the biome just ahead of the car, and the badge names it.
function updateAtmosphere(dt) {
  const info = terrainInfo.biomeAt(playerX, playerZ + 12);
  blendBiomeColor(info.weights, 'fog', fogRgb);
  fogTarget.setRGB(fogRgb[0], fogRgb[1], fogRgb[2]);
  const k = 1 - Math.exp(-dt * 1.5);
  scene.fog.color.lerp(fogTarget, k);
  scene.background.lerp(fogTarget, k);

  const wx = blendBiomeWeather(info.weights, weatherNow);
  wx.snow += info.weights[MOUNTAIN] * Math.max(0, 0.5 - info.T) * 1.6; // mountains snow only when the music is cold (none at or above 0.5)
  scene.fog.density += (BASE_FOG * wx.fog - scene.fog.density) * k;
  sun.intensity += (BASE_SUN * wx.sun - sun.intensity) * k;
  hemisphere.intensity += (BASE_AMBIENT * wx.ambient - hemisphere.intensity) * k; // a dense canopy blocks the sky light too
  weather.update(dt, camera, wx);

  // The biome is large-scale, so it only changes at the handover between pieces of a compilation; the hysteresis just
  // keeps the label steady through that handover.
  if (shownBiome < 0 || (info.dominant !== shownBiome && info.weights[info.dominant] > info.weights[shownBiome] + 0.08)) shownBiome = info.dominant;
  setBadge('Biome:', BIOMES[shownBiome].name, biomeCss(shownBiome));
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
  if (forward !== 0) playerZ = Math.max(2, playerZ + forward * dt * 60);
  lookYaw = THREE.MathUtils.clamp(lookYaw + turn * dt * LOOK_SPEED, -LOOK_LIMIT, LOOK_LIMIT);

  const currChunk = chunkManager.update(playerZ);
  if(!currChunk) throw new Error('Current terrain chunk is missing');
  terrainInfo = currChunk.terrain;
  const road = terrainInfo.roadProfile.surfaceAt(playerZ, roadPoint);
  playerX = road.x;
  camera.position.set(road.x, road.y + EYE_HEIGHT, road.z);
  if(Math.random() < 0.005) {
    console.log("Camera: ", {playerZ, postion:camera.position.toArray(), roadHeight: road.y, chunkIndex: chunkManager.getChunkAt(playerZ)?.index});
  }
  // Heading is the road's, turned by the driver's head; the road's grade tilts the view less the further they look to the side.
  const heading = Math.atan2(road.tx, road.tz) - lookYaw;
  const pitch = Math.asin(road.ty) * Math.cos(lookYaw);
  const sensitivity = 0.5;
  cAngleY -= mdX * sensitivity * dt;
  cAngleX -= mdY * sensitivity * dt;

  const maxPitch = Math.PI / 2 - 0.01;
  cAngleX = Math.max(-maxPitch, Math.min(maxPitch, cAngleX));

  mdX = 0;
  mdY = 0;
  camera.lookAt(
    road.x + Math.sin(heading) * Math.cos(pitch),
    road.y + EYE_HEIGHT + Math.sin(pitch),
    road.z + Math.cos(heading) * Math.cos(pitch),
  );
  camera.rotateY(cAngleY);
  camera.rotateX(cAngleX);
}

playButton.addEventListener('click', () => {
  playing = !playing;
  playButton.textContent = playing ? 'Pause journey' : 'Resume journey';
});
window.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) event.preventDefault();
  keys.add(key);
  if (key === 'r') {
    playerZ = 3;
    playerX = roadCenterX(playerZ, features, seed);
    lookYaw = 0;
    cAngleX = 0;
    cAngleY = 0;
    stopAudio();
    if (playing && soundOn && audioBuffer) startAudioAt(0);
  }
  if (key === 'c') {
    lookYaw = 0; // recenter the view along the road
    cAngleX = 0;
    cAngleY = 0;
  }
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

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (playing) {
    elapsed += dt;
    // The drive runs in real time, at a speed set by the song's tempo (see Timeline.js), so the world and the sound
    // stay together.
    playerZ += dt * features.timeline.speedAt(worldTime());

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
  updateAtmosphere(dt);
  syncAudio();
  sun.position.set(playerX - 70, 120, playerZ + 40);
  sun.target.position.set(playerX, 0, playerZ);
  sunDisk.position.set(playerX + 95, 95, playerZ + 500);
  const time = worldTime();
  const current = sampleAudioFeatures(features, time);
  timeLabel.textContent = `${formatTime(time % features.duration)} / ${formatTime(features.duration)}`;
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
