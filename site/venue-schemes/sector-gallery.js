export function createSectorGallery(className) {
    const element = document.createElement('div');
    element.className = 'venue-gallery ' + className;
    element.hidden = true;
    element.innerHTML = '<div class="venue-gallery-frame"><img alt=""></div><div class="venue-gallery-thumbs" role="group" aria-label="Фотографии сектора"></div>';
    const image = element.querySelector('.venue-gallery-frame img');
    const strip = element.querySelector('.venue-gallery-thumbs');
    let photos = [];
    function select(index) {
        const photo = photos[index];
        image.src = new URL(photo.src, import.meta.url);
        image.alt = photo.caption || '';
        Array.from(strip.children).forEach((button, i) => button.setAttribute('aria-pressed', String(index === i)));
    }
    function setPhotos(items) {
        photos = items;
        element.hidden = !photos.length;
        strip.replaceChildren();
        strip.hidden = photos.length < 2;
        if (!strip.hidden) photos.forEach((photo, i) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('aria-label', 'Фото ' + (i + 1) + (photo.caption ? ' · ' + photo.caption : ''));
            const thumbnail = document.createElement('img');
            thumbnail.src = new URL(photo.src, import.meta.url);
            thumbnail.alt = '';
            button.append(thumbnail);
            button.onclick = () => select(i);
            strip.append(button);
        });
        if (photos.length) select(0);
        else { image.removeAttribute('src'); image.alt = ''; }
    }
    return {element, setPhotos};
}
