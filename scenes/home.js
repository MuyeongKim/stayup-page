/**
 * 홈 첫 화면의 3D 장면.
 * 장면은 이해를 돕는 연출이며 실제 지형·수색 기록을 나타내지 않습니다.
 *
 * progress: 0 비행 → 1 수색 → 2 구역 정리 → 3 드론축구
 */
import * as THREE from 'three';
import {
    aimBeam, clamp, createBeam, createCage, createDrone, createTerrainMesh, findGround, glslNoise, mix, smoothstep, terrainHeight
} from './parts.js';
import { runScene } from './runtime.js';

const GRID_CELLS = 8;
const CELL_SIZE = 5;
const GRID_HALF = (GRID_CELLS * CELL_SIZE) / 2;
const ARENA_Y = 130;

const terrainFragment = /* glsl */`
    uniform vec2 uLight;
    uniform float uLightRadius;
    uniform float uLightPower;
    uniform float uTime;
    uniform float uGrid;
    uniform float uCover;
    uniform float uFogNear;
    uniform float uFogFar;
    varying vec3 vWorld;
    varying vec3 vNormalWorld;

    ${glslNoise}
    void main() {
        vec3 n = normalize(vNormalWorld);
        float h = vWorld.y;
        float water = 1.0 - smoothstep(0.0, 0.06, h);
        float moon = clamp(dot(n, normalize(vec3(-0.55, 0.7, -0.35))), 0.0, 1.0);

        // 빛이 닿지 않은 곳: 등고선 지도
        vec3 night = mix(vec3(0.006, 0.026, 0.056), vec3(0.028, 0.088, 0.158), moon * 0.8 + h * 0.022);
        float minor = isoLine(h * 1.1, 0.35) * (1.0 - water);
        float major = isoLine(h * 0.22, 0.75) * (1.0 - water);
        night += vec3(0.07, 0.2, 0.33) * minor * 0.42 + vec3(0.13, 0.33, 0.5) * major * 0.7;
        float ripple = sin(vWorld.x * 2.2 + sin(vWorld.z * 1.3 + uTime * 0.7) * 1.4 + uTime * 0.5);
        night = mix(night, vec3(0.008, 0.045, 0.085) + ripple * 0.003, water);

        // 빛이 닿은 곳: 숲과 바위의 실제 색
        float slope = 1.0 - n.y;
        float grain = softNoise(vWorld.xz * 3.4) * 0.6 + softNoise(vWorld.xz * 9.0) * 0.4;
        vec3 forest = mix(vec3(0.018, 0.05, 0.022), vec3(0.105, 0.165, 0.06), grain);
        vec3 rock = mix(vec3(0.25, 0.215, 0.175), vec3(0.47, 0.42, 0.35), grain);
        vec3 seen = mix(forest, rock, smoothstep(0.32, 0.5, slope + (grain - 0.5) * 0.16));
        seen = mix(seen, vec3(0.035, 0.13, 0.17) + ripple * 0.012, water);
        seen *= 0.55 + 0.75 * clamp(n.y, 0.0, 1.0);

        float d = distance(vWorld.xz, uLight);
        float beam = (1.0 - smoothstep(uLightRadius * 0.72, uLightRadius, d)) * uLightPower;
        float halo = exp(-d * d / (uLightRadius * uLightRadius * 3.2)) * uLightPower;
        vec3 color = mix(night, seen * vec3(1.55, 1.38, 1.12), beam);
        color += vec3(0.16, 0.11, 0.05) * halo * 0.34;

        // 수색구역 격자: 드론이 지나간 칸부터 밝아집니다.
        vec2 cell = (vWorld.xz + ${GRID_HALF.toFixed(1)}) / ${CELL_SIZE.toFixed(1)};
        float inside = step(0.0, cell.x) * step(0.0, cell.y)
            * step(cell.x, ${GRID_CELLS.toFixed(1)}) * step(cell.y, ${GRID_CELLS.toFixed(1)});
        vec2 id = floor(cell);
        float along = mod(id.y, 2.0) < 0.5 ? id.x : ${(GRID_CELLS - 1).toFixed(1)} - id.x;
        float order = id.y * ${GRID_CELLS.toFixed(1)} + along;
        float covered = clamp(uCover - order, 0.0, 1.0) * inside;
        color = mix(color, seen * 1.15 + vec3(0.03, 0.07, 0.09), covered * uGrid * 0.8);
        vec2 edge = abs(fract(cell - 0.5) - 0.5) / max(fwidth(cell), vec2(0.0001));
        float line = (1.0 - smoothstep(0.4, 1.5, min(edge.x, edge.y))) * inside;
        color = mix(color, vec3(0.5, 0.74, 0.9), line * uGrid * 0.72);

        float fog = 1.0 - smoothstep(uFogNear, uFogFar, distance(vWorld, cameraPosition));
        gl_FragColor = vec4(color, fog);
        #include <colorspace_fragment>
    }
`;

