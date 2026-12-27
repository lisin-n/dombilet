export function createSectorGallery(className) {
    const element = document.createElement('div');
    element.className = 'venue-gallery ' + className;
    element.hidden = true;
    element.innerHTML = `
        <div class="venue-gallery-frame">
            <div class="venue-gallery-track" data-selectable="true"></div>
            <div class="venue-gallery-controls" hidden>
                <button type="button" class="venue-gallery-prev" aria-label="Предыдущее фото"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg></button>
                <button type="button" class="venue-gallery-next" aria-label="Следующее фото"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>
                <div class="venue-gallery-dots" role="group" aria-label="Фотографии сектора"></div>
            </div>
        </div>`;
    const track = element.querySelector('.venue-gallery-track');
    const controls = element.querySelector('.venue-gallery-controls');
    const dots = element.querySelector('.venue-gallery-dots');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let count = 0, current = 0, targetSlot = null, lastWidth = 0, touching = false, settleTimer;

    // Copies at both ends allow the same continuous swipe across the last/first boundary.
    function indexFor(slot) {
        return (slot - 1 + count) % count;
    }
    function markCurrent(index) {
        current = index;
        Array.from(dots.children).forEach((button, i) => button.setAttribute('aria-pressed', String(current === i)));
    }
    function scrollToSlot(slot, animate = false) {
        const slide = track.children[slot];
        if (!slide) return;
        track.scrollTo({left: slide.offsetLeft, behavior: animate && !reducedMotion.matches ? 'smooth' : 'instant'});
    }
    function settle() {
        if (touching || count < 2 || !track.clientWidth) return;
        const slot = Math.round(track.scrollLeft / track.clientWidth);
        const slide = track.children[slot];
        if (!slide || Math.abs(track.scrollLeft - slide.offsetLeft) > 1) return;
        if (targetSlot !== null && targetSlot !== slot) return;
        targetSlot = null;
        markCurrent(indexFor(slot));
        if (slot === 0 || slot === count + 1) scrollToSlot(current + 1);
    }
    function scheduleSettle() {
        clearTimeout(settleTimer);
        settleTimer = setTimeout(settle, 140);
    }
    track.addEventListener('scrollend', settle);
    track.addEventListener('scroll', scheduleSettle, {passive:true});
    function touchState(event) {
        touching = event.touches.length > 0;
        targetSlot = null;
        if (!touching) scheduleSettle();
    }
    for (const type of ['touchstart', 'touchend', 'touchcancel']) track.addEventListener(type, touchState, {passive:true});

    function select(slot) {
        targetSlot = slot;
        markCurrent(indexFor(slot));
        scrollToSlot(slot, true);
    }
    function step(direction) {
        let slot = targetSlot ?? Math.round(track.scrollLeft / track.clientWidth);
        if (slot + direction < 0 || slot + direction > count + 1) {
            slot = indexFor(slot) + 1;
            scrollToSlot(slot);
        }
        select(slot + direction);
    }
    element.querySelector('.venue-gallery-prev').onclick = () => step(-1);
    element.querySelector('.venue-gallery-next').onclick = () => step(1);
    for (const type of ['pointerdown', 'wheel', 'keydown']) {
        track.addEventListener(type, () => { targetSlot = null; }, {passive:true});
    }

    function alignToWidth() {
        const width = track.clientWidth;
        if (!width || width === lastWidth) return;
        lastWidth = width;
        targetSlot = null;
        scrollToSlot(count > 1 ? current + 1 : 0);
    }
    new ResizeObserver(alignToWidth).observe(track);

    function setPhotos(items) {
        clearTimeout(settleTimer);
        touching = false;
        count = items.length;
        current = 0;
        targetSlot = null;
        lastWidth = 0;
        element.hidden = !count;
        controls.hidden = count < 2;
        const images = items.map((photo, i) => {
            const image = document.createElement('img');
            image.src = new URL(photo.src, import.meta.url);
            image.alt = photo.caption || 'Фото сектора ' + (i + 1);
            if (photo.fit === 'contain') {
                image.style.objectFit = 'contain';
                image.style.backgroundColor = '#172128';
            }
            image.draggable = false;
            return image;
        });
        if (count > 1) {
            const before = images[count - 1].cloneNode(), after = images[0].cloneNode();
            before.setAttribute('aria-hidden', 'true');
            after.setAttribute('aria-hidden', 'true');
            images.unshift(before);
            images.push(after);
        }
        track.replaceChildren(...images);
        dots.replaceChildren();
        if (count > 1) items.forEach((photo, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-label', 'Фото ' + (i + 1) + ' из ' + count + (photo.caption ? ' · ' + photo.caption : ''));
            button.onclick = () => select(i + 1);
            dots.append(button);
        });
        markCurrent(0);
        alignToWidth();
        if (!lastWidth) requestAnimationFrame(alignToWidth);
    }
    return {element, setPhotos};
}
