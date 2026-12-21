/**
 * 홈의 움직임: 3D 이야기, 장비 관리 앱 체험, 팀 카드 기울임.
 */
import { initStory } from './story.js?v=2026122103';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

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

initStory(() => import('./scenes/home.js?v=2026122103'));
initEquipmentDemo();
initTilt();
