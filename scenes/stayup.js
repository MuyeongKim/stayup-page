/**
 * Stay-Up 소개의 3D 장면. 이해를 돕는 연출이며 실제 재난이나 지형을 나타내지 않습니다.
 *
 * 0 근접 비행 → 1 화재 확산 파악 → 2 열화상 수색 → 3 3D 맵핑
 */
import * as THREE from 'three';
import {
    clamp, createBeam, createDrone, createTerrainMesh, findGround, glslNoise, mix, smoothstep, terrainHeight
} from './parts.js';
import { runScene } from './runtime.js';

const FIRE = new THREE.Vector2(15, -9);
const HEAT = new THREE.Vector3(12, terrainHeight(12, -5), -5);
const MODEL_HALF = 24;

const fragmentShader = /* glsl */`
    uniform float uTime;
    uniform float uFire;
    uniform float uFront;
    uniform vec2 uFireCenter;
    uniform float uThermal;
    uniform vec2 uAim;
    uniform float uAimSize;
    uniform vec3 uHeat;
    uniform float uModel;
    uniform float uScan;
    uniform float uFogNear;
    uniform float uFogFar;
    varying vec3 vWorld;
    varying vec3 vNormalWorld;
    ${glslNoise}

    vec3 thermalColor(float t) {
        vec3 c = mix(vec3(0.004, 0.002, 0.03), vec3(0.16, 0.01, 0.24), smoothstep(0.0, 0.3, t));
        c = mix(c, vec3(0.72, 0.07, 0.1), smoothstep(0.28, 0.52, t));
        c = mix(c, vec3(1.0, 0.46, 0.02), smoothstep(0.5, 0.74, t));
        return mix(c, vec3(1.0, 0.95, 0.68), smoothstep(0.74, 1.0, t));
    }

    void main() {
        vec3 n = normalize(vNormalWorld);
        vec2 xz = vWorld.xz;
        float h = vWorld.y;
        float water = 1.0 - smoothstep(0.0, 0.06, h);
        float moon = clamp(dot(n, normalize(vec3(-0.55, 0.7, -0.35))), 0.0, 1.0);
        float grain = softNoise(xz * 3.4) * 0.6 + softNoise(xz * 9.0) * 0.4;

        vec3 color = mix(vec3(0.006, 0.026, 0.056), vec3(0.028, 0.088, 0.158), moon * 0.8 + h * 0.022);
        float lines = isoLine(h * 1.1, 0.35) * 0.42 + isoLine(h * 0.22, 0.75) * 0.9;
        color += vec3(0.08, 0.22, 0.36) * lines * (1.0 - water);
        color = mix(color, vec3(0.008, 0.045, 0.085), water);

        // 화재: 가장자리가 번지고, 드론이 파악한 범위를 점선으로 표시합니다.
        vec2 away = xz - uFireCenter;
        float angle = atan(away.y, away.x);
        float reach = uFront * (1.0 + 0.22 * sin(angle * 2.0 + 0.8) + 0.12 * sin(angle * 5.0));
        float rough = (softNoise(xz * 0.9) - 0.5) * 2.2 + (softNoise(xz * 3.0) - 0.5) * 0.9;
        float edge = length(away) - reach + rough;
        float flicker = 0.72 + 0.28 * softNoise(xz * 2.2 + vec2(uTime * 1.7, -uTime * 2.3));
        float burning = exp(-edge * edge * 1.5) * flicker;
        float burnt = 1.0 - smoothstep(-1.4, 0.2, edge);
        float embers = smoothstep(0.7, 0.92, softNoise(xz * 5.0 + uTime * 0.25)) * burnt;
        float land = uFire * (1.0 - water);
        color = mix(color, vec3(0.014, 0.011, 0.012), burnt * land * 0.88);
        color += (vec3(1.0, 0.2, 0.015) * burning * 1.7 + vec3(1.0, 0.62, 0.16) * pow(burning, 4.0) * 1.5) * land;
        color += vec3(0.9, 0.17, 0.02) * embers * 0.55 * land;
        color += vec3(0.42, 0.1, 0.02) * exp(-max(edge, 0.0) * 0.34) * uFire * 0.34;
        float border = length(away) - reach - 3.0;
        float dash = step(0.42, fract(angle * 7.0));
        float drawn = 1.0 - smoothstep(0.5, 1.6, abs(border) / max(fwidth(border), 0.0001));
        color = mix(color, vec3(0.94, 0.97, 1.0), drawn * dash * uFire);

        // 열화상: 카메라가 담는 네모 안만 온도로 보입니다.
        vec2 view = abs(xz - uAim);
        float inside = 1.0 - smoothstep(uAimSize - 0.08, uAimSize + 0.02, max(view.x, view.y));
        float person = distance(vWorld, uHeat);
        float heat = 0.13 + moon * 0.13 + grain * 0.13 + clamp(n.y, 0.0, 1.0) * 0.06 - water * 0.12;
        heat += exp(-person * person * 2.6) * 0.95;
        color = mix(color, thermalColor(clamp(heat, 0.0, 1.0)), inside * uThermal);
        float frameLine = abs(max(view.x, view.y) - uAimSize);
        color = mix(color, vec3(0.9, 0.95, 1.0), (1.0 - smoothstep(0.6, 1.8, frameLine / max(fwidth(frameLine), 0.0001))) * uThermal);
        float found = 1.0 - smoothstep(uAimSize - 1.4, uAimSize - 0.6, max(abs(uHeat.x - uAim.x), abs(uHeat.z - uAim.y)));
        float target = abs(person - 1.7 - 0.12 * sin(uTime * 3.0));
        color = mix(color, vec3(1.0), (1.0 - smoothstep(0.8, 2.0, target / max(fwidth(target), 0.0001))) * found * uThermal);

        // 맵핑: 점과 선만 있던 자리가 지나간 뒤 색을 입은 입체 모형이 됩니다.
        float sun = clamp(dot(n, normalize(vec3(-0.6, 0.72, 0.42))), 0.0, 1.0);
        vec3 forest = mix(vec3(0.03, 0.075, 0.03), vec3(0.13, 0.2, 0.075), grain);
        vec3 rock = mix(vec3(0.27, 0.24, 0.2), vec3(0.52, 0.47, 0.4), grain);
        vec3 real = mix(forest, rock, smoothstep(0.3, 0.48, 1.0 - n.y + (grain - 0.5) * 0.16));
        real = mix(real, vec3(0.03, 0.14, 0.19), water) * (0.42 + sun * 1.35);
        vec2 meshCell = abs(fract(xz * 0.8 - 0.5) - 0.5) / max(fwidth(xz * 0.8), vec2(0.0001));
        float mesh = 1.0 - smoothstep(0.2, 1.3, min(meshCell.x, meshCell.y));
        vec3 wire = vec3(0.006, 0.022, 0.045) + vec3(0.13, 0.36, 0.54) * mesh;
        float ahead = xz.y - uScan;
        vec3 model = mix(real, wire, smoothstep(-0.2, 0.2, ahead));
        model += vec3(0.35, 0.75, 1.0) * exp(-abs(ahead) * 2.4) * 0.8;
        color = mix(color, model, uModel);
        vec2 crop = abs(xz);
        float block = 1.0 - smoothstep(${(MODEL_HALF - 0.1).toFixed(1)}, ${MODEL_HALF.toFixed(1)}, max(crop.x, crop.y));

        float fog = 1.0 - smoothstep(uFogNear, uFogFar, distance(vWorld, cameraPosition));
        gl_FragColor = vec4(color, mix(fog, block, uModel));
        #include <colorspace_fragment>
    }
`;

