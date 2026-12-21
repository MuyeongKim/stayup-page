/**
 * 전체 활동의 3D 장면. 활동 사진을 최신순으로 비행경로에 세웁니다.
 * 배경의 지형과 경로는 연출이며 실제 활동 위치를 나타내지 않습니다.
 *
 * 진행도 정수 하나가 활동 하나이며 0이 가장 최근 활동입니다.
 */
import * as THREE from 'three';
import { clamp, createDrone, glslNoise, mix, smoothstep } from './parts.js';
import { runScene } from './runtime.js';

const STEP = 6.4;
const WIDTH = 4.8;
const HEIGHT = 3.6;
const FRAME = 0.09;
const LOAD_AHEAD = 5;
const TEAM_COLORS = { stayup: 0x3f9bff, firehawks: 0xff7a45 };

const stationX = (index) => Math.sin(index * 1.9 + 0.5) * 4.6;
const stationZ = (index) => -index * STEP;

function roundedPlane(width, height, radius) {
    const [x, y] = [width / 2, height / 2];
    const shape = new THREE.Shape();
    shape.moveTo(-x + radius, -y);
    shape.lineTo(x - radius, -y).quadraticCurveTo(x, -y, x, -y + radius);
    shape.lineTo(x, y - radius).quadraticCurveTo(x, y, x - radius, y);
    shape.lineTo(-x + radius, y).quadraticCurveTo(-x, y, -x, y - radius);
    shape.lineTo(-x, -y + radius).quadraticCurveTo(-x, -y, -x + radius, -y);
    const geometry = new THREE.ShapeGeometry(shape, 8);
    const { position, uv } = geometry.attributes;
    for (let index = 0; index < position.count; index += 1) {
        uv.setXY(index, position.getX(index) / width + 0.5, position.getY(index) / height + 0.5);
    }
    return geometry;
}

// 원본 비율이 달라도 같은 크기로 보이도록 가운데를 잘라 작은 텍스처로 만듭니다.
function photoTexture(image, compact) {
    const canvas = document.createElement('canvas');
    canvas.width = compact ? 640 : 960;
    canvas.height = canvas.width * HEIGHT / WIDTH;
    const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    canvas.getContext('2d').drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

function createGround() {
    const uniforms = { uFocus: { value: new THREE.Vector2() } };
    const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(130, 110).rotateX(-Math.PI / 2),
        new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            uniforms,
            vertexShader: 'varying vec2 vXZ; void main() { vec4 world = modelMatrix * vec4(position, 1.0); vXZ = world.xz; gl_Position = projectionMatrix * viewMatrix * world; }',
            fragmentShader: /* glsl */`
                varying vec2 vXZ;
                uniform vec2 uFocus;
                ${glslNoise}
                void main() {
                    float land = softNoise(vXZ * 0.07 + 40.0) * 0.72 + softNoise(vXZ * 0.17 + 90.0) * 0.28;
                    float away = distance(vXZ, uFocus);
                    float lines = isoLine(land * 15.0, 0.7) * 0.45 + isoLine(land * 3.0, 1.0) * 0.55;
                    vec3 color = mix(vec3(0.012, 0.05, 0.09), vec3(0.02, 0.1, 0.17), land);
                    color += vec3(0.16, 0.42, 0.62) * lines * (0.25 + 0.75 * exp(-away * 0.07));
                    color += vec3(0.04, 0.1, 0.15) * exp(-away * away * 0.035);
                    gl_FragColor = vec4(color, 1.0 - smoothstep(24.0, 54.0, away));
                    #include <colorspace_fragment>
                }
            `
        })
    );
    return { mesh, uniforms };
}

