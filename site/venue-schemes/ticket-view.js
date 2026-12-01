// The native picker owns the ticket selection. These controls only present its state.
export function connectTicketView(native, reopenDescription) {
    const seats = native.parentElement.querySelector('.sector_popup');
    const quantity = document.getElementById('buy-ticket-popup-group');
    const legend = document.createElement('div');
    legend.className = 'venue-seat-legend';
    let sectorColor;

    function key(label, color, selected = false) {
        const item = document.createElement('span');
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
                const step = Math.min(9, 38 / (prices.length - 1));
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

    function updateSeats() {
        if (!seats?.classList.contains('venue-seat-purchase')) return;
        const places = seats.querySelectorAll('.mapa [data-seat][data-price]');
        const prices = [...new Set(Array.from(places, p => Number(p.dataset.price)))].sort((a,b) => a-b);
        const colors = new Map();
        const entries = [];
        const palette = seatColors(prices);
        for (const [rank, price] of prices.entries()) {
            const color = palette[rank];
            colors.set(price, color);
            entries.push(key(price.toLocaleString('ru-RU')+' ₽', color));
        }
        for (const place of places) place.style.setProperty('--venue-seat-color', colors.get(Number(place.dataset.price)) || '#808a87');
        legend.replaceChildren(...entries, key('Недоступно','#ededed'), key('Выбрано','#fff',true));
    }

    function addBack(picker, close) {
        if (!picker) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'venue-description-back';
        button.textContent = '← Назад к описанию сектора';
        button.onclick = () => { close(); reopenDescription(); };
        if (picker === seats) {
            const map = seats.querySelector('.mapa');
            map.before(button, legend);
        } else picker.querySelector('.popup_main_content')?.prepend(button);
        const visibleClass = picker === seats ? 'active' : 'fancybox-content';
        const scope = picker === seats ? 'venue-seat-purchase' : 'venue-group-purchase';
        // A later opening from the ordinary map must use its own controls.
        new MutationObserver(changes => {
            if (!picker.classList.contains(visibleClass) &&
                changes.some(change => change.oldValue?.split(' ').includes(visibleClass))) {
                picker.classList.remove(scope);
            }
        }).observe(picker, {attributes:true, attributeFilter:['class'], attributeOldValue:true});
    }

    addBack(seats, () => document.querySelector('.sector_popup__close')?.click());
    addBack(quantity, () => window.jQuery?.fancybox.close(true, 0));
    if (seats) {
        new MutationObserver(updateSeats).observe(seats.querySelector('.mapa'), {
            childList:true, subtree:true, attributes:true, attributeFilter:['data-price']
        });
    }
    return {
        start(record, baseColor) {
            sectorColor = baseColor;
            const grouped = record.node.classList.contains('active-group') || native.closest('.map')?.dataset.saleType === 'Y';
            seats?.classList.toggle('venue-seat-purchase', !grouped);
            quantity?.classList.toggle('venue-group-purchase', grouped);
        },
        reset() {
            seats?.classList.remove('venue-seat-purchase');
            quantity?.classList.remove('venue-group-purchase');
        }
    };
}