function createSmoke(count) {
    const seeds = new Float32Array(count * 3);
    for (let index = 0; index < count * 3; index += 1) seeds[index] = Math.random();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
            uTime: { value: 0 }, uPower: { value: 0 }, uFront: { value: 4 }, uScale: { value: 1 },
            uBase: { value: new THREE.Vector3(FIRE.x, terrainHeight(FIRE.x, FIRE.y), FIRE.y) }
        },
        vertexShader: /* glsl */`
            uniform float uTime; uniform float uFront; uniform float uScale; uniform vec3 uBase;
            varying float vLife; varying float vHot;
            void main() {
                vLife = fract(position.x + uTime * (0.07 + position.y * 0.05));
                float angle = position.z * 6.2831;
                float ring = uFront * (0.35 + 0.65 * position.y);
                vec3 p = uBase + vec3(cos(angle) * ring, vLife * 13.0 - 1.0, sin(angle) * ring);
                p.x += vLife * vLife * 7.0 + sin(vLife * 9.0 + position.z * 20.0) * 0.6;
                vHot = 1.0 - smoothstep(0.0, 0.3, vLife);
                vec4 view = modelViewMatrix * vec4(p, 1.0);
                gl_Position = projectionMatrix * view;
                gl_PointSize = uScale * (1.6 + vLife * 5.0) / -view.z;
            }
        `,
        fragmentShader: /* glsl */`
            uniform float uPower; varying float vLife; varying float vHot;
            void main() {
                float soft = 1.0 - smoothstep(0.0, 0.5, length(gl_PointCoord - 0.5));
                float alpha = soft * soft * smoothstep(0.0, 0.08, vLife) * (1.0 - vLife) * 0.42 * uPower;
                gl_FragColor = vec4(mix(vec3(0.36, 0.39, 0.43), vec3(0.95, 0.42, 0.14), vHot * 0.8), alpha);
            }
        `
    });
    const smoke = new THREE.Points(geometry, material);
    smoke.frustumCulled = false;
    smoke.renderOrder = 2;
    return smoke;
}

