/**
 * 홈 첫 화면의 3D 장면. 빌드 때 three.js와 함께 dist/js/hero-scene.js로 묶입니다.
 * 장면은 이해를 돕는 연출이며 실제 지형·수색 기록을 나타내지 않습니다.
 *
 * progress: 0 비행 → 1 수색 → 2 구역 정리 → 3 드론축구
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const GRID_CELLS = 8;
const CELL_SIZE = 5;
const GRID_HALF = (GRID_CELLS * CELL_SIZE) / 2;
const ARENA_Y = 130;

const clamp = THREE.MathUtils.clamp;
const smoothstep = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;

/* ---------- 지형 ---------- */

function hash(x, z) {
    const value = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return value - Math.floor(value);
}

function noise(x, z) {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const fx = x - ix;
    const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    return mix(
        mix(hash(ix, iz), hash(ix + 1, iz), ux),
        mix(hash(ix, iz + 1), hash(ix + 1, iz + 1), ux),
        uz
    );
}

// 가운데로 물길이 흐르고 양쪽으로 능선이 솟는 계곡
function terrainHeight(x, z) {
    let ridges = 0;
    let amplitude = 0.56;
    let frequency = 0.055;
    for (let octave = 0; octave < 5; octave += 1) {
        const n = 1 - Math.abs(noise(x * frequency + 11.3, z * frequency + 4.7) * 2 - 1);
        ridges += n * n * amplitude;
        amplitude *= 0.46;
        frequency *= 2.05;
    }
    const river = Math.abs(x - 3 - Math.sin(z * 0.07) * 7);
    const bank = smoothstep(river, 3.5, 24);
    return Math.max(0, bank * (1.5 + ridges * 15) + ridges * 1.6 - 1.1);
}

const terrainVertex = /* glsl */`
    varying vec3 vWorld;
    varying vec3 vNormalWorld;
    void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vNormalWorld = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
    }
`;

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

    float isoLine(float value, float width) {
        float d = abs(fract(value - 0.5) - 0.5) / max(fwidth(value), 0.0001);
        return 1.0 - smoothstep(width - 0.5, width + 0.6, d);
    }

    float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
    }

    float softNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
    }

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

function createTerrain(segments) {
    const geometry = new THREE.PlaneGeometry(170, 170, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    for (let index = 0; index < position.count; index += 1) {
        position.setY(index, terrainHeight(position.getX(index), position.getZ(index)));
    }
    geometry.computeVertexNormals();
    const material = new THREE.ShaderMaterial({
        vertexShader: terrainVertex,
        fragmentShader: terrainFragment,
        transparent: true,
        uniforms: {
            uLight: { value: new THREE.Vector2() },
            uLightRadius: { value: 5 },
            uLightPower: { value: 1 },
            uTime: { value: 0 },
            uGrid: { value: 0 },
            uCover: { value: 0 },
            uFogNear: { value: 34 },
            uFogFar: { value: 88 }
        }
    });
    return new THREE.Mesh(geometry, material);
}

/* ---------- 드론 ---------- */

function cylinderBetween(from, to, radius, material) {
    const direction = new THREE.Vector3().subVectors(to, from);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 12), material);
    mesh.position.copy(from).addScaledVector(direction, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return mesh;
}

function createDrone() {
    const drone = new THREE.Group();
    const shell = new THREE.MeshStandardMaterial({ color: 0xc9d3dc, roughness: 0.42, metalness: 0.15 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.5, metalness: 0.35 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xe4602a, roughness: 0.45 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x0a1520, roughness: 0.08, metalness: 0.7 });
    const led = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });

    const body = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.36, 1.5, 5, 0.16), shell);
    const canopy = new THREE.Mesh(new RoundedBoxGeometry(0.66, 0.24, 0.98, 5, 0.11), dark);
    canopy.position.set(0, 0.2, 0.08);
    const stripe = new THREE.Mesh(new RoundedBoxGeometry(0.94, 0.08, 0.2, 3, 0.03), accent);
    stripe.position.set(0, 0.04, -0.42);
    drone.add(body, canopy, stripe);

    const rotors = [];
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(0, -0.035);
    bladeShape.quadraticCurveTo(0.35, -0.12, 0.82, -0.025);
    bladeShape.quadraticCurveTo(0.86, 0.02, 0.8, 0.035);
    bladeShape.quadraticCurveTo(0.35, 0.05, 0, 0.035);
    const bladeGeometry = new THREE.ShapeGeometry(bladeShape, 8).rotateX(-Math.PI / 2 + 0.12);
    const bladeMaterial = new THREE.MeshBasicMaterial({ color: 0x1d2935, side: THREE.DoubleSide });
    const discGeometry = new THREE.RingGeometry(0.1, 0.84, 48).rotateX(-Math.PI / 2);
    const discMaterial = new THREE.MeshBasicMaterial({
        color: 0xa9c7dd, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false
    });

    for (const [sideX, sideZ] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const root = new THREE.Vector3(sideX * 0.36, 0.02, sideZ * 0.45);
        const tip = new THREE.Vector3(sideX * 1.32, 0.16, sideZ * 1.14);
        const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.24, 20), dark);
        motor.position.copy(tip).add(new THREE.Vector3(0, 0.05, 0));
        const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), led);
        lamp.position.copy(tip).add(new THREE.Vector3(0, -0.11, 0));
        const rotor = new THREE.Group();
        rotor.position.copy(tip).add(new THREE.Vector3(0, 0.2, 0));
        const bladeA = new THREE.Mesh(bladeGeometry, bladeMaterial);
        const bladeB = bladeA.clone();
        bladeB.rotation.y = Math.PI;
        rotor.add(bladeA, bladeB, new THREE.Mesh(discGeometry, discMaterial));
        rotor.userData.direction = sideX * sideZ;
        rotor.rotation.y = sideX + sideZ * 0.6;
        rotors.push(rotor);
        drone.add(cylinderBetween(root, tip, 0.065, dark), motor, lamp, rotor);
    }

    for (const side of [-1, 1]) {
        const top = new THREE.Vector3(side * 0.32, -0.12, 0);
        const foot = new THREE.Vector3(side * 0.62, -0.68, 0);
        drone.add(
            cylinderBetween(top, foot, 0.035, dark),
            cylinderBetween(foot.clone().setZ(-0.55), foot.clone().setZ(0.55), 0.04, dark)
        );
    }

    const gimbal = new THREE.Group();
    gimbal.position.set(0, -0.32, -0.5);
    const housing = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.3, 0.32, 4, 0.08), dark);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 24).rotateX(Math.PI / 2), lens);
    glass.position.z = -0.17;
    gimbal.add(housing, glass);
    drone.add(gimbal);
    return { drone, rotors, led, gimbal };
}

