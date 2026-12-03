import * as THREE from 'three';

// The ground curves away like a planet's, so that distant terrain is hidden by the horizon itself and needs no fog (the tundra has none).
// Every point of the world drops by CURVE x d^2 (d = its horizontal distance from the camera): far land sinks below the horizon and
// rises into view as the car approaches. A plain curve is not enough on its own: tall hills far away would still stand above the
// horizon and be seen to end where the loaded world ends. So from SINK_FROM to SINK_TO the ground also sinks by up to SINK units more,
// far below the tallest hill, which means nothing at the edge of the loaded world (1100+ units away in every direction) is ever
// above the horizon. The result is a smooth fall-away, with no edge, whichever way the camera points.
export const CURVE = 4e-5;      // about 1.3 units of drop at 180 away, 9 at 480, 40 at 1000
export const SINK = 200;
export const SINK_FROM = 550;
export const SINK_TO = 1000;

const TARGET = 'gl_Position = projectionMatrix * mvPosition;';
const BEND = `
  {
    vec3 upView = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );
    float along = dot( mvPosition.xyz, upView );
    float flat2 = dot( mvPosition.xyz, mvPosition.xyz ) - along * along;
    float drop = ${CURVE.toFixed(8)} * flat2 + ${SINK.toFixed(1)} * smoothstep( ${SINK_FROM.toFixed(1)}, ${SINK_TO.toFixed(1)}, sqrt( max( flat2, 0.0 ) ) );
    mvPosition.xyz -= upView * drop;
  }
  ${TARGET}`;

export function bendToHorizon(material) {
  material.onBeforeCompile = shader => {
    const chunk = THREE.ShaderChunk?.project_vertex;
    if (!chunk || !chunk.includes(TARGET)) return; // (an unfamiliar three.js: leave the shader alone rather than break it)
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', chunk.replace(TARGET, BEND));
  };
  material.customProgramCacheKey = () => 'bent-to-horizon';
  return material;
}