const SHOTS = [
    { camera: [-3.7, 15.2, -8.4], look: [0.5, 15.9, 0] },
    { camera: [2, 27, 25], look: [13, 5, -7] },
    { camera: [2, 28, 22], look: [11, 7, -7] },
    { camera: [-36, 42, 47], look: [1, 4, 0] }
].map(({ camera, look }) => ({ camera: new THREE.Vector3(...camera), look: new THREE.Vector3(...look) }));

export function createScene(canvas, options) {
    return runScene(canvas, options, ({ scene, camera, compact }) => {
        const terrain = createTerrainMesh(compact ? 170 : 260, fragmentShader, {
            uTime: { value: 0 }, uFire: { value: 0 }, uFront: { value: 4 }, uFireCenter: { value: FIRE },
            uThermal: { value: 0 }, uAim: { value: new THREE.Vector2() }, uAimSize: { value: 5.4 }, uHeat: { value: HEAT },
            uModel: { value: 0 }, uScan: { value: 0 }, uFogNear: { value: 34 }, uFogFar: { value: 88 }
        });
        const uniforms = terrain.material.uniforms;
        const { drone, rotors, gimbal } = createDrone();
        const beam = createBeam(4);
        beam.geometry.rotateY(Math.PI / 4);
        beam.matrixAutoUpdate = false;
        beam.frustumCulled = false;
        beam.renderOrder = 1;
        const smoke = createSmoke(compact ? 90 : 170);
        scene.add(terrain, drone, beam, smoke);

        const look = new THREE.Vector3();
        const from = new THREE.Vector3();
        const to = new THREE.Vector3();
        const origin = new THREE.Vector3();
        const scratch = new THREE.Vector3();
        const aim = new THREE.Vector2();
        const wanted = new THREE.Vector3();
        const ground = new THREE.Vector3(9, 0, -4);
        const gaze = new THREE.Vector2();
        const lean = new THREE.Vector2();

        const droneAt = (chapter, time, target) => {
            if (chapter === 0) return target.set(Math.sin(time * 0.6) * 0.12, 16 + Math.sin(time * 1.3) * 0.12, 0);
            if (chapter === 1) return target.set(FIRE.x - 3 + Math.cos(time * 0.28) * 7, 18.5, FIRE.y + 6 + Math.sin(time * 0.28) * 4);
            if (chapter === 2) return target.set(clamp(ground.x * 0.4 + 2.5, 0, 9), 15, clamp(ground.z * 0.4 - 1, -6, 2));
            const scan = uniforms.uScan.value;
            return target.set(Math.sin(time * 0.9) * 13, 16, clamp(scan, -MODEL_HALF, MODEL_HALF));
        };

        return ({ p, time, delta, still, pointer, wide }) => {
            const index = Math.min(2, Math.floor(p));
            const blend = smoothstep(p - index, 0.12, 0.88);
            const follow = still ? 1 : 1 - Math.exp(-delta * 4.5);
            const close = 1 - smoothstep(p, 0.1, 0.75);
            const fire = smoothstep(p, 0.35, 0.8) * (1 - smoothstep(p, 1.3, 1.65));
            const thermal = smoothstep(p, 1.45, 1.8) * (1 - smoothstep(p, 2.2, 2.5));
            const model = smoothstep(p, 2.35, 2.75);

            camera.position.lerpVectors(SHOTS[index].camera, SHOTS[index + 1].camera, blend);
            look.lerpVectors(SHOTS[index].look, SHOTS[index + 1].look, blend);
            if (model > 0) {
                const turn = Math.sin(time * 0.16) * 0.28 * model;
                const { x, z } = camera.position;
                camera.position.x = x * Math.cos(turn) - z * Math.sin(turn);
                camera.position.z = x * Math.sin(turn) + z * Math.cos(turn);
                if (!wide) camera.position.multiplyScalar(1 + model * 0.18);
            }
            camera.lookAt(look);
            camera.updateMatrixWorld();

            // 열화상 카메라는 포인터를 따라가고, 없으면 스스로 훑습니다.
            if (pointer.active) aim.copy(pointer.ndc);
            else if (wide) aim.set(0.4 + Math.sin(time * 0.45) * 0.2, -0.04 + Math.cos(time * 0.37) * 0.2);
            else aim.set(Math.sin(time * 0.45) * 0.36, 0.47 + Math.cos(time * 0.37) * 0.1);
            if (thermal > 0) {
                findGround(camera, aim, wanted);
                ground.lerp(wanted, follow * 0.7);
            }

            // 첫 장면에서는 드론이 포인터 쪽을 바라봅니다.
            const gazeX = pointer.active ? clamp(pointer.ndc.x - (wide ? 0.38 : 0), -1, 1) : Math.sin(time * 0.5) * 0.35;
            const gazeY = pointer.active ? pointer.ndc.y : Math.sin(time * 0.37) * 0.2;
            gaze.x = mix(gaze.x, gazeX, follow);
            gaze.y = mix(gaze.y, gazeY, follow);

            uniforms.uTime.value = time;
            uniforms.uFire.value = fire;
            uniforms.uFront.value = 3.2 + clamp((p - 0.5) / 1.0, 0, 1) * 4.4 + Math.sin(time * 0.4) * 0.25;
            uniforms.uThermal.value = thermal;
            uniforms.uAimSize.value = wide ? 5.4 : 4.1;
            uniforms.uAim.value.set(ground.x, ground.z);
            uniforms.uModel.value = model;
            uniforms.uScan.value = mix(-MODEL_HALF, MODEL_HALF * 0.35, clamp((p - 2.45) / 0.55, 0, 1)) + Math.sin(time * 0.3) * 4 * model;

            droneAt(index, time, from);
            droneAt(index + 1, time, to);
            from.lerp(to, blend);
            scratch.copy(from).sub(drone.position);
            const speed = delta > 0 ? 1 / Math.max(delta, 0.008) : 0;
            lean.x = mix(lean.x, clamp(scratch.x * speed * 0.03, -0.3, 0.3), follow);
            lean.y = mix(lean.y, clamp(scratch.z * speed * 0.03, -0.3, 0.3), follow);
            drone.position.copy(from);
            drone.rotation.set(
                lean.y * (1 - close) - gaze.y * 0.16 * close,
                (0.28 - gaze.x * 0.55) * close,
                -lean.x * (1 - close) + gaze.x * 0.16 * close
            );
            drone.scale.setScalar(mix(mix(1.5, 1, close), 1.9, model));
            gimbal.rotation.set(gaze.y * 0.55 * close, -gaze.x * 0.5 * close, 0);
            rotors.forEach((rotor) => { rotor.rotation.y += rotor.userData.direction * delta * 34; });

            drone.updateMatrixWorld(true);
            gimbal.getWorldPosition(origin);
            scratch.set(ground.x, terrainHeight(ground.x, ground.z), ground.z);
            // 네모난 시야를 지면의 틀과 나란히 맞추기 위해 회전 대신 기울입니다.
            const size = uniforms.uAimSize.value * Math.SQRT2;
            beam.matrix.set(
                size, origin.x - scratch.x, 0, origin.x,
                0, origin.y - scratch.y, 0, origin.y,
                0, origin.z - scratch.z, size, origin.z,
                0, 0, 0, 1
            );
            beam.material.uniforms.uPower.value = thermal * 0.7;
            beam.visible = thermal > 0.02;

            smoke.visible = fire > 0.01;
            smoke.material.uniforms.uTime.value = time + 20;
            smoke.material.uniforms.uPower.value = fire;
            smoke.material.uniforms.uFront.value = uniforms.uFront.value;
            smoke.material.uniforms.uScale.value = canvas.height * 1.1;
        };
    });
}