// 드론축구공의 보호 골격
function createCage(radius) {
    const edges = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(radius, 1), 1);
    const points = edges.attributes.position;
    const material = new THREE.MeshStandardMaterial({
        color: 0xff8a4c, emissive: 0xd8481a, emissiveIntensity: 0.55, roughness: 0.4
    });
    const count = points.count / 2;
    const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.036, 0.036, 1, 8), material, count);
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    for (let index = 0; index < count; index += 1) {
        from.fromBufferAttribute(points, index * 2);
        to.fromBufferAttribute(points, index * 2 + 1);
        direction.subVectors(to, from);
        const length = direction.length();
        rotation.setFromUnitVectors(up, direction.normalize());
        matrix.compose(from.add(to).multiplyScalar(0.5), rotation, new THREE.Vector3(1, length, 1));
        mesh.setMatrixAt(index, matrix);
    }
    edges.dispose();
    return mesh;
}

function createBeam() {
    // 꼭짓점이 원점, 밑면이 y = -1인 원뿔
    const geometry = new THREE.ConeGeometry(1, 1, 64, 1, true).translate(0, -0.5, 0);
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uPower: { value: 1 } },
        vertexShader: 'varying float vDepth; void main() { vDepth = -position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float uPower; varying float vDepth; void main() { float a = pow(1.0 - vDepth, 1.3) * 0.3 + 0.045; gl_FragColor = vec4(vec3(1.0, 0.88, 0.68), a * uPower); }'
    });
    return new THREE.Mesh(geometry, material);
}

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

