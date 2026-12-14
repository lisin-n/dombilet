import {watchScrollbar} from './scroll-activity.js';

export function mountSectorDescription(paragraph) {
    watchScrollbar(paragraph);
    const wrapper = document.createElement('div');
    wrapper.className = 'venue-description';
    paragraph.before(wrapper);
    wrapper.append(paragraph);
    paragraph.dataset.selectable = 'true';

    let resetOnShow = false;
    function updateEdges() {
        if (resetOnShow && paragraph.clientHeight) {
            paragraph.scrollTop = 0;
            resetOnShow = false;
        }
        const remaining = paragraph.scrollHeight - paragraph.clientHeight;
        const overflow = paragraph.clientHeight > 0 && remaining > 1;
        wrapper.classList.toggle('has-text-above', overflow && paragraph.scrollTop > 1);
        wrapper.classList.toggle('has-text-below', overflow && remaining - paragraph.scrollTop > 1);
        if (overflow) {
            paragraph.tabIndex = 0;
            paragraph.setAttribute('role', 'region');
            paragraph.setAttribute('aria-label', 'Описание сектора');
        } else {
            for (const attr of ['tabindex', 'role', 'aria-label']) paragraph.removeAttribute(attr);
        }
    }
    paragraph.addEventListener('scroll', updateEdges, {passive:true});
    new ResizeObserver(updateEdges).observe(paragraph);
    document.fonts.ready.then(updateEdges);

    return text => {
        paragraph.textContent = text;
        wrapper.hidden = !text;
        resetOnShow = true;
        updateEdges();
        if (resetOnShow) requestAnimationFrame(updateEdges);
    };
}
