import * as THREE from 'three';

/**
 * The sun, the moon and the stars.
 *
 * They are fixed in the world relative to the starting point: their directions are measured from the start of the road,
 * facing down it. They are also so far away that driving never brings you closer, so the sky group follows the camera's
 * POSITION but never its ROTATION. They don't slide across the screen with the camera; they turn with the terrain, so a
 * bend in the road swings the sun across the view exactly as it swings the landscape.
 *
 * Day has the sun, night the moon and stars. Weather, fog and forest cover can hide them (`clear`, 0..1), but whether the
 * sky looks like day or night never depends on whether they can be seen (that is set by the caller from day/night alone).
 */
export const SKY = {
  radius: 1100,                                    // inside the camera's far plane, beyond all terrain that can occlude it
  sun: { azimuth: 40, elevation: 40, size: 15.6 }, // degrees; azimuth is positive to the right of the road's starting direction
  moon: { azimuth: -35, elevation: 42, size: 15.6 },
  stars: { count: 1600, minElevation: 8 },
};

// Direction (unit vector) of a point at the given azimuth and elevation, in world coordinates (the road starts out along +z, left is +x).
export function skyDirection(azimuthDeg, elevationDeg) {
  const a = (azimuthDeg * Math.PI) / 180, e = (elevationDeg * Math.PI) / 180;
  return { x: -Math.sin(a) * Math.cos(e), y: Math.sin(e), z: Math.cos(a) * Math.cos(e) };
}

// A radial gradient texture from [position 0..1, css color] stops (null where there is no canvas to draw it on).
function radialTexture(stops) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  if (!g) return null;
  const gradient = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([at, color]) => gradient.addColorStop(at, color));
  g.fillStyle = gradient;
  g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

