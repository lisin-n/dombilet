// Keep the native scrollbar draggable and its space reserved, even when faded out.
export function watchScrollbar(element) {
    element.classList.add('venue-auto-scrollbar');
    let timer;
    function show() {
        element.classList.add('is-scrolling');
        clearTimeout(timer);
        timer = setTimeout(() => element.classList.remove('is-scrolling'), 800);
    }
    for (const event of ['scroll', 'pointermove', 'pointerdown', 'focusin']) {
        element.addEventListener(event, show, {passive:true});
    }
}
