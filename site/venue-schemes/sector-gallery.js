export function createSectorGallery(className) {
    const element = document.createElement('div');
    element.className = 'venue-gallery ' + className;
    element.hidden = true;
    element.innerHTML = `
        <div class="venue-gallery-frame">
            <img alt="">
            <div class="venue-gallery-controls" hidden>
                <button type="button" class="venue-gallery-prev" aria-label="Предыдущее фото"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg></button>
                <button type="button" class="venue-gallery-next" aria-label="Следующее фото"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></button>
                <div class="venue-gallery-dots" role="group" aria-label="Фотографии сектора"></div>
            </div>
        </div>`;
    const image = element.querySelector('img');
    const controls = element.querySelector('.venue-gallery-controls');
    const dots = element.querySelector('.venue-gallery-dots');
    let photos = [], current = 0;

    function select(index) {
        current = (index + photos.length) % photos.length;
        const photo = photos[current];
        image.src = new URL(photo.src, import.meta.url);
        image.alt = photo.caption || 'Фото сектора ' + (current + 1);
        Array.from(dots.children).forEach((button, i) => button.setAttribute('aria-pressed', String(current === i)));
    }
    element.querySelector('.venue-gallery-prev').onclick = () => select(current - 1);
    element.querySelector('.venue-gallery-next').onclick = () => select(current + 1);

    function setPhotos(items) {
        photos = items;
        element.hidden = !photos.length;
        dots.replaceChildren();
        controls.hidden = photos.length < 2;
        if (!controls.hidden) photos.forEach((photo, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-label', 'Фото ' + (i + 1) + ' из ' + photos.length + (photo.caption ? ' · ' + photo.caption : ''));
            button.onclick = () => select(i);
            dots.append(button);
        });
        if (photos.length) select(0);
        else { image.removeAttribute('src'); image.alt = ''; }
    }
    return {element, setPhotos};
}