const createTerrain = (segments) => createTerrainMesh(segments, terrainFragment, {
    uLight: { value: new THREE.Vector2() },
    uLightRadius: { value: 5 },
    uLightPower: { value: 1 },
    uTime: { value: 0 },
    uGrid: { value: 0 },
    uCover: { value: 0 },
    uFogNear: { value: 34 },
    uFogFar: { value: 88 }
});

function createArena() {
    const arena = new THREE.Group();
    const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.1, 0.16, 20, 96),
        new THREE.MeshStandardMaterial({ color: 0xa3441c, emissive: 0xff6a2a, emissiveIntensity: 0.8, roughness: 0.6 })
    );
    const glow = new THREE.Mesh(
        new THREE.RingGeometry(1.1, 3.5, 96, 1),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            vertexShader: 'varying float vR; void main() { vR = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'varying float vR; void main() { float a = exp(-abs(vR - 2.1) * 3.4) * 0.42 * (1.0 - smoothstep(2.6, 3.5, vR)) * smoothstep(1.1, 1.6, vR); gl_FragColor = vec4(1.0, 0.4, 0.14, a); }'
        })
    );
    const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 9, 12),
        new THREE.MeshStandardMaterial({ color: 0x4d5c6b, roughness: 0.6 })
    );
    post.position.y = -6.7;
    arena.add(ring, glow, post);
    arena.rotation.y = Math.PI / 2;
    arena.position.set(0, ARENA_Y, 0);
    return arena;
}

/* ---------- 카메라 구도 ---------- */

const SHOTS = [
    { camera: [-6.5, 12.2, 13.5], look: [0, 9.6, -3] },
    { camera: [17, 21, 23], look: [1, 5, -6] },
    { camera: [0, 77, 14], look: [0, 0, 1] },
    { camera: [6.6, ARENA_Y + 1.8, 12], look: [0, ARENA_Y - 0.1, 0] }
].map(({ camera, look }) => ({
    camera: new THREE.Vector3(...camera),
    look: new THREE.Vector3(...look)
}));

function cellCenter(index, target) {
    const row = Math.floor(index / GRID_CELLS);
    const step = index % GRID_CELLS;
    const column = row % 2 === 0 ? step : GRID_CELLS - 1 - step;
    return target.set(
        -GRID_HALF + (column + 0.5) * CELL_SIZE,
        13,
        -GRID_HALF + (row + 0.5) * CELL_SIZE
    );
}

