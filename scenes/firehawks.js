/**
 * FireHawks 소개의 3D 장면. 이해를 돕는 연출이며 실제 경기 규격이나 기록을 나타내지 않습니다.
 *
 * 0 골문 앞 비행 → 1 경기장 전체 → 2 정밀 조종 → 3 순간 판단 → 4 팀 커뮤니케이션
 */
import * as THREE from 'three';
import { clamp, createBeam, createCage, createDrone, cylinderBetween, mix, smoothstep } from './parts.js';
import { runScene } from './runtime.js';

const GOAL_X = 10;
const GOAL_Y = 3.2;
const RING = 1.75;
const TEAM = 5;
const POSTS = [-5, -2.5, 0, 2.5, 5];
const TRAIL = 46;

const wave = (value) => Math.sin(value);
const ease = (value) => value * value * (3 - 2 * value);

function createField() {
    const field = new THREE.Group();
    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(70, 50).rotateX(-Math.PI / 2),
        new THREE.ShaderMaterial({
            transparent: true,
            vertexShader: 'varying vec2 vXZ; void main() { vXZ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: /* glsl */`
                varying vec2 vXZ;
                float stroke(float d) { return 1.0 - smoothstep(0.05, 0.05 + fwidth(d) * 1.5, abs(d)); }
                void main() {
                    vec2 q = abs(vXZ) - vec2(13.0, 6.5);
                    float box = max(q.x, q.y);
                    float inside = 1.0 - smoothstep(-0.02, 0.02, box);
                    vec2 tile = abs(fract(vXZ / 1.625 - 0.5) - 0.5) / fwidth(vXZ / 1.625);
                    vec3 color = mix(vec3(0.004, 0.011, 0.02), vec3(0.016, 0.04, 0.066), inside);
                    color += vec3(0.02, 0.05, 0.08) * (1.0 - smoothstep(0.0, 1.0, min(tile.x, tile.y))) * inside * 0.7;
                    float line = stroke(box) + (stroke(vXZ.x) + stroke(length(vXZ) - 2.4)) * inside;
                    line += stroke(max(abs(abs(vXZ.x) - 13.0) - 4.0, abs(vXZ.y) - 3.6)) * inside;
                    color = mix(color, vec3(0.62, 0.72, 0.8), clamp(line, 0.0, 1.0) * 0.75);
                    float ours = exp(-distance(vXZ, vec2(10.0, 0.0)) * 0.42);
                    float theirs = exp(-distance(vXZ, vec2(-10.0, 0.0)) * 0.42);
                    color += vec3(0.75, 0.17, 0.04) * ours * 0.5 + vec3(0.05, 0.3, 0.6) * theirs * 0.5;
                    float fade = 1.0 - smoothstep(14.0, 24.0, length(vXZ * vec2(0.8, 1.15)));
                    gl_FragColor = vec4(color, fade);
                    #include <colorspace_fragment>
                }
            `
        })
    );
    field.add(floor);

    // 그물벽
    const points = [];
    const wall = (ax, az, bx, bz) => {
        const steps = Math.round(Math.hypot(bx - ax, bz - az) / 1.3);
        for (let step = 0; step <= steps; step += 1) {
            const x = mix(ax, bx, step / steps);
            const z = mix(az, bz, step / steps);
            points.push(x, 0, z, x, 6.5, z);
        }
        for (let y = 0; y <= 6.5; y += 1.3) points.push(ax, y, az, bx, y, bz);
    };
    wall(-13, -6.5, 13, -6.5);
    wall(-13, -6.5, -13, 6.5);
    wall(13, -6.5, 13, 6.5);
    const net = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)),
        new THREE.LineBasicMaterial({ color: 0x7fa6c4, transparent: true, opacity: 0.17, depthWrite: false })
    );
    field.add(net);
    return field;
}

function createGoal(x, color, emissive) {
    const goal = new THREE.Group();
    const material = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.8, roughness: 0.6 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(RING, 0.15, 18, 80).rotateY(Math.PI / 2), material);
    const glow = new THREE.Mesh(
        new THREE.RingGeometry(0.4, 3.2, 80).rotateY(Math.PI / 2),
        new THREE.ShaderMaterial({
            transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
            uniforms: { uColor: { value: new THREE.Color(emissive) }, uPulse: { value: 0 } },
            vertexShader: 'varying float vR; void main() { vR = length(position.yz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: `uniform vec3 uColor; uniform float uPulse; varying float vR;
                void main() {
                    float a = exp(-abs(vR - ${RING.toFixed(2)}) * mix(4.2, 1.6, uPulse)) * (0.36 + uPulse * 0.6);
                    a *= smoothstep(0.4, 1.0, vR) * (1.0 - smoothstep(2.3, 3.2, vR));
                    gl_FragColor = vec4(uColor, a);
                    #include <colorspace_fragment>
                }`
        })
    );
    const steel = new THREE.MeshStandardMaterial({ color: 0x4d5c6b, roughness: 0.6 });
    const post = cylinderBetween(new THREE.Vector3(0, -GOAL_Y, 0), new THREE.Vector3(0, -RING, 0), 0.07, steel);
    goal.add(ring, glow, post);
    goal.position.set(x, GOAL_Y, 0);
    return { goal, material, pulse: glow.material.uniforms.uPulse };
}

// 멀리 보이는 공: 보호 골격 안에 기체를 단순하게 넣습니다.
function createLiteBall(color, emissive) {
    const ball = new THREE.Group();
    const cage = createCage(1, color, emissive);
    const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 16, 12).scale(1.3, 0.6, 1.3),
        new THREE.MeshStandardMaterial({ color: 0x26313d, emissive, emissiveIntensity: 0.35, roughness: 0.5 })
    );
    const disc = new THREE.MeshBasicMaterial({ color: 0xb9d2e4, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const plate = new THREE.CircleGeometry(0.25, 20).rotateX(-Math.PI / 2);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const rotor = new THREE.Mesh(plate, disc);
        rotor.position.set(x * 0.38, 0.12, z * 0.38);
        ball.add(rotor);
    }
    ball.add(cage, core);
    ball.userData.cage = cage;
    return ball;
}

/* ---------- 단락별 공의 자리 ---------- */

// 상대 사이의 빈틈을 지나 골문으로 가는 길
function attackPath(s, target) {
    return target.set(
        mix(-4, GOAL_X + 2.2, s),
        mix(2.4, GOAL_Y, ease(clamp(s * 1.5, 0, 1))) + wave(s * 9) * 0.12,
        wave(s * Math.PI * 2.2) * 2.7 * (1 - ease(clamp((s - 0.45) / 0.38, 0, 1)))
    );
}

const HUDDLES = [
    [[4.6, 0], [1.2, -3], [1.2, 3], [-3, -1.9], [-3, 1.9]],
    [[3, -2.6], [4.4, 1.4], [0, 3.4], [-2, -0.4], [-4.6, 2.4]],
    [[5, 2.2], [2.2, -1.2], [-0.6, 3], [-1.6, -3.2], [-4.4, 0]]
];

function huddle(member, time, target) {
    const beat = time / 3.6;
    const now = Math.floor(beat) % HUDDLES.length;
    const next = (now + 1) % HUDDLES.length;
    const move = ease(clamp(((beat % 1) - 0.35) / 0.5, 0, 1));
    const [ax, az] = HUDDLES[now][member];
    const [bx, bz] = HUDDLES[next][member];
    return target.set(mix(ax, bx, move), 2.4 + wave(time * 1.6 + member) * 0.14, mix(az, bz, move));
}

function placeTeam(chapter, member, time, target) {
    if (chapter === 4) {
        huddle(member, time, target);
        return 1;
    }
    if (chapter === 1) {
        const spot = [2, -1, -1.5, -6, -8.5][member];
        target.set(
            spot + wave(time * 0.7 + member * 1.9) * 2.6,
            2.6 + wave(time * 0.9 + member * 2.3) * 1.2,
            wave(time * 0.55 + member * 2.6) * 4.2
        );
        return 1;
    }
    if (chapter === 2) {
        const x = wave(time * 0.42) * 7;
        target.set(x, 2.1 + wave(time * 1.7) * 0.1, 1.45 * Math.cos((Math.PI * (x + 5)) / 2.5));
        return member === 0 ? 1 : 0;
    }
    if (chapter === 3) {
        attackPath((time / 5.2) % 1, target);
        return member === 0 ? 1 : 0;
    }
    target.set(GOAL_X - 3, GOAL_Y, 0);
    return member === 0 ? 1 : 0;
}

function placeRival(chapter, member, time, target) {
    if (chapter === 1) {
        const spot = [-1.5, 3, 4.5, 6.5, 8.4][member];
        target.set(
            spot + wave(time * 0.6 + member * 2.2) * 1.9,
            2.7 + wave(time * 0.8 + member * 1.7) * 1.2,
            wave(time * 0.62 + member * 1.4 + 2) * 4.2
        );
        return 1;
    }
    if (chapter === 3) {
        const s = [0.24, 0.5, 0.68][member] ?? 0;
        attackPath(s, target);
        const side = [-1, 1, -1][member] ?? 1;
        target.z += side * (2.3 + wave(time * 1.1 + member * 2) * 0.35);
        return member < 3 ? 1 : 0;
    }
    target.set(3, 2.5, 0);
    return 0;
}

const SHOTS = [
    { camera: [5.4, 4.5, 11.6], look: [9.6, 3, 0] },
    { camera: [-5, 13, 26], look: [0.6, 1.6, 0] },
    { camera: [-1.8, 7.8, 16.4], look: [0.4, 1.9, 0] },
    { camera: [-9.4, 6.4, 5.6], look: [5, 2.5, -0.4] },
    { camera: [-1.5, 17, 10.5], look: [0, 1.5, 0] }
].map(({ camera, look }) => ({ camera: new THREE.Vector3(...camera), look: new THREE.Vector3(...look) }));

export function createScene(canvas, options) {
    return runScene(canvas, options, ({ scene, camera, compact }) => {
        scene.add(createField());
        const home = createGoal(GOAL_X, 0xa3441c, 0xff6a2a);
        const away = createGoal(-GOAL_X, 0x1f5c8f, 0x3fa4f0);
        scene.add(home.goal, away.goal);

        const lead = new THREE.Group();
        const { drone, rotors, led } = createDrone();
        led.color.set(0xff6a2a);
        const leadCage = createCage(2.35);
        const leadBody = new THREE.Group();
        leadBody.add(drone, leadCage);
        leadBody.scale.setScalar(1 / 2.35);
        lead.add(leadBody);
        const ours = [lead, ...Array.from({ length: TEAM - 1 }, () => createLiteBall(0xff8a4c, 0xd8481a))];
        const rivals = Array.from({ length: TEAM }, () => createLiteBall(0x7cc4f5, 0x1f6fb0));
        scene.add(...ours, ...rivals);

        const slalom = new THREE.Group();
        const pole = new THREE.MeshStandardMaterial({ color: 0xdfe8ef, emissive: 0x6f8ba0, emissiveIntensity: 0.4, roughness: 0.5 });
        POSTS.forEach((x) => {
            const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.4, 16).translate(0, 2.2, 0), pole);
            mesh.position.x = x;
            slalom.add(mesh);
        });
        scene.add(slalom);

        const dot = new THREE.SphereGeometry(1, 10, 8);
        const trail = new THREE.InstancedMesh(dot, new THREE.MeshBasicMaterial({ color: 0xff8a4c, transparent: true, opacity: 0.75 }), TRAIL);
        const guide = new THREE.InstancedMesh(dot, new THREE.MeshBasicMaterial({ color: 0xffd9c2 }), 34);
        const link = new THREE.InstancedMesh(
            new THREE.CylinderGeometry(0.035, 0.035, 1, 8),
            new THREE.MeshBasicMaterial({ color: 0xffb18f, transparent: true, opacity: 0.8 }), TEAM
        );
        const pulses = new THREE.InstancedMesh(dot, new THREE.MeshBasicMaterial({ color: 0xffffff }), TEAM);
        [trail, guide, link, pulses].forEach((mesh) => { mesh.frustumCulled = false; scene.add(mesh); });

        const lamps = [-7, 0, 7].map((x) => {
            const lamp = createBeam(compact ? 32 : 48);
            lamp.position.set(x, 12, -2);
            lamp.scale.set(4.6, 12, 4.6);
            lamp.material.uniforms.uPower.value = 0.15;
            scene.add(lamp);
            return lamp;
        });

        const raycaster = new THREE.Raycaster();
        const flightPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
        const steer = new THREE.Vector3(GOAL_X - 3, GOAL_Y, 0);
        const wanted = new THREE.Vector3();
        const look = new THREE.Vector3();
        const from = new THREE.Vector3();
        const to = new THREE.Vector3();
        const scratch = new THREE.Vector3();
        const direction = new THREE.Vector3();
        const up = new THREE.Vector3(0, 1, 0);
        const matrix = new THREE.Matrix4();
        const rotation = new THREE.Quaternion();
        const size = new THREE.Vector3();
        const lean = new THREE.Vector2();
        const links = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 4]];
        let pulse = 0;
        let lastX = steer.x;

        const place = (mesh, index, position, scale) => {
            matrix.compose(position, rotation.identity(), size.setScalar(Math.max(scale, 0.0001)));
            mesh.setMatrixAt(index, matrix);
        };

        return ({ p, time, delta, still, pointer, wide }) => {
            const index = Math.min(SHOTS.length - 2, Math.floor(p));
            const blend = smoothstep(p - index, 0.12, 0.88);
            const follow = still ? 1 : 1 - Math.exp(-delta * 5);
            const near = (chapter) => clamp(1 - Math.abs(p - chapter) * 1.7, 0, 1);

            camera.position.lerpVectors(SHOTS[index].camera, SHOTS[index + 1].camera, blend);
            look.lerpVectors(SHOTS[index].look, SHOTS[index + 1].look, blend);
            if (!wide) camera.position.sub(look).multiplyScalar(1.12 + 0.24 * smoothstep(p, 0.2, 1)).add(look);
            camera.lookAt(look);
            camera.updateMatrixWorld();

            // 첫 장면에서는 포인터가 공을 조종합니다.
            wanted.set(GOAL_X - 0.6 + wave(time * 0.8 - 1.2) * 3.1, GOAL_Y + wave(time * 1.6) * 0.14, 0);
            if (pointer.active && p < 0.6) {
                raycaster.setFromCamera(pointer.ndc, camera);
                if (raycaster.ray.intersectPlane(flightPlane, scratch)) {
                    wanted.set(clamp(scratch.x, 5, 12.4), clamp(scratch.y, 1.2, 5.6), 0);
                }
            }
            steer.lerp(wanted, still ? 1 : follow * 0.8);

            ours.forEach((ball, member) => {
                const scaleA = placeTeam(index, member, time, from);
                const scaleB = placeTeam(index + 1, member, time, to);
                if (index === 0 && member === 0) from.copy(steer);
                from.lerp(to, blend);
                const scale = mix(scaleA, scaleB, blend);
                if (member === 0) {
                    const lap = (time / 5.2) % 1;
                    const attack = near(3) > 0 ? smoothstep(lap, 0, 0.06) * (1 - smoothstep(lap, 0.94, 1)) : 1;
                    const speed = delta > 0 ? 1 / Math.max(delta, 0.008) : 0;
                    scratch.subVectors(from, ball.position);
                    if (scratch.length() > 3) scratch.set(0, 0, 0);
                    lean.x = mix(lean.x, clamp(scratch.x * speed * 0.05, -0.42, 0.42), follow);
                    lean.y = mix(lean.y, clamp(scratch.z * speed * 0.05, -0.42, 0.42), follow);
                    drone.rotation.set(lean.y, -Math.PI / 2, -lean.x, 'YXZ');
                    leadCage.rotation.set(time * 0.3 + from.z * 0.4, time * 0.18, -from.x * 0.45);
                    ball.scale.setScalar(Math.max(0.001, mix(1, attack, near(3))) * mix(1, 0.86, smoothstep(p, 0.3, 1)));
                } else {
                    ball.scale.setScalar(Math.max(0.001, scale * 0.86));
                    ball.userData.cage.rotation.set(time * 0.4 + member, time * 0.3, member);
                }
                ball.visible = scale > 0.01;
                ball.position.copy(from);
            });
            rivals.forEach((ball, member) => {
                const scaleA = placeRival(index, member, time, from);
                const scaleB = placeRival(index + 1, member, time, to);
                if (scaleA === 0) from.copy(to);
                if (scaleB === 0) to.copy(from);
                const scale = mix(scaleA, scaleB, blend);
                ball.position.copy(from).lerp(to, blend);
                ball.scale.setScalar(Math.max(0.001, scale * 0.86));
                ball.visible = scale > 0.01;
                ball.userData.cage.rotation.set(time * 0.35 + member, time * 0.4, member);
            });
            rotors.forEach((rotor) => { rotor.rotation.y += rotor.userData.direction * delta * 34; });

            // 링을 통과하면 골문이 밝아집니다.
            const ball = lead.position;
            const crossed = (lastX - GOAL_X) * (ball.x - GOAL_X) < 0 && Math.abs(ball.x - lastX) < 2;
            if (crossed && Math.hypot(ball.y - GOAL_Y, ball.z) < RING - 0.7) pulse = 1;
            lastX = ball.x;
            pulse *= Math.exp(-delta * 1.8);
            home.pulse.value = pulse;
            home.material.emissiveIntensity = 0.8 + pulse * 1.1;

            const rivalGoal = 1 - smoothstep(p, 1.35, 1.8);
            away.goal.scale.setScalar(Math.max(0.001, rivalGoal));
            away.goal.visible = rivalGoal > 0.01;

            const precise = near(2);
            slalom.visible = precise > 0.01;
            slalom.scale.y = Math.max(0.001, ease(precise));
            trail.visible = precise > 0.01;
            if (trail.visible) {
                for (let step = 0; step < TRAIL; step += 1) {
                    placeTeam(2, 0, time - 0.55 - step * 0.055, scratch);
                    place(trail, step, scratch, 0.1 * (1 - step / TRAIL) * precise);
                }
                trail.instanceMatrix.needsUpdate = true;
            }

            const decide = near(3);
            guide.visible = decide > 0.01;
            if (guide.visible) {
                const lap = (time / 5.2) % 1;
                for (let step = 0; step < guide.count; step += 1) {
                    const s = step / (guide.count - 1);
                    attackPath(s, scratch);
                    place(guide, step, scratch, s > lap + 0.07 ? 0.075 * decide : 0);
                }
                guide.instanceMatrix.needsUpdate = true;
            }

            const talk = near(4);
            link.visible = talk > 0.01;
            pulses.visible = link.visible;
            if (link.visible) {
                links.forEach(([a, b], step) => {
                    from.copy(ours[a].position);
                    to.copy(ours[b].position);
                    direction.subVectors(to, from);
                    const length = direction.length();
                    rotation.setFromUnitVectors(up, direction.normalize());
                    scratch.copy(from).add(to).multiplyScalar(0.5);
                    matrix.compose(scratch, rotation, size.set(talk, Math.max(0.001, length - 1.7), talk));
                    link.setMatrixAt(step, matrix);
                    const travel = (time * 0.7 + step * 0.37) % 1;
                    scratch.copy(from).addScaledVector(direction, 0.85 + travel * (length - 1.7));
                    place(pulses, step, scratch, 0.13 * talk * Math.sin(travel * Math.PI));
                });
                link.instanceMatrix.needsUpdate = true;
                pulses.instanceMatrix.needsUpdate = true;
            }
            lamps.forEach((lamp) => { lamp.material.uniforms.uPower.value = 0.15 * (1 - talk * 0.8); });
        };
    });
}