export function createScene(canvas, options) {
    const items = new Map();
    let order = [];
    let api = null;
    let pickAt = () => null;

    api = runScene(canvas, options, ({ scene, camera, compact }) => {
        const ground = createGround();
        scene.add(ground.mesh);

        const { drone, rotors, led } = createDrone();
        drone.scale.setScalar(0.62);
        scene.add(drone);

        // 사진 사이를 잇는 비행경로
        const dots = new THREE.InstancedMesh(
            new THREE.SphereGeometry(0.05, 8, 6),
            new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.8 }),
            90
        );
        dots.frustumCulled = false;
        scene.add(dots);

        const photoGeometry = roundedPlane(WIDTH, HEIGHT, 0.2);
        const frameGeometry = roundedPlane(WIDTH + FRAME * 2, HEIGHT + FRAME * 2, 0.28);
        const poleGeometry = new THREE.CylinderGeometry(0.022, 0.022, 1, 6).translate(0, 0.5, 0);
        const ringGeometry = new THREE.RingGeometry(0.34, 0.46, 40).rotateX(-Math.PI / 2);
        const eye = new THREE.Vector3();
        const aim = new THREE.Vector3();
        const matrix = new THREE.Matrix4();
        const raycaster = new THREE.Raycaster();
        const sway = new THREE.Vector2();
        let previousProgress = null;
        let bank = 0;

        function createItem(data) {
            const color = TEAM_COLORS[data.team] || TEAM_COLORS.stayup;
            const material = (extra) => new THREE.MeshBasicMaterial({ color, transparent: true, ...extra });
            const board = new THREE.Group();
            const frame = new THREE.Mesh(frameGeometry, material());
            const photo = new THREE.Mesh(photoGeometry, material({ color: 0x16334d }));
            frame.position.z = -0.03;
            photo.userData.id = data.id;
            board.add(frame, photo);
            const pole = new THREE.Mesh(poleGeometry, material());
            const ring = new THREE.Mesh(ringGeometry, material({ depthWrite: false }));
            const group = new THREE.Group();
            group.add(board, pole, ring);
            scene.add(group);
            return { data, group, board, frame, photo, pole, ring, slot: null, shown: 0, loading: false, loaded: 0 };
        }

        function loadPhoto(item) {
            item.loading = true;
            const image = new Image();
            image.decoding = 'async';
            image.onload = () => {
                item.photo.material.map = photoTexture(image, compact);
                item.photo.material.needsUpdate = true;
                item.ready = true;
                api?.refresh();
            };
            image.src = item.data.image;
        }

        pickAt = (ndc) => {
            raycaster.setFromCamera(ndc, camera);
            const boards = [...items.values()].filter((item) => item.group.visible && item.shown > 0.5);
            const [hit] = raycaster.intersectObjects(boards.map((item) => item.photo), false);
            return hit?.object.userData.id ?? null;
        };

        return ({ p, time, delta, pointer, wide }) => {
            // 멈춘 상태에서는 중간 과정 없이 바로 자리를 잡습니다.
            const settle = delta > 0 ? 1 - Math.exp(-delta * 5) : 1;
            const last = Math.max(0, order.length - 1);
            const position = clamp(p, 0, last);
            const speed = previousProgress === null || !delta ? 0 : (position - previousProgress) / delta;
            previousProgress = position;

            const base = Math.floor(position);
            const part = position - base;
            const focusX = mix(stationX(base), stationX(base + 1), smoothstep(part, 0, 1));
            const focusZ = -position * STEP;

            const follow = delta > 0 ? 1 - Math.exp(-delta * 3) : 1;
            sway.x = mix(sway.x, pointer.active ? pointer.ndc.x : 0, follow);
            sway.y = mix(sway.y, pointer.active ? pointer.ndc.y : 0, follow);
            const reach = wide ? 11.2 : 10.4;
            eye.set(focusX + sway.x * 0.9 + 0.7, 6.4 + sway.y * 0.45, focusZ + reach);
            aim.set(focusX + 0.1, 4.05, focusZ);
            camera.position.copy(eye);
            camera.lookAt(aim);

            order.forEach((id) => {
                if (!items.has(id.id)) items.set(id.id, createItem(id));
            });
            const slots = new Map(order.map((data, index) => [data.id, index]));

            for (const [id, item] of items) {
                const slot = slots.get(id);
                const wanted = slot !== undefined;
                item.shown += ((wanted ? 1 : 0) - item.shown) * settle;
                if (wanted) item.slot = item.slot === null ? slot : mix(item.slot, slot, settle);
                const away = item.slot - position;
                const inRange = away > -1 && away < 9;
                item.group.visible = item.shown > 0.01 && inRange;
                if (wanted && !item.loading && slot - position > -2 && slot - position < LOAD_AHEAD) loadPhoto(item);
                if (!item.group.visible) continue;

                item.loaded = item.ready ? (delta > 0 ? Math.min(1, item.loaded + delta * 2.5) : 1) : 0;
                // 지나간 사진은 옆으로 비켜 사라지고, 먼 사진은 어두워집니다.
                const passed = smoothstep(-away, 0.08, 0.72);
                const opacity = item.shown * (1 - passed) * (1 - smoothstep(away, 6, 8.6));
                const light = mix(1, 0.34, smoothstep(away, 0, 4.5));
                const lift = 4.05 + Math.max(0, away) * 0.62 + Math.sin(time * 0.9 + item.slot * 2.1) * 0.06;
                const height = mix(-2.4, lift, item.shown);
                item.group.position.set(stationX(item.slot) + passed * 3.4, 0, stationZ(item.slot));
                item.board.position.y = height;
                item.board.rotation.set(-0.17, clamp((focusX - item.group.position.x) * 0.05, -0.22, 0.22) + 0.05 - passed * 0.7, 0);
                item.pole.scale.y = Math.max(0.001, height - HEIGHT / 2);
                item.photo.material.color.set(0x16334d).lerp(new THREE.Color(1, 1, 1), item.loaded).multiplyScalar(light);
                item.frame.material.color.set(TEAM_COLORS[item.data.team] || TEAM_COLORS.stayup).multiplyScalar(light);
                item.photo.material.opacity = opacity;
                item.frame.material.opacity = opacity;
                item.pole.material.opacity = opacity * 0.6;
                item.ring.material.opacity = opacity;
                item.ring.scale.setScalar(1 + (away < 0.5 ? Math.sin(time * 2.4) * 0.12 : 0));
                item.ring.position.y = 0.03;
                // 먼 사진부터 그려야 투명한 가장자리가 자연스럽습니다.
                const layer = Math.round((20 - away) * 10);
                item.frame.renderOrder = layer;
                item.photo.renderOrder = layer + 1;
                item.pole.renderOrder = layer - 1;
            }

            ground.mesh.position.set(focusX, 0, focusZ - 22);
            ground.uniforms.uFocus.value.set(focusX, focusZ);

            for (let index = 0; index < dots.count; index += 1) {
                const at = Math.max(0, Math.floor(position * 10) / 10) + index * 0.1;
                const from = Math.floor(at);
                const x = mix(stationX(from), stationX(from + 1), smoothstep(at - from, 0, 1));
                const size = at <= last ? 1 - smoothstep(at - position, 4, 8.5) * 0.6 : 0;
                matrix.makeScale(size, size, size).setPosition(x, 0.06, -at * STEP);
                dots.setMatrixAt(index, matrix);
            }
            dots.instanceMatrix.needsUpdate = true;

            // 드론은 지금 보는 사진 위에서 앞서 갑니다.
            bank = mix(bank, clamp(speed * 0.16, -0.5, 0.5), follow);
            drone.position.set(
                focusX + (wide ? 2.9 : -1.5) + Math.sin(time * 0.7) * 0.12,
                (wide ? 6.35 : 6.0) + Math.sin(time * 1.3) * 0.1,
                focusZ + 0.75
            );
            drone.rotation.set(-bank * 0.8 + 0.16, 0.55 + Math.sin(time * 0.5) * 0.08, bank * 0.5, 'YXZ');
            rotors.forEach((rotor) => { rotor.rotation.y += rotor.userData.direction * delta * 34; });
            led.color.setHex(TEAM_COLORS[order[Math.round(position)]?.team] || 0xffd9a0);
        };
    });

    return {
        ...api,
        // 필터 결과에 맞춰 사진을 다시 세웁니다.
        setItems(next) {
            order = next;
            api.refresh();
        },
        pick(x, y) {
            return pickAt(new THREE.Vector2((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2));
        }
    };
}