export function createSky(scene) {
  const group = new THREE.Group();
  const body = (spec, color, toneMapped = true) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(spec.size, 24, 16), new THREE.MeshBasicMaterial({ color, fog: false, transparent: true, toneMapped }));
    const d = skyDirection(spec.azimuth, spec.elevation);
    mesh.position.set(d.x * SKY.radius, d.y * SKY.radius, d.z * SKY.radius);
    group.add(mesh);
    return mesh;
  };
  const moonBase = new THREE.Color(0xe8eefc);
  const moon = body(SKY.moon, moonBase, false); // untouched by tone mapping and exposure, so its base color never changes

  // The sun as an ordinary photo shows it: a flat, nearly white disk (a hint of yellow, no detail) with a soft, bright bloom just outside
  // its edge. GLOW is how far the bloom reaches beyond the disk, as a share of the disk's diameter.
  const GLOW = 0.65;
  const DISK = 1 / (1 + 2 * GLOW); // the disk's radius as a share of the sprite's
  const along = f => DISK + (1 - DISK) * f; // a point f of the way from the disk's edge to the bloom's end
  const sunMap = radialTexture([
    [0, 'rgba(255,255,255,1)'], [DISK - 0.01, 'rgba(255,255,255,1)'], [DISK + 0.01, 'rgba(255,255,255,0.9)'],
    [along(0.3), 'rgba(255,255,255,0.6)'], [along(0.65), 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)'],
  ]);
  const disk = sunMap && new THREE.Sprite(new THREE.SpriteMaterial({ map: sunMap, color: 0xfff8de, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  if (disk) {
    const d = skyDirection(SKY.sun.azimuth, SKY.sun.elevation), size = (SKY.sun.size / DISK) * 2;
    disk.position.set(d.x * SKY.radius, d.y * SKY.radius, d.z * SKY.radius);
    disk.scale.set(size, size, 1);
    group.add(disk);
  }

  // A little circle of clear sky behind the sun: wherever the haze (the sky is the fog's color) would wash the disk out, this patch of bluer,
  // deeper sky is laid over it, with only a thin soft edge, and exactly as wide as the disk (not its glow). Its color is the day's haze color pulled toward clear blue each frame.
  const SUN_COLOR = new THREE.Color(0xfff8de), CLEAR_BLUE = new THREE.Color(0x4f9ae6), clearColor = new THREE.Color();
  const clearingMap = radialTexture([
    [0, 'rgba(255,255,255,0.95)'], [0.85, 'rgba(255,255,255,0.95)'], [1, 'rgba(255,255,255,0)'],
  ]);
  const clearing = clearingMap && new THREE.Sprite(new THREE.SpriteMaterial({ map: clearingMap, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  if (clearing) {
    const d = skyDirection(SKY.sun.azimuth, SKY.sun.elevation), size = SKY.sun.size * 2; // the circle is the disk's own size, not the glow around it
    clearing.position.set(d.x * SKY.radius, d.y * SKY.radius, d.z * SKY.radius);
    clearing.scale.set(size, size, 1);
    clearing.renderOrder = 1; // under the disk
    group.add(clearing);
  }
  if (disk) disk.renderOrder = 2;

  // Stars: the same ones every time, spread evenly over the part of the sky above the horizon haze.
  let state = 20241031;
  const random = () => { state = (1664525 * state + 1013904223) >>> 0; return state / 4294967296; };
  const positions = new Float32Array(SKY.stars.count * 3), colors = new Float32Array(SKY.stars.count * 3);
  const lowest = Math.sin((SKY.stars.minElevation * Math.PI) / 180);
  for (let i = 0; i < SKY.stars.count; i++) {
    const y = lowest + (1 - lowest) * random(), ring = Math.sqrt(1 - y * y), phi = random() * Math.PI * 2;
    positions.set([ring * Math.cos(phi) * SKY.radius, y * SKY.radius, ring * Math.sin(phi) * SKY.radius], i * 3);
    const b = 0.3 + 0.4 * random(), tint = 0.9 + 0.2 * random(); // no star is as bright as the moon
    colors.set([b, b, b * tint], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const stars = new THREE.Points(geometry, new THREE.PointsMaterial({
    size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false,
  }));
  stars.frustumCulled = false;
  group.add(stars);
  scene.add(group);

  let lastLevel = 1;
  const show = (object, opacity) => { object.visible = opacity > 0.02; object.material.opacity = opacity; };
  return {
    group,
    moonState: () => ({ level: lastLevel, color: moon.material.color.getHexString(), visible: moon.visible }), // for debugging: run skyDebug() in the console
    // night: 0 = day .. 1 = night (fractional only while one piece of a compilation hands over to the next).
    // clear: how much of the sky can be seen (weather and fog lower it). moonExtinction: how many magnitudes particles dim the moon by;
    update(camera, { night, clear, sunClear = clear, skyColor = null, moonExtinction = 0 }) {
      group.position.copy(camera.position); // follow the camera's position only; never its rotation
      // The sun is never made see-through: it is always fully opaque by day. Fog, cloud and rain hide it by adding haze, that is by blending its
      // color toward the sky's (so at full haze it is exactly the sky's color and can't be told apart), never by lowering its opacity.
      if (disk) {
        show(disk, 1 - night);
        disk.material.color.copy(SUN_COLOR);
        if (skyColor) disk.material.color.lerp(skyColor, 1 - clear);
      }
      if (clearing) {
        show(clearing, 1 - night); // the clear patch is not dimmed by fog: it is what lifts the haze off the sun
        if (skyColor) clearing.material.color.copy(clearColor.copy(skyColor).lerp(CLEAR_BLUE, 0.6)).lerp(skyColor, 1 - sunClear);
      }
      // The moon's brightness is dimmed the way astronomers measure it: extinction in magnitudes. The light is scaled, never
      // blended with the sky, so particles change how bright the moon is and never what color it is. A screen can't show true
      // flux ratios (the moon is some 10 magnitudes brighter than any star, and must stay so), so on-screen brightness follows
      // flux ^ DISPLAY_GAMMA, the usual perceptual compression. Fog doesn't dim it at all.
      const DISPLAY_GAMMA = 0.2;
      // Nothing hides the moon but real geometry: a tree or hill in front of it blocks it through the depth buffer.
      const level = night * Math.pow(10, -0.4 * moonExtinction * DISPLAY_GAMMA);
      lastLevel = level;
      moon.visible = level > 0.002;
      moon.material.opacity = 1;
      moon.material.color.copy(moonBase).multiplyScalar(level);
      show(stars, night * clear);
    },
  };
}
