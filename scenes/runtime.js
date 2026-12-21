/** 3D 장면의 화면 크기, 반복 그리기, 멈춤, 포인터를 처리하는 공통 틀. */
import * as THREE from 'three';

/**
 * build({ scene, camera, compact })는 매 장면을 갱신하는 함수를 돌려줍니다.
 * p는 스크롤 진행도이며 정수 하나가 이야기 한 단락에 해당합니다.
 */
export function runScene(canvas, { still: startStill = false, onContextLost, lastChapter = 3 } = {}, build) {
    let still = startStill;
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

    const state = { progress: 0, target: 0, time: 0, paused: false, visible: true, width: 0, height: 0 };
    const pointer = { active: false, ndc: new THREE.Vector2() };
    const idlePointer = { active: false, ndc: pointer.ndc };
    const update = build({ scene, camera, compact });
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

    function render(delta) {
        update({
            p: state.progress,
            time: state.time,
            delta,
            still,
            pointer: state.paused ? idlePointer : pointer,
            wide: state.width > 980
        });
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
        start() {
            still = false;
            schedule();
        },
        setProgress(value) {
            state.target = THREE.MathUtils.clamp(value, 0, lastChapter);
            if (still) {
                state.progress = state.target;
                render(0);
            } else schedule();
        },
        // 멈춘 화면에도 바뀐 내용을 반영합니다.
        refresh() {
            if (!disposed && (still || state.paused)) render(0);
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
