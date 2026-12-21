/** 세 페이지의 3D 장면이 함께 쓰는 지형과 드론. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const { clamp, smoothstep, lerp: mix } = THREE.MathUtils;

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
export function terrainHeight(x, z) {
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

export const glslNoise = /* glsl */`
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
`;

export function createTerrainMesh(segments, fragmentShader, uniforms) {
    const geometry = new THREE.PlaneGeometry(170, 170, segments, segments);
    geometry.rotateX(-Math.PI / 2);
    const position = geometry.attributes.position;
    for (let index = 0; index < position.count; index += 1) {
        position.setY(index, terrainHeight(position.getX(index), position.getZ(index)));
    }
    geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
        vertexShader: terrainVertex, fragmentShader, uniforms, transparent: true
    }));
}

const groundRay = new THREE.Raycaster();

// 화면의 한 점이 가리키는 지면을 찾습니다.
export function findGround(camera, point, target) {
    groundRay.setFromCamera(point, camera);
    const { origin, direction } = groundRay.ray;
    for (let distance = 4; distance < 62; distance += 0.6) {
        target.copy(origin).addScaledVector(direction, distance);
        if (target.y <= terrainHeight(target.x, target.z)) break;
    }
    return target.set(clamp(target.x, -34, 38), 0, clamp(target.z, -46, 9));
}

const beamDown = new THREE.Vector3(0, -1, 0);
const beamDirection = new THREE.Vector3();

export function aimBeam(beam, origin, target, radius) {
    beamDirection.subVectors(target, origin);
    const reach = beamDirection.length();
    beam.position.copy(origin);
    beam.quaternion.setFromUnitVectors(beamDown, beamDirection.normalize());
    beam.scale.set(radius, reach, radius);
}

/* ---------- 드론 ---------- */

export function cylinderBetween(from, to, radius, material) {
    const direction = new THREE.Vector3().subVectors(to, from);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 12), material);
    mesh.position.copy(from).addScaledVector(direction, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return mesh;
}

export function createDrone() {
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
export function createCage(radius, color = 0xff8a4c, emissive = 0xd8481a) {
    const edges = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(radius, 1), 1);
    const points = edges.attributes.position;
    const material = new THREE.MeshStandardMaterial({
        color, emissive, emissiveIntensity: 0.55, roughness: 0.4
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

export function createBeam(segments = 64) {
    // 꼭짓점이 원점, 밑면이 y = -1인 원뿔
    const geometry = new THREE.ConeGeometry(1, 1, segments, 1, true).translate(0, -0.5, 0);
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
