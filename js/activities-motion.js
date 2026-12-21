/** 전체 활동 첫 화면: 목록에 보이는 활동을 3D 비행경로에 세우고 넘겨 봅니다. */
import { initStory } from './story.js?v=2026122104';

const grid = document.getElementById('activities-grid');
const ui = Object.fromEntries(['flight', 'flightTeam', 'flightDate', 'flightLink', 'flightNewer', 'flightOlder', 'flightPosition']
    .map((id) => [id, document.getElementById(id)]));

// 필터가 적용된 카드 목록을 그대로 읽어 두 화면이 항상 같은 활동을 보여줍니다.
function readCards() {
    return [...grid.querySelectorAll('.activity-card')].map((card) => ({
        id: card.id,
        team: card.dataset.team,
        image: card.querySelector('.activity-media img')?.getAttribute('src') || '',
        title: card.querySelector('h3')?.textContent.trim() || '',
        date: card.querySelector('time')?.textContent.trim() || ''
    }));
}

function connectFlight(scene, { story, canvas }) {
    let items = [];
    let focus = 0;
    let shown = '';

    const showCurrent = () => {
        const index = Math.round(focus);
        const item = items[index];
        ui.flight.hidden = !item;
        if (!item) return;
        // 키보드 초점을 잃지 않도록 disabled 대신 aria-disabled를 씁니다.
        ui.flightNewer.setAttribute('aria-disabled', String(index === 0));
        ui.flightOlder.setAttribute('aria-disabled', String(index === items.length - 1));
        ui.flightPosition.textContent = `${index + 1} / ${items.length}`;
        const key = `${item.id}|${item.date}|${item.title}`;
        if (key === shown) return;
        shown = key;
        ui.flight.dataset.team = item.team;
        ui.flightTeam.textContent = item.team === 'firehawks' ? 'FireHawks' : 'Stay-Up';
        ui.flightDate.textContent = item.date;
        ui.flightLink.textContent = item.title;
        ui.flightLink.href = `#${item.id}`;
    };
    const moveTo = (value) => {
        focus = Math.min(Math.max(value, 0), Math.max(0, items.length - 1));
        scene.setProgress(focus);
        showCurrent();
    };
    const syncItems = () => {
        const next = readCards();
        const signature = (list) => list.map((item) => `${item.id}|${item.image}|${item.title}|${item.date}`).join('\n');
        if (signature(next) === signature(items)) return;
        const sameList = next.map((item) => item.id).join() === items.map((item) => item.id).join();
        items = next;
        scene.setItems(items);
        moveTo(sameList ? focus : 0);
    };

    ui.flightNewer.addEventListener('click', () => moveTo(Math.round(focus) - 1));
    ui.flightOlder.addEventListener('click', () => moveTo(Math.round(focus) + 1));

    let drag = null;
    const point = (event) => {
        const box = canvas.getBoundingClientRect();
        return [event.clientX - box.left, event.clientY - box.top];
    };
    canvas.addEventListener('pointerdown', (event) => {
        if (!event.isPrimary || event.button !== 0) return;
        drag = { x: event.clientX, focus, moved: false };
        canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
        if (!event.isPrimary) return;
        if (!drag) {
            canvas.style.cursor = scene.pick(...point(event)) ? 'pointer' : 'grab';
            return;
        }
        const distance = event.clientX - drag.x;
        if (Math.abs(distance) > 8) drag.moved = true;
        if (!drag.moved) return;
        canvas.style.cursor = 'grabbing';
        moveTo(drag.focus - distance / Math.min(200, canvas.clientWidth * 0.32));
    });
    canvas.addEventListener('pointerup', (event) => {
        if (!drag) return;
        const { moved } = drag;
        drag = null;
        canvas.style.cursor = 'grab';
        if (moved) {
            moveTo(Math.round(focus));
            return;
        }
        const index = items.findIndex((item) => item.id === scene.pick(...point(event)));
        if (index < 0) return;
        // 뒤쪽 사진은 앞으로 가져오고, 앞에 있는 사진은 기록으로 이동합니다.
        if (index === Math.round(focus)) ui.flightLink.click();
        else moveTo(index);
    });
    canvas.addEventListener('pointercancel', () => {
        if (!drag) return;
        drag = null;
        moveTo(Math.round(focus));
    });

    new MutationObserver(syncItems).observe(grid, { childList: true });
    syncItems();
    story.classList.add('has-flight');
}

if (grid && Object.values(ui).every(Boolean)) {
    initStory(() => import('./scenes/activities.js?v=2026122104'), connectFlight);
}
