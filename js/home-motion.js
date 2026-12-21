/**
 * 홈의 움직임. 이 파일이 실패해도 글·사진·링크는 그대로 이용할 수 있습니다.
 */
const root = document.documentElement;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function initStory() {
    const story = document.getElementById('story');
    const canvas = document.getElementById('storyCanvas');
    const toggle = document.getElementById('storyToggle');
    if (!story || !canvas) return;

    const fallBack = () => {
        root.classList.remove('story-live');
        story.classList.remove('is-ready');
        if (toggle) toggle.hidden = true;
    };
    // 첫 화면에서 story-live가 붙지 않았다면 정지 화면 한 장만 그립니다.
    const live = root.classList.contains('story-live');
    if (!('WebGL2RenderingContext' in window) || !('ResizeObserver' in window)) {
        fallBack();
        return;
    }

    import('./hero-scene.js?v=2026122101').then(({ createHeroScene }) => {
        const scene = createHeroScene(canvas, { still: !live, onContextLost: fallBack });
        story.classList.add('is-ready');
        if (!live) return;

        const chapters = [...story.querySelectorAll('.chapter')];
        let framePending = false;
        const readProgress = () => {
            framePending = false;
            const stage = canvas.getBoundingClientRect();
            // 넓은 화면은 글이 가운데, 좁은 화면은 글 아랫부분이 보일 때 장면을 맞춥니다.
            const narrow = window.innerWidth <= 980;
            const middle = window.innerHeight - stage.height / 2;
            const centers = chapters.map((chapter) => {
                const box = chapter.getBoundingClientRect();
                return narrow ? box.bottom - 84 - (window.innerHeight - 40) : box.top + box.height / 2 - middle;
            });
            centers[0] = Math.min(centers[0], -window.scrollY);
            let progress = 0;
            for (let index = 0; index < centers.length - 1; index += 1) {
                const span = centers[index + 1] - centers[index];
                progress += Math.min(1, Math.max(0, -centers[index] / span));
            }
            scene.setProgress(progress);
        };
        const requestProgress = () => {
            if (framePending) return;
            framePending = true;
            window.requestAnimationFrame(readProgress);
        };
        window.addEventListener('scroll', requestProgress, { passive: true });
        window.addEventListener('resize', requestProgress, { passive: true });
        readProgress();

        const track = (event) => {
            const box = canvas.getBoundingClientRect();
            scene.setPointer(event.clientX - box.left, event.clientY - box.top);
        };
        story.addEventListener('pointermove', track, { passive: true });
        story.addEventListener('pointerdown', track, { passive: true });
        story.addEventListener('pointerleave', () => scene.clearPointer());

        let onScreen = true;
        const syncVisibility = () => scene.setVisible(onScreen && !document.hidden);
        new IntersectionObserver(([entry]) => {
            onScreen = entry.isIntersecting;
            syncVisibility();
        }).observe(story);
        document.addEventListener('visibilitychange', syncVisibility);

        if (toggle) {
            let paused = false;
            const setPaused = (next) => {
                paused = next;
                scene.setPaused(paused);
                toggle.textContent = paused ? '움직임 다시 켜기' : '움직임 멈추기';
            };
            toggle.hidden = false;
            toggle.addEventListener('click', () => setPaused(!paused));
            reducedMotion.addEventListener('change', (event) => { if (event.matches) setPaused(true); });
        }
    }).catch((error) => {
        console.warn('[첫 화면 3D] 장면을 불러오지 못해 기본 화면을 표시합니다.', error);
        fallBack();
    });
}

function initEquipmentDemo() {
    const demo = document.getElementById('equipDemo');
    if (!demo) return;
    const steps = [...demo.querySelectorAll('.equip-step')];
    const screens = [...demo.querySelectorAll('.equip-screen')];
    const select = (step) => {
        steps.forEach((button) => button.setAttribute('aria-pressed', String(button === step)));
        screens.forEach((screen) => { screen.hidden = screen.dataset.step !== step.dataset.step; });
    };
    steps.forEach((button) => {
        button.disabled = false;
        button.addEventListener('click', () => select(button));
    });
}

function initTilt() {
    if (reducedMotion.matches || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    document.querySelectorAll('.team-card').forEach((card) => {
        card.addEventListener('pointermove', (event) => {
            const box = card.getBoundingClientRect();
            const x = (event.clientX - box.left) / box.width - 0.5;
            const y = (event.clientY - box.top) / box.height - 0.5;
            card.style.setProperty('--tilt-x', `${(-y * 5).toFixed(2)}deg`);
            card.style.setProperty('--tilt-y', `${(x * 6).toFixed(2)}deg`);
        });
        card.addEventListener('pointerleave', () => {
            card.style.removeProperty('--tilt-x');
            card.style.removeProperty('--tilt-y');
        });
    });
}

initStory();
initEquipmentDemo();
initTilt();
