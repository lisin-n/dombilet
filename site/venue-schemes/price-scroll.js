// Only fade edges that have more prices beyond them.
export function watchPriceScroll(row) {
    function update() {
        const remaining = row.scrollWidth - row.clientWidth - row.scrollLeft;
        row.classList.toggle('can-scroll-left', row.scrollLeft > 1);
        row.classList.toggle('can-scroll-right', remaining > 1);
    }
    row.addEventListener('scroll', update, {passive: true});
    new ResizeObserver(update).observe(row);
    document.fonts.ready.then(update);
    return update;
}
