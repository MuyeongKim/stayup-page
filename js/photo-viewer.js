/** 활동 사진 크게 보기. 카드의 대표 사진과 추가 사진(data-photos)을 슬라이드로 보여줍니다. */
(function initializePhotoViewer() {
    'use strict';

    const LIST_IDS = ['latest-activities-list', 'stayup-activities-list', 'firehawks-records-list', 'activities-grid'];
    const lists = LIST_IDS.map((id) => document.getElementById(id)).filter(Boolean);
    if (!lists.length || !('HTMLDialogElement' in window)) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let viewer = null;
    let photos = [];
    let current = 0;

    function readPhotos(card) {
        const cover = card.querySelector('img');
        if (!cover) return [];
        const title = card.querySelector('h3')?.textContent.trim() || '활동';
        let extras = [];
        try {
            extras = JSON.parse(card.dataset.photos || '[]');
        } catch {
            // 추가 사진 정보가 잘못되어도 대표 사진은 볼 수 있게 합니다.
        }
        return [
            { src: cover.dataset.full || cover.getAttribute('src'), alt: cover.alt, width: cover.getAttribute('width'), height: cover.getAttribute('height') },
            ...extras.map((photo, index) => ({
                src: photo.image, alt: photo.imageAlt || `${title} 사진 ${index + 2}`, width: photo.imageWidth, height: photo.imageHeight
            }))
        ];
    }

    function element(tag, className, text = '') {
        const node = document.createElement(tag);
        node.className = className;
        if (text) node.textContent = text;
        return node;
    }

    function createViewer() {
        const dialog = element('dialog', 'photo-viewer');
        dialog.setAttribute('aria-labelledby', 'photo-viewer-title');
        const heading = element('div', 'photo-viewer-heading');
        const title = element('h2', 'photo-viewer-title');
        title.id = 'photo-viewer-title';
        const date = element('p', 'photo-viewer-date');
        heading.append(title, date);
        const close = element('button', 'photo-viewer-close', '닫기');
        const track = element('div', 'photo-viewer-track');
        track.tabIndex = -1;
        const previous = element('button', 'photo-viewer-step', '← 이전');
        const next = element('button', 'photo-viewer-step', '다음 →');
        previous.setAttribute('aria-label', '이전 사진');
        next.setAttribute('aria-label', '다음 사진');
        const count = element('p', 'photo-viewer-count');
        count.setAttribute('role', 'status');
        [close, previous, next].forEach((button) => { button.type = 'button'; });
        const header = element('div', 'photo-viewer-header');
        header.append(heading, close);
        const controls = element('div', 'photo-viewer-controls');
        controls.append(previous, count, next);
        dialog.append(header, track, controls);
        document.body.append(dialog);

        close.addEventListener('click', () => dialog.close());
        previous.addEventListener('click', () => show(current - 1));
        next.addEventListener('click', () => show(current + 1));
        dialog.addEventListener('click', (event) => {
            if (event.target.classList.contains('photo-viewer-slide')) dialog.close();
        });
        dialog.addEventListener('keydown', (event) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
            if (!step) return;
            event.preventDefault();
            show(current + step);
        });
        dialog.addEventListener('close', () => track.replaceChildren());
        // 손가락으로 밀면 브라우저가 한 장씩 맞춰 멈추고, 여기서는 번호만 따라갑니다.
        track.addEventListener('scroll', () => {
            if (!dialog.open || !track.clientWidth) return;
            const index = Math.round(track.scrollLeft / track.clientWidth);
            if (index !== current && index >= 0 && index < photos.length && !viewer.moving) update(index);
        }, { passive: true });
        const settle = () => { viewer.moving = false; };
        track.addEventListener('scrollend', settle);
        track.addEventListener('pointerdown', settle, { passive: true });
        window.addEventListener('resize', () => {
            if (dialog.open) track.scrollTo({ left: current * track.clientWidth, behavior: 'instant' });
        });
        return { dialog, title, date, track, previous, next, count, controls, moving: false };
    }

    // 보고 있는 사진과 바로 옆 사진만 불러옵니다.
    function update(index) {
        current = index;
        [index, index + 1, index - 1].forEach((position) => {
            const slide = viewer.track.children[position];
            if (!slide || slide.querySelector('img')) return;
            const photo = photos[position];
            const image = document.createElement('img');
            image.alt = photo.alt;
            image.width = photo.width;
            image.height = photo.height;
            image.addEventListener('error', () => slide.replaceChildren(element('p', 'photo-viewer-error', '사진을 불러오지 못했습니다.')));
            image.src = photo.src;
            slide.append(image);
        });
        [...viewer.track.children].forEach((slide, position) => { slide.inert = position !== index; });
        viewer.count.textContent = `${index + 1} / ${photos.length}`;
        viewer.previous.setAttribute('aria-disabled', String(index === 0));
        viewer.next.setAttribute('aria-disabled', String(index === photos.length - 1));
    }

    function show(index, instant = false) {
        if (index < 0 || index >= photos.length) return;
        const smooth = !instant && !reducedMotion.matches && 'onscrollend' in window;
        viewer.moving = smooth;
        update(index);
        viewer.track.scrollTo({ left: index * viewer.track.clientWidth, behavior: smooth ? 'smooth' : 'instant' });
    }

    function open(card) {
        photos = readPhotos(card);
        if (!photos.length) return;
        viewer ||= createViewer();
        viewer.title.textContent = card.querySelector('h3')?.textContent.trim() || '활동 사진';
        viewer.date.textContent = card.querySelector('time')?.textContent.trim() || '';
        viewer.controls.hidden = photos.length < 2;
        viewer.track.replaceChildren(...photos.map(() => element('div', 'photo-viewer-slide')));
        viewer.dialog.showModal();
        show(0, true);
    }

    function decorate(card) {
        if (card.querySelector('.photo-open')) return;
        const total = readPhotos(card).length;
        const media = card.querySelector('.activity-media, .record-image');
        // 홈 카드는 전체가 기록 링크라서 여러 장일 때만 별도 버튼을 둡니다.
        if (!total || (!media && total < 2)) return;
        const title = card.querySelector('h3')?.textContent.trim() || '활동';
        const button = element('button', 'photo-open');
        button.type = 'button';
        button.setAttribute('aria-label', total > 1 ? `${title} 사진 ${total}장 보기` : `${title} 사진 크게 보기`);
        if (total > 1) button.append(element('span', 'photo-count', `사진 ${total}장`));
        button.addEventListener('click', () => open(card));
        (media || card).append(button);
    }

    const decorateAll = () => lists.forEach((list) => list.querySelectorAll('article[data-activity-id]').forEach(decorate));
    const observer = new MutationObserver(decorateAll);
    lists.forEach((list) => observer.observe(list, { childList: true }));
    decorateAll();
}());
