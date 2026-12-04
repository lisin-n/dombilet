import {mountSectorDescription} from './sector-description.js';
import {createSectorGallery} from './sector-gallery.js';
// The native picker owns the ticket selection. These controls only present its state.
export function connectTicketView(native) {
    const seats = native.parentElement.querySelector('.sector_popup');
    const quantity = document.getElementById('buy-ticket-popup-group');
    const legend = document.createElement('div');
    legend.className = 'venue-seat-legend';
    let sectorColor;
    const selectedSeatPrices = new Set();

    function key(label, color, selected = false, price = null) {
        const item = document.createElement(price === null ? 'span' : 'button');
        if (price !== null) {
            item.type = 'button';
            item.dataset.seatPrice = String(price);
            item.setAttribute('aria-pressed', String(selectedSeatPrices.has(price)));
        }
        const swatch = document.createElement('i');
        swatch.style.backgroundColor = color;
        if (selected) swatch.className = 'venue-selected-key';
        item.append(swatch, label);
        return item;
    }

    function seatColors(prices) {
        if (sectorColor) {
            return prices.map((price, rank) => {
                if (rank === 0) return sectorColor;
                const step = Math.min(25, 65 / (prices.length - 1));
                const shade = step * rank;
                return `color-mix(in srgb, ${sectorColor}, black ${shade}%)`;
            });
        }
        const bands = Object.entries(JSON.parse(native.dataset.priceRanges || '{}'))
            .filter(([color]) => /^#[\da-f]{6}$/i.test(color))
            .map(([color, range]) => ({color, min:Number(range[0]), max:Number(range[1])}))
            .sort((a,b) => a.min-b.min);
        return prices.map(price => {
            const band = bands.findLast(b => b.min <= price) || bands[0];
            if (!band) return '#808a87';
            const next = bands[bands.indexOf(band)+1];
            const span = Math.max(1, band.max-band.min, (next?.min || price)-band.min);
            const white = price === band.min ? 0 : Math.round(15 + 35*Math.min(1, Math.max(0, (price-band.min)/span)));
            return white ? 'color-mix(in srgb, '+band.color+' '+(100-white)+'%, white)' : band.color;
        });
    }

    function applySeatFilter(places) {
        for (const place of places) {
            const muted = selectedSeatPrices.size > 0 && !selectedSeatPrices.has(Number(place.dataset.price));
            place.classList.toggle('venue-seat-muted', muted);
        }
    }

    legend.addEventListener('click', event => {
        const button = event.target.closest('button[data-seat-price]');
        if (!button) return;
        const price = Number(button.dataset.seatPrice);
        if (selectedSeatPrices.has(price)) selectedSeatPrices.delete(price);
        else selectedSeatPrices.add(price);
        button.setAttribute('aria-pressed', String(selectedSeatPrices.has(price)));
        applySeatFilter(seats.querySelectorAll('.mapa [data-seat][data-price]'));
    });

    function updateSeats() {
        if (!seats?.classList.contains('venue-seat-purchase')) return;
        const places = seats.querySelectorAll('.mapa [data-seat][data-price]');
        const prices = [...new Set(Array.from(places, p => Number(p.dataset.price)))].sort((a,b) => a-b);
        for (const price of selectedSeatPrices) {
            if (prices.length < 2 || !prices.includes(price)) selectedSeatPrices.delete(price);
        }
        const colors = new Map();
        const entries = [];
        const palette = seatColors(prices);
        for (const [rank, price] of prices.entries()) {
            const color = palette[rank];
            colors.set(price, color);
            entries.push(prices.length === 1
                ? key('Доступно', color)
                : key(price.toLocaleString('ru-RU')+' ₽', color, false, price));
        }
        for (const place of places) place.style.setProperty('--venue-seat-color', colors.get(Number(place.dataset.price)) || '#808a87');
        applySeatFilter(places);
        legend.replaceChildren(...entries, key('Недоступно','#ededed'), key('Выбрано','#009540',true));
    }

    function clearOnClose(picker, visibleClass, scope) {
        new MutationObserver(changes => {
            if (!picker.classList.contains(visibleClass) &&
                changes.some(change => change.oldValue?.split(' ').includes(visibleClass))) {
                picker.classList.remove(scope);
            }
        }).observe(picker, {attributes:true, attributeFilter:['class'], attributeOldValue:true});
    }

    if (seats) {
        seats.querySelector('.mapa').before(legend);
        clearOnClose(seats, 'active', 'venue-seat-purchase');
    }

    const gallery = createSectorGallery('venue-group-photo');
    const details = document.createElement('header');
    details.className = 'venue-group-details';
    details.innerHTML = '<p class="venue-group-eyebrow" hidden>Сектора:</p><h2></h2><p data-description></p>';
    const setDescription = mountSectorDescription(details.querySelector('[data-description]'));
    let quantitySector;
    if (quantity) {
        quantity.prepend(gallery.element);
        const quantityLabel = document.createElement('span');
        quantityLabel.className = 'venue-group-quantity-label';
        quantityLabel.textContent = 'Выберите количество билетов';
        const placement = document.createElement('p');
        placement.className = 'venue-group-placement';
        placement.textContent = quantity.querySelector('.popup-group__buy-description')?.textContent.trim()
            || 'При заказе более одного билета места будут рядом в одном секторе.';
        quantity.querySelector('.popup_main_content').append(placement);
        quantity.querySelector('.popup_main_content').prepend(details, quantityLabel);
        clearOnClose(quantity, 'fancybox-content', 'venue-group-purchase');
        // The basket check supplies the sector ID and the existing quantity asynchronously.
        const counter = quantity.querySelector('.popup-group__calc-container');
        const value = counter.querySelector('.popup-group__seats-cvalue');
        const updateCounter = () => {
            if (!quantity.classList.contains('venue-group-purchase')) {
                counter.inert = false;
                return;
            }
            counter.inert = quantity.dataset.id !== quantitySector;
            const count = Number(value.textContent);
            counter.querySelector('.popup-group__seats-control--minus').classList.toggle('disabled', count <= 0);
            counter.querySelector('.popup-group__seats-control--plus').classList.toggle('disabled', count >= Number(quantity.dataset.maxCount));
        };
        const observer = new MutationObserver(updateCounter);
        observer.observe(quantity, {attributes:true, attributeFilter:['data-id', 'class']});
        observer.observe(value, {childList:true, characterData:true, subtree:true});
    }

    if (seats) {
        new MutationObserver(updateSeats).observe(seats.querySelector('.mapa'), {
            childList:true, subtree:true, attributes:true, attributeFilter:['data-price']
        });
    }
    return {
        openQuantity(record, sector, description, photos) {
            const grouped = record.node.classList.contains('active-group') || native.closest('.map')?.dataset.saleType === 'Y';
            if (!grouped || !quantity) return false;
            quantitySector = record.node.dataset.id;
            quantity.classList.add('venue-group-purchase');
            quantity.removeAttribute('data-id');
            quantity.querySelector('.popup-group__seats-cvalue').textContent = '0';
            quantity.querySelector('.popup-group__count-free').textContent = '';
            quantity.querySelector('.popup-group__price').textContent = record.price.toLocaleString('ru-RU') + ' ₽';
            const names = (record.node.dataset.name || '').split(',').map(name => name.trim()).filter(Boolean);
            details.querySelector('.venue-group-eyebrow').hidden = names.length < 2;
            details.querySelector('h2').textContent = names.length > 1 ? names.join(', ') : sector.name;
            quantity.querySelector('.venue-group-placement').hidden = sector.category === 'ga';
            setDescription(description);
            gallery.setPhotos(photos);
            record.node.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true}));
            return true;
        },
        start(baseColor) {
            selectedSeatPrices.clear();
            sectorColor = baseColor;
            legend.replaceChildren();
            seats?.classList.add('venue-seat-purchase');
            updateSeats();
        },
        reset() {
            seats?.classList.remove('venue-seat-purchase');
            quantity?.classList.remove('venue-group-purchase');
        }
    };
}
