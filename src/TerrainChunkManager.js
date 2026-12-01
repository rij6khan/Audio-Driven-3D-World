import * as THREE from 'three';

import { createTerrain } from './TerrainGenerator.js';
import { createRoad } from './RoadGenerator.js';
import { createScenery } from './PropGenerator.js';
import { createBiomeMap } from './BiomeGenerator.js';
import { loopingView } from './Timeline.js';

const CHUNK_LENGTH = 280;
// Chunks are made this far ahead: 4 x 280 = 1120+ units, past where even the thinnest fog (0.0022) has hidden everything (about 1000), so no chunk's
// far edge is ever seen appearing. (The ground beyond curves below the horizon too: see Curvature.js.)
const CHUNKS_AHEAD = 4;
// Behind the car it is the same distance as ahead: whichever way the camera points (a look back, the 3rd-person view, a glance to the
// side), a chunk is only removed once it is further away than anything can be seen, so no terrain is ever seen to vanish.
const CHUNKS_BEHIND = 4;

function disposeGroup(group) {
  const geometries = new Set();
  const materials = new Set();

  group.traverse(obj => {
    if (obj.geometry) {
      geometries.add(obj.geometry);
    }

    if (obj.material) {
      const list = Array.isArray(obj.material)
        ? obj.material
        : [obj.material];

      list.forEach(material => materials.add(material));
    }
  });

  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
}

export class TerrainChunkManager {
  constructor({ features, seed, calibration = null }) {
    this.features = features;
    this.seed = seed;

    this.group = new THREE.Group();
    this.group.name = 'endless-world';

    this.chunks = new Map();

    // Analyze the biome once for the entire audio file.
    this.biomeMap = createBiomeMap({
      features: loopingView(features), // (the land is always that of a looping road: see createTerrain)
      seed,
      calibration
    });
  }

  createChunk(index) {
    const startZ = index * CHUNK_LENGTH;
    const endZ = startZ + CHUNK_LENGTH;

    const group = new THREE.Group();
    group.name = `world-chunk-${index}`;

    const terrain = createTerrain({
      features: this.features,
      seed: this.seed,
      startZ,
      endZ,
      biomeMap: this.biomeMap
    });
    const profile = terrain.roadProfile;

    const invalidY = Array.from(profile.ys)
      .filter(y => !Number.isFinite(y));

    console.log(`Chunk ${index} road profile:`, {
      n: profile.n,
      firstZ: profile.zs[0],
      lastZ: profile.zs[profile.n - 1],
      firstY: profile.ys[0],
      invalidYCount: invalidY.length,
      surfaceAt3: profile.surfaceAt(3, {}),
      surfaceAt50: profile.surfaceAt(50, {})
    });

    const geometry = terrain.mesh.geometry;
    const positions = geometry.attributes.position.array;

    let invalidCount = 0;

    for (let i = 0; i < positions.length; i++) {
      if (!Number.isFinite(positions[i])) {
        invalidCount++;
      }
  }

  geometry.computeBoundingBox();

  console.log(`Chunk ${index} terrain:`, {
    vertexCount: positions.length / 3,
    invalidCount,
    boundingBox: geometry.boundingBox,
    startZ,
    endZ
  });

    group.add(terrain.mesh);
    group.add(terrain.far); // the land carried on to the horizon

    if (terrain.water) {
      group.add(terrain.water);
    }

    // (A road with ends has none past its cul-de-sac, only the land.)
    const looping = this.features.timeline?.loops !== false;
    const roadEnd = looping ? Infinity : this.features.timeline.length + this.features.timeline.culEnd;
    if (startZ < roadEnd) {
      const road = createRoad({
        profile: terrain.roadProfile,
        startZ,
        endZ,
        endCap: !looping
      });

      group.add(road);
    }

    createScenery({
      scene: group,
      getTerrainHeight: terrain.getHeight,
      biomeAt: terrain.biomeAt,
      biomeMap: this.biomeMap,
      features: this.features,
      seed: this.seed,
      startZ,
      endZ,
      chunkIndex: index
    });

    group.traverse(obj => {
      if (!obj.isInstancedMesh) return;

      const dummy = new THREE.Object3D();

      let minZ = Infinity;
      let maxZ = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;

      for (let i = 0; i < obj.count; i++) {
        obj.getMatrixAt(i, dummy.matrix);
        dummy.matrix.decompose(
          dummy.position,
          dummy.quaternion,
          dummy.scale
        );

        minZ = Math.min(minZ, dummy.position.z);
        maxZ = Math.max(maxZ, dummy.position.z);
        minY = Math.min(minY, dummy.position.y);
        maxY = Math.max(maxY, dummy.position.y);
      }

      console.log(`Chunk ${index} props:`, {
        instances: obj.count,
        minZ,
        maxZ,
        minY,
        maxY,
        expectedStartZ: startZ,
        expectedEndZ: endZ
      });
    });

    return {
      index,
      startZ,
      endZ,
      group,
      terrain,
      dispose() {
        disposeGroup(group);
      }
    };
  }

  update(playerZ) {
    const currentIndex = Math.max(
      0,
      Math.floor(playerZ / CHUNK_LENGTH)
    );

    // (At the start of the road this is chunk -1: the cul-de-sac and the hills behind it.)
    const firstIndex = Math.max(-1, currentIndex - CHUNKS_BEHIND); // (nothing is built further back than the cul-de-sac's hills)
    for (const [index, chunk] of this.chunks) {
      const next = this.chunks.get(index + 1);

      if (!next) continue;

      const boundaryZ = chunk.endZ;

      const a = chunk.terrain.roadProfile.surfaceAt(
        boundaryZ, {}
      );

      const b = next.terrain.roadProfile.surfaceAt(
        boundaryZ, {}
      );

    }

    const lastIndex = currentIndex + CHUNKS_AHEAD;

    // Generate chunks ahead of the player.
    for (
      let index = firstIndex;
      index <= lastIndex;
      index++
    ) {
      if (this.chunks.has(index)) continue;

      const chunk = this.createChunk(index);

      this.chunks.set(index, chunk);
      this.group.add(chunk.group);

      console.log(`Generated chunk ${index}`);
    }

    // Delete distant chunks.
    for (const [index, chunk] of this.chunks) {
      if (index >= firstIndex && index <= lastIndex) {
        continue;
      }

      this.group.remove(chunk.group);
      chunk.dispose();
      this.chunks.delete(index);

      console.log(`Removed chunk ${index}`);
    }

    return this.chunks.get(currentIndex);
  }

  // Forget the chunks that reach beyond road position z, so they are generated again (when the road's end has changed, say).
  invalidateBeyond(z) {
    for (const [index, chunk] of this.chunks) {
      if (chunk.endZ <= z) continue;
      this.group.remove(chunk.group);
      chunk.dispose();
      this.chunks.delete(index);
    }
  }

  getChunkAt(z) {
    const index = Math.max(
      0,
      Math.floor(z / CHUNK_LENGTH)
    );

    return this.chunks.get(index);
  }

  clear() {
    for (const chunk of this.chunks.values()) {
      this.group.remove(chunk.group);
      chunk.dispose();
    }

    this.chunks.clear();
  }

  dispose() {
    this.clear();
    this.group.removeFromParent();
  }
}