export function createHeroScene(canvas, { still = false, onContextLost } = {}) {
    const compact = window.matchMedia('(max-width: 760px)').matches;
    const renderer = new THREE.WebGLRenderer({
        canvas, alpha: true, antialias: true, powerPreference: 'high-performance'
    });
    renderer.setClearColor(0x000000, 0);
    let pixelRatio = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 1.75);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 220);
    scene.add(new THREE.HemisphereLight(0xb9dcff, 0x1b2c3e, 1.7));
    const key = new THREE.DirectionalLight(0xffe6c8, 2.6);
    key.position.set(-6, 9, 8);
    const rim = new THREE.DirectionalLight(0x6eb8ff, 2.2);
    rim.position.set(7, 4, -9);
    scene.add(key, rim);

    const terrain = createTerrain(compact ? 170 : 260);
    const { drone, rotors, led, gimbal } = createDrone();
    const cage = createCage(2.35);
    drone.add(cage);
    const beam = createBeam();
    const arena = createArena();
    scene.add(terrain, drone, beam, arena);
    const uniforms = terrain.material.uniforms;

    const state = { progress: 0, target: 0, time: 0, paused: false, visible: true, width: 0, height: 0 };
    const pointer = { active: false, ndc: new THREE.Vector2() };
    const raycaster = new THREE.Raycaster();
    const aim = new THREE.Vector2();
    const light = new THREE.Vector3(3, 0, -7);
    const wantedLight = new THREE.Vector3();
    const look = new THREE.Vector3();
    const scratch = new THREE.Vector3();
    const from = new THREE.Vector3();
    const to = new THREE.Vector3();
    const origin = new THREE.Vector3();
    const down = new THREE.Vector3(0, -1, 0);
    const ledCool = new THREE.Color(0xffd9a0);
    const ledHot = new THREE.Color(0xff5a1f);
    const lean = new THREE.Vector2();
    let frame = 0;
    let previous = 0;
    let slowFrames = 0;
    let disposed = false;

    function resize() {
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        if (!width || !height) return;
        state.width = width;
        state.height = height;
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(width, height, false);
        const aspect = width / height;
        camera.aspect = aspect;
        camera.fov = aspect < 0.8 ? 56 : aspect < 1.25 ? 46 : 38;
        // 글과 겹치지 않도록 피사체를 넓은 화면은 오른쪽, 좁은 화면은 위쪽에 둡니다.
        if (width > 980) camera.setViewOffset(width, height, -width * 0.19, 0, width, height);
        else camera.setViewOffset(width, height, 0, height * 0.24, width, height);
        camera.updateProjectionMatrix();
    }

    // 화면의 한 점이 가리키는 지면을 찾습니다.
    function findGround(point, target) {
        raycaster.setFromCamera(point, camera);
        const { origin: start, direction } = raycaster.ray;
        for (let distance = 4; distance < 62; distance += 0.6) {
            target.copy(start).addScaledVector(direction, distance);
            if (target.y <= terrainHeight(target.x, target.z)) break;
        }
        target.set(clamp(target.x, -34, 38), 0, clamp(target.z, -46, 9));
    }

    function update(delta) {
        const { time } = state;
        const p = state.progress;
        const index = Math.min(2, Math.floor(p));
        const blend = smoothstep(p - index, 0.12, 0.88);
        const near = SHOTS[index];
        const far = SHOTS[index + 1];
        const mapping = smoothstep(p, 1.35, 1.85) * (1 - smoothstep(p, 2.35, 2.6));
        const arenaMix = smoothstep(p, 2.3, 2.75);
        const follow = 1 - Math.exp(-delta * 4.5);

        camera.position.lerpVectors(near.camera, far.camera, blend);
        look.lerpVectors(near.look, far.look, blend);
        if (pointer.active && !state.paused) {
            camera.position.x += pointer.ndc.x * 0.7 * (1 - mapping);
            camera.position.y += pointer.ndc.y * 0.35 * (1 - mapping);
        }
        camera.lookAt(look);
        camera.updateMatrixWorld();

        // 탐조등: 포인터를 따라가고, 없으면 드론 아래쪽을 스스로 훑습니다.
        if (pointer.active && !state.paused) aim.copy(pointer.ndc);
        else if (state.width > 980) aim.set(0.3 + Math.sin(time * 0.42) * 0.24, -0.54 + Math.cos(time * 0.31) * 0.14);
        else aim.set(Math.sin(time * 0.42) * 0.4, 0.16 + Math.cos(time * 0.31) * 0.08);
        if (mapping < 0.5 && arenaMix < 0.5) findGround(aim, wantedLight);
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
        scratch.set(lightX, terrainHeight(lightX, lightZ), lightZ).sub(origin);
        beam.position.copy(origin);
        const reach = scratch.length();
        beam.quaternion.setFromUnitVectors(down, scratch.normalize());
        beam.scale.set(radius * 0.86, reach, radius * 0.86);
        beam.material.uniforms.uPower.value = power * mix(1, 0.35, mapping);
        beam.visible = power > 0.02;
        terrain.visible = p < 2.72;
        arena.visible = p > 2.2;
    }

    function render(delta) {
        update(delta);
        renderer.render(scene, camera);
    }

    function tick(now) {
        frame = 0;
        if (disposed || !state.visible) return;
        const elapsed = previous ? (now - previous) / 1000 : 1 / 60;
        previous = now;
        const delta = Math.min(elapsed, 0.05);
        // 느린 기기에서는 해상도를 단계적으로 낮춥니다.
        slowFrames = elapsed > 0.03 && elapsed < 0.4 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
        if (slowFrames > 45 && pixelRatio > 0.8) {
            pixelRatio = Math.max(0.8, pixelRatio * 0.75);
            slowFrames = 0;
            resize();
        }
        state.progress += (state.target - state.progress) * (1 - Math.exp(-delta * 6));
        if (!state.paused) state.time += delta;
        render(state.paused ? 0 : delta);
        const settled = Math.abs(state.target - state.progress) < 0.0005;
        if (!state.paused || !settled) schedule();
        else previous = 0;
    }

    function schedule() {
        if (!frame && !disposed && !still && state.visible) frame = window.requestAnimationFrame(tick);
    }

    canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        if (disposed) return;
        disposed = true;
        window.cancelAnimationFrame(frame);
        onContextLost?.();
    });

    const observer = new ResizeObserver(() => {
        resize();
        if (still || state.paused) render(0);
    });
    observer.observe(canvas);
    resize();
    render(0);
    schedule();

    return {
        setProgress(value) {
            state.target = clamp(value, 0, 3);
            schedule();
        },
        setPointer(x, y) {
            if (!state.width) return;
            pointer.active = true;
            pointer.ndc.set((x / state.width) * 2 - 1, 1 - (y / state.height) * 2);
        },
        clearPointer() { pointer.active = false; },
        setPaused(paused) {
            state.paused = paused;
            previous = 0;
            schedule();
        },
        setVisible(visible) {
            state.visible = visible;
            previous = 0;
            if (visible) schedule();
        }
    };
}
