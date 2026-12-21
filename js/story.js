/**
 * 첫 화면 3D 이야기의 스크롤, 포인터, 움직임 버튼.
 * 이 파일이 실패해도 글·사진·링크는 그대로 이용할 수 있습니다.
 */
const root = document.documentElement;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const MOTION_KEY = 'story-motion';

// 기기에서 애니메이션을 꺼 두었어도 방문자가 직접 켠 선택을 기억합니다.
function rememberMotion(on) {
    try {
        if (on) window.localStorage.setItem(MOTION_KEY, 'on');
        else window.localStorage.removeItem(MOTION_KEY);
    } catch {
        // 저장할 수 없는 브라우저에서는 이번 방문에만 적용합니다.
    }
}

function connectScroll(scene, { canvas, chapters }) {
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
}

function connectScene(scene, { story, canvas, chapters }) {
    if (chapters.length > 1) connectScroll(scene, { canvas, chapters });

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
}

// 스크롤 이야기가 아닌 장면은 onScene에서 진행도를 직접 움직입니다.
export function initStory(loadScene, onScene) {
    const story = document.querySelector('.story');
    const canvas = document.getElementById('storyCanvas');
    const toggle = document.getElementById('storyToggle');
    const status = document.getElementById('storyStatus');
    if (!story || !canvas || !toggle) return;
    const chapters = [...story.querySelectorAll('.chapter')];

    // 3D를 쓸 수 없으면 현장 사진과 이유를 보여줍니다.
    const fallBack = () => {
        root.classList.remove('story-live');
        story.classList.remove('is-ready');
        story.classList.add('is-fallback');
        toggle.hidden = true;
        if (status) status.hidden = false;
    };
    if (!('WebGL2RenderingContext' in window) || !('ResizeObserver' in window)) {
        fallBack();
        return;
    }

    let started = root.classList.contains('story-live');
    loadScene().then(({ createScene }) => {
        const scene = createScene(canvas, {
            still: !started,
            onContextLost: fallBack,
            lastChapter: onScene ? Infinity : chapters.length - 1
        });
        story.classList.add('is-ready');

        let paused = !started;
        const showState = () => { toggle.textContent = paused ? '움직임 켜기' : '움직임 멈추기'; };
        const setPaused = (next) => {
            paused = next;
            scene.setPaused(paused);
            showState();
        };
        onScene?.(scene, { story, canvas });
        if (started) connectScene(scene, { story, canvas, chapters });
        showState();
        toggle.hidden = false;
        toggle.addEventListener('click', () => {
            if (!started) {
                started = true;
                root.classList.add('story-live');
                scene.start();
                connectScene(scene, { story, canvas, chapters });
            }
            setPaused(!paused);
            if (reducedMotion.matches) rememberMotion(!paused);
        });
        reducedMotion.addEventListener('change', (event) => {
            if (event.matches && started) setPaused(true);
        });
    }).catch((error) => {
        console.warn('[첫 화면 3D] 장면을 불러오지 못해 기본 화면을 표시합니다.', error);
        fallBack();
    });
}