export function createScene(canvas, options) {
    return runScene(canvas, options, ({ scene, camera, compact }) => {
        const terrain = createTerrain(compact ? 170 : 260);
        const { drone, rotors, led, gimbal } = createDrone();
        const cage = createCage(2.35);
        drone.add(cage);
        const beam = createBeam();
        const arena = createArena();
        scene.add(terrain, drone, beam, arena);
        const uniforms = terrain.material.uniforms;

        const aim = new THREE.Vector2();
        const light = new THREE.Vector3(3, 0, -7);
        const wantedLight = new THREE.Vector3();
        const look = new THREE.Vector3();
        const scratch = new THREE.Vector3();
        const from = new THREE.Vector3();
        const to = new THREE.Vector3();
        const origin = new THREE.Vector3();
        const ledCool = new THREE.Color(0xffd9a0);
        const ledHot = new THREE.Color(0xff5a1f);
        const lean = new THREE.Vector2();

        return ({ p, time, delta, still, pointer, wide }) => {
            const index = Math.min(2, Math.floor(p));
            const blend = smoothstep(p - index, 0.12, 0.88);
            const near = SHOTS[index];
            const far = SHOTS[index + 1];
            const mapping = smoothstep(p, 1.35, 1.85) * (1 - smoothstep(p, 2.35, 2.6));
            const arenaMix = smoothstep(p, 2.3, 2.75);
            const follow = 1 - Math.exp(-delta * 4.5);

            camera.position.lerpVectors(near.camera, far.camera, blend);
            look.lerpVectors(near.look, far.look, blend);
            if (pointer.active) {
                camera.position.x += pointer.ndc.x * 0.7 * (1 - mapping);
                camera.position.y += pointer.ndc.y * 0.35 * (1 - mapping);
            }
            camera.lookAt(look);
            camera.updateMatrixWorld();

            // 탐조등: 포인터를 따라가고, 없으면 드론 아래쪽을 스스로 훑습니다.
            if (pointer.active) aim.copy(pointer.ndc);
            else if (wide) aim.set(0.3 + Math.sin(time * 0.42) * 0.24, -0.54 + Math.cos(time * 0.31) * 0.14);
            else aim.set(Math.sin(time * 0.42) * 0.4, 0.16 + Math.cos(time * 0.31) * 0.08);
            if (mapping < 0.5 && arenaMix < 0.5) findGround(camera, aim, wantedLight);
            light.lerp(wantedLight, still ? 1 : follow * 0.75);

            // 드론 위치
            const cover = clamp((p - 1.6) / 0.72, 0, 1) * (GRID_CELLS * GRID_CELLS);
            from.set(clamp(light.x * 0.09, -1.4, 1.4), 9.8, clamp(light.z * 0.06, -1.4, 0.6) + 0.4);
            to.set(clamp(light.x * 0.32, -5, 5) - 1, 13, clamp(light.z * 0.3, -6, 2) - 2);
            from.lerp(to, smoothstep(p, 0.1, 0.9));
            if (mapping > 0) {
                const cell = clamp(cover, 0, GRID_CELLS * GRID_CELLS - 1);
                cellCenter(Math.floor(cell), to);
                cellCenter(Math.min(GRID_CELLS * GRID_CELLS - 1, Math.floor(cell) + 1), scratch);
                to.lerp(scratch, cell % 1);
                from.lerp(to, mapping);
            }
            const pass = Math.sin(time * 0.75 - 0.9);
            to.set(pass * 3.6 + 0.5, ARENA_Y + Math.sin(time * 1.5) * 0.16 * (1 - Math.abs(pass)), 0);
            from.lerp(to, arenaMix);
            from.y += Math.sin(time * 1.35) * 0.14 * (1 - mapping);

            scratch.copy(from).sub(drone.position);
            const speed = delta > 0 ? 1 / Math.max(delta, 0.008) : 0;
            lean.x = mix(lean.x, clamp(scratch.x * speed * 0.035, -0.32, 0.32), follow);
            lean.y = mix(lean.y, clamp(scratch.z * speed * 0.035, -0.32, 0.32), follow);
            drone.position.copy(from);
            drone.rotation.set(lean.y, mix(-0.5, 0, mapping) + Math.sin(time * 0.4) * 0.08, -lean.x);
            drone.scale.setScalar(mix(mix(1.18, 2.1, mapping), 0.72, arenaMix));
            cage.scale.setScalar(Math.max(0.001, arenaMix));
            cage.visible = arenaMix > 0.01;
            cage.rotation.set(time * 0.35, time * 0.22, 0);
            led.color.lerpColors(ledCool, ledHot, arenaMix);
            rotors.forEach((rotor) => { rotor.rotation.y += rotor.userData.direction * delta * 34; });

            // 빛줄기
            const power = 1 - arenaMix;
            const lightX = mix(light.x, drone.position.x, mapping);
            const lightZ = mix(light.z, drone.position.z, mapping);
            const radius = mix(mix(4.6, 5.6, smoothstep(p, 0, 1)), 3.4, mapping);
            uniforms.uLight.value.set(lightX, lightZ);
            uniforms.uLightRadius.value = radius;
            uniforms.uLightPower.value = power;
            uniforms.uTime.value = time;
            uniforms.uGrid.value = mapping;
            uniforms.uCover.value = cover;
            uniforms.uFogNear.value = mix(34, 82, mapping);
            uniforms.uFogFar.value = mix(84, 124, mapping);
            drone.updateMatrixWorld(true);
            gimbal.getWorldPosition(origin);
            aimBeam(beam, origin, scratch.set(lightX, terrainHeight(lightX, lightZ), lightZ), radius * 0.86);
            beam.material.uniforms.uPower.value = power * mix(1, 0.35, mapping);
            beam.visible = power > 0.02;
            terrain.visible = p < 2.72;
            arena.visible = p > 2.2;
        };
    });
}
