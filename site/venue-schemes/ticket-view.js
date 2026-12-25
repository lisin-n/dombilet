import {mountSectorDescription} from './sector-description.js?v=2';
import {createSectorGallery} from './sector-gallery.js';
import {watchScrollbar} from './scroll-activity.js';
import {watchPriceScroll} from './price-scroll.js';

function connectSeatSheet(seats, close) {
    const header = seats.querySelector('.sector_popup__header');
    const mobile = matchMedia('(max-width: 768px)');
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const background = seats.closest('.map').querySelectorAll('.venue-scheme-map, .text-under-map');
    let open = false, closing = false, motion, drag, moved = false;

    function slide(from, to, duration, done) {
        motion?.cancel();
        seats.style.removeProperty('transform');
        if (reducedMotion.matches) return done?.();
        motion = seats.animate([{transform:from}, {transform:to}], {
            duration, easing:'cubic-bezier(.22,.75,.25,1)'
        });
        motion.onfinish = done;
    }

    function syncSheet() {
        const visible = mobile.matches && seats.matches('#schemeModal .venue-seat-purchase.active');
        if (visible === open) return;
        open = visible;
        for (const element of background) element.inert = open;
        if (open) {
            slide('translateY(100%)', 'none', 320);
        } else {
            motion?.cancel();
            seats.style.removeProperty('transform');
            drag = null;
            closing = moved = false;
        }
    }
    new MutationObserver(syncSheet).observe(seats, {attributes:true, attributeFilter:['class']});
    mobile.addEventListener('change', syncSheet);

    function dismiss() {
        if (!open || closing) return;
        closing = true;
        slide(getComputedStyle(seats).transform, 'translateY(100%)', 240, () => {
            if (open && closing) close.click();
        });
    }
    header.addEventListener('click', event => {
        if (!moved || event.detail === 0) dismiss();
    });
    header.addEventListener('pointerdown', event => {
        if (!open || closing || !event.isPrimary || event.button !== 0) return;
        moved = false;
        drag = {id:event.pointerId, y:event.clientY};
        header.setPointerCapture(event.pointerId);
    });
    header.addEventListener('pointermove', event => {
        if (event.pointerId !== drag?.id) return;
        const dy = event.clientY - drag.y;
        if (!moved && Math.abs(dy) < 5) return;
        moved = true;
        motion?.cancel();
        seats.style.transform = 'translateY(' + Math.max(0, dy) + 'px)';
    });
    function endDrag(event) {
        if (event.pointerId !== drag?.id) return;
        const dy = event.clientY - drag.y;
        drag = null;
        if (event.type === 'pointerup' && dy >= 28) dismiss();
        else if (moved) slide(getComputedStyle(seats).transform, 'none', 180);
    }
    header.addEventListener('pointerup', endDrag);
    header.addEventListener('pointercancel', endDrag);
    header.addEventListener('lostpointercapture', endDrag);
}

const eyeURL = new URL('./assets/limited-view.svg', import.meta.url).href;

// Keep the original SVG number and native seat hit target intact.
function markLimitedView(place) {
    if (place.querySelector('.venue-seat-eye')) return;
    const rect = place.querySelector('rect');
    if (!rect) return;
    const {x, y, width, height} = rect.getBBox();
    if (!width || !height) return;
    const size = Math.min(width, height) * .93;
    const eye = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    eye.setAttribute('class', 'venue-seat-eye');
    eye.setAttribute('aria-hidden', 'true');
    eye.setAttribute('href', eyeURL);
    eye.setAttribute('width', size);
    eye.setAttribute('height', size);
    eye.setAttribute('x', x + (width - size) / 2);
    eye.setAttribute('y', y + (height - size) / 2);
    place.append(eye);
}

// Keep the row/seat child indexes intact: older SVGs are addressed by :nth-child.
function markLinkedSeats(map, places, colors) {
    const groups = new Map();
    for (const place of places) {
        const id = place.dataset.linkedTicketsId;
        if (!id) continue;
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(place);
    }

    const existing = new Map(Array.from(map.querySelectorAll('.venue-seat-link'), el => [el.dataset.link, el]));
    const links = [];
    for (const [id, members] of groups) {
        if (members.length < 2) continue;
        const sector = members[0].closest('g[id]');
        if (!sector) continue;
        const boxes = members.map(place => place.querySelector('rect')?.getBBox());
        if (boxes.some(box => !box?.width || !box.height)) continue;
        boxes.sort((a,b) => a.x - b.x);
        const first = boxes[0], last = boxes.at(-1);
        const size = Math.min(first.width, first.height);
        // Keep the shared background clear of adjacent groups on dense plans.
        const gaps = boxes.slice(1).map((box, i) => box.x - boxes[i].x - boxes[i].width);
        if (boxes.some(box => Math.abs(box.y - first.y) > size / 2) ||
            gaps.some(gap => gap <= 0 || gap > size)) continue;
        const pad = Math.min(2, Math.min(...gaps) * .42);
        const top = Math.min(...boxes.map(box => box.y));
        const bottom = Math.max(...boxes.map(box => box.y + box.height));
        const plate = existing.get(id) || document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        existing.delete(id);
        plate.classList.add('venue-seat-link');
        plate.setAttribute('aria-hidden', 'true');
        plate.dataset.link = id;
        plate.style.setProperty('--venue-seat-color', colors.get(Number(members[0].dataset.price)));
        plate.setAttribute('x', first.x - pad);
        plate.setAttribute('y', top - pad);
        plate.setAttribute('width', last.x + last.width - first.x + 2 * pad);
        plate.setAttribute('height', bottom - top + 2 * pad);
        plate.setAttribute('rx', pad + 1);
        if (!plate.isConnected) sector.before(plate);
        links.push({plate, members});
    }
    for (const plate of existing.values()) plate.remove();
    return links;
}

// Read one representation of the group, even when both the map and list are mounted.
function relatedPlaces(place) {
    const group = place.dataset.linkedTicketsId;
    if (!group) return [place];
    const scope = place.closest('.mapa, .tickets, .sectors__row');
    if (!scope) return [place];
    const places = [...scope.querySelectorAll(`[data-seat][data-linked-tickets-id="${CSS.escape(group)}"]`)];
    return places.sort((a,b) => Number(a.dataset.row) - Number(b.dataset.row) ||
        Number(a.dataset.seat) - Number(b.dataset.seat));
}

function connectSeatConfirmation(map) {
    const mobile = matchMedia('(max-width: 768px)');
    const dialog = document.createElement('dialog');
    dialog.className = 'venue-seat-confirm';
    dialog.setAttribute('aria-labelledby', 'venue-confirm-sector');
    dialog.setAttribute('aria-describedby', 'venue-confirm-details venue-confirm-warning');
    dialog.innerHTML = `
        <h2 id="venue-confirm-sector" tabindex="-1" autofocus></h2>
        <div id="venue-confirm-details">
            <span data-place></span><strong data-price-label></strong>
        </div>
        <div id="venue-confirm-warning">
            <strong></strong>
        </div>
        <button type="button" data-confirm>Выбрать место</button>
        <button type="button" data-cancel>Отказаться</button>
        <button type="button" data-close-confirm aria-label="Закрыть">×</button>`;
    map.append(dialog);

    let pending, confirmedClick;
    function cancel() {
        pending = null;
        dialog.close();
    }
    dialog.querySelector('[data-cancel]').onclick = cancel;
    dialog.querySelector('[data-close-confirm]').onclick = cancel;
    dialog.addEventListener('keydown', event => {
        if (event.key === 'Escape') event.stopPropagation();
    });
    dialog.addEventListener('cancel', cancel);
    dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const box = dialog.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom) cancel();
    });
    dialog.querySelector('[data-confirm]').onclick = () => {
        const selection = pending;
        cancel();
        if (!selection) return;
        const {place, places} = selection;
        if (!map.contains(place) || !place.getClientRects().length) return;
        const current = relatedPlaces(place);
        if (current.length !== places.length || current.some((p,i) => p !== places[i] || p.matches('.selected'))) return;
        // Only this one click may reach the existing basket handler without another prompt.
        confirmedClick = new MouseEvent('click', {bubbles:true, cancelable:true});
        confirmedClick.linkedSeatsConfirmed = places.length > 1;
        place.dispatchEvent(confirmedClick);
        confirmedClick = null;
    };
    function confirmationTarget(target) {
        if (!mobile.matches && !map.closest('#schemeModal.show')) return null;
        const place = target.closest(':is(.mapa .active, .ticket-row_list-item)[data-seat]');
        if (!place || place.dataset.limitedView === 'true') return place;
        return place.dataset.linkedTicketsId && relatedPlaces(place).length > 1 ? place : null;
    }
    function showConfirmation(place) {
        if (dialog.open || !map.contains(place)) return;
        const places = relatedPlaces(place);
        pending = {place, places};
        const linked = places.length > 1;
        const rows = new Map();
        let total = 0;
        for (const {dataset:{row, seat, price}} of places) {
            if (!rows.has(row)) rows.set(row, []);
            rows.get(row).push(seat);
            total += Number(price);
        }
        const details = [...rows].map(([row, seats]) =>
            `Ряд ${row} · ${seats.length > 1 ? 'Места' : 'Место'} ${seats.join(', ')}`);
        const warnings = [];
        const count = places.length;
        const noun = {one:'место', few:'места', many:'мест'}[new Intl.PluralRules('ru').select(count)];
        if (linked) warnings.push(`Эти ${count} ${noun} можно выбрать только вместе.`);
        const limited = places.filter(p => p.dataset.limitedView === 'true');
        if (limited.length) {
            const numbers = linked ? ' ' + limited.map(p => p.dataset.seat).join(', ') : '';
            warnings.push(`${limited.length > 1 ? 'Места' : 'Место'}${numbers} с ограниченной видимостью`);
        }
        dialog.querySelector('h2').textContent = place.dataset.sector;
        dialog.querySelector('[data-place]').textContent = details.join(' · ');
        dialog.querySelector('[data-price-label]').textContent = (linked ? 'Итого ' : '') + total.toLocaleString('ru-RU') + ' ₽';
        dialog.querySelector('#venue-confirm-warning strong').textContent = warnings.join(' ');
        dialog.querySelector('[data-confirm]').textContent = linked ? `Выбрать ${count} ${noun}` : 'Выбрать место';
        dialog.showModal();
    }

    // Leaflet can consume the browser click after a tap. Leave pans and pinches to the map.
    let tap;
    const trackTouch = {capture:true, passive:true};
    map.addEventListener('touchstart', event => {
        const place = event.touches.length === 1 && confirmationTarget(event.target);
        tap = place ? {place, start:event.touches[0], selected:place.matches('.selected')} : null;
    }, trackTouch);
    function moved(touch) {
        return touch.identifier !== tap.start.identifier ||
            Math.hypot(touch.clientX - tap.start.clientX, touch.clientY - tap.start.clientY) > 10;
    }
    map.addEventListener('touchmove', event => {
        if (tap && (event.touches.length !== 1 || moved(event.touches[0]))) tap = null;
    }, trackTouch);
    map.addEventListener('touchcancel', () => { tap = null; }, trackTouch);
    map.addEventListener('touchend', event => {
        if (!tap) return;
        const {place, selected} = tap;
        const valid = !event.touches.length && !moved(event.changedTouches[0]);
        tap = null;
        if (!valid || !confirmationTarget(place)) return;
        // Leaflet may have already removed the seats before the browser fires its own click.
        if (selected && place.matches('.selected')) return;
        if (event.cancelable) event.preventDefault();
        if (!selected) showConfirmation(place);
    }, {capture:true, passive:false});
    map.addEventListener('click', event => {
        if (event === confirmedClick) return;
        const place = confirmationTarget(event.target);
        if (!place || place.matches('.selected')) return;
        event.preventDefault();
        event.stopPropagation();
        showConfirmation(place);
    }, true);
}

function mountOfferAccordion(description, prices) {
    function heading(panel, id, label) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'venue-offer-toggle';
        button.textContent = label;
        panel.id = id;
        button.setAttribute('aria-controls', id);
        const wrapper = document.createElement('div');
        wrapper.className = 'venue-offer-panel';
        panel.before(button, wrapper);
        wrapper.append(panel);
        return button;
    }
    const about = heading(description, 'venue-offer-description', 'Описание');
    const choose = heading(prices, 'venue-offer-prices', 'Выберите предложение и кол-во');
    function expand(active) {
        for (const [button, panel] of [[about, description], [choose, prices]]) {
            const expanded = active === button;
            button.setAttribute('aria-expanded', String(expanded));
            panel.inert = !expanded;
        }
    }
    about.onclick = choose.onclick = () => expand(description.inert ? about : choose);
    expand(choose);
    return () => {
        about.remove();
        description.parentElement.replaceWith(description);
        description.removeAttribute('id');
        description.inert = false;
    };
}

// Each price has its own basket line. Keep the original single-price controls
// out of these rows: the legacy click handlers address them page-wide.
function showOfferPicker(popup, sector, offers) {
    const $ = window.jQuery;
    const list = document.createElement('section');
    list.className = 'venue-offers';
    const prices = document.createElement('div');
    list.append(prices);
    const description = popup.querySelector('.venue-group-details .venue-description');
    let removeAccordion;
    if (new Set(offers.map(offer => offer.price)).size > 1 && description.textContent.trim()) {
        removeAccordion = mountOfferAccordion(description, prices);
    } else {
        const title = document.createElement('h3');
        title.textContent = 'Выберите предложение и количество';
        list.prepend(title);
    }
    const picker = popup.querySelector('.popup-group__seats-calc');
    const eventName = document.querySelector('.obzor-box__title').textContent.trim();
    const date = document.querySelector('.multi-date__click.active')?.dataset.date || false;
    const money = price => price.toLocaleString('ru-RU') + ' ₽';
    const rows = offers.map(({price, count}) => {
        const row = document.createElement('div');
        row.className = 'venue-offer';
        row.innerHTML = '<div><strong></strong><div class="venue-offer-sector"></div><div>Свободных мест – <span></span></div></div>';
        row.querySelector('strong').textContent = money(price);
        row.querySelector('.venue-offer-sector').textContent = sector.name;
        const remaining = row.querySelector('span');
        const control = picker.cloneNode(true);
        const value = control.querySelector('.popup-group__seats-cvalue');
        value.setAttribute('aria-live', 'polite');
        const name = [eventName, sector.name, money(price), date || ''].join(' ').trim();
        function button(direction, delta, label) {
            const original = control.querySelector('.popup-group__seats-control--' + direction);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'popup-group__seats-control';
            btn.setAttribute('aria-label', label + ' билет за ' + money(price));
            btn.append(original.querySelector('svg'));
            btn.onclick = () => syncBasket({
                PRODUCT_ID: document.querySelector('.match').dataset.id,
                NAME:name, PRICE:price, QUANTITY:delta,
                PROPS:[
                    {NAME:'Тип', CODE:'TYPE', VALUE:'group'},
                    {NAME:'Сектор', CODE:'SECTOR', VALUE:sector.id},
                    {NAME:'Дата/Время мероприятия', CODE:'DATETIME', VALUE:date}
                ]
            });
            original.replaceWith(btn);
            return btn;
        }
        const minus = button('minus', -1, 'Убрать');
        const plus = button('plus', 1, 'Добавить');
        row.append(control);
        prices.append(row);
        return products => {
            const selected = Number(products.find(item => item.NAME === name)?.QUANTITY || 0);
            remaining.textContent = Math.max(0, count - selected);
            value.textContent = selected;
            minus.disabled = selected === 0;
            plus.disabled = selected >= count;
            return selected * price;
        };
    });
    const totalLine = document.createElement('div');
    totalLine.setAttribute('role', 'status');
    totalLine.innerHTML = 'Итого за сектор <strong>0 ₽</strong>';
    const error = document.createElement('div');
    error.setAttribute('role', 'alert');
    list.append(totalLine, error);
    popup.querySelector('.popup-group__confirm').before(list);
    let busy = false;
    async function syncBasket(product) {
        if (busy) return;
        busy = true;
        list.setAttribute('aria-busy', 'true');
        error.textContent = '';
        try {
            const response = await $.ajax({
                url: product ? '/api/controllers/basket/addProduct/' : '/api/controllers/basket/get/',
                method:'POST', data:{data:product ? JSON.stringify(product) : true}
            });
            if (response.status !== 'success') throw Error();
            const products = response.data.PRODUCTS || [];
            const total = rows.reduce((sum, update) => sum + update(products), 0);
            totalLine.querySelector('strong').textContent = money(total);
            if (product) {
                const cart = {sum:response.data.FULL_PRICE, count:0, dopCount:0, dopSum:0};
                for (const item of products) {
                    if (item.PROPS.TYPE.VALUE === 'service') {
                        cart.dopCount += Number(item.QUANTITY);
                        cart.dopSum += item.PRICE * item.QUANTITY;
                    } else cart.count += Number(item.QUANTITY);
                }
                window.updateCountProducts(cart);
            }
        } catch {
            error.textContent = 'Не удалось обновить корзину. Попробуйте ещё раз.';
        } finally {
            busy = false;
            list.removeAttribute('aria-busy');
        }
    }
    rows.forEach(update => update([]));
    syncBasket();
    $.fancybox.open({
        src:'#buy-ticket-popup-group', type:'inline',
        opts:{touch:false, afterClose() {
            removeAccordion?.();
            list.remove();
        }}
    });
}

// The native picker owns the ticket selection. These controls only present its state.
export function connectTicketView(native) {
    const seats = native.parentElement.querySelector('.sector_popup');
    const quantity = document.getElementById('buy-ticket-popup-group');
    connectSeatConfirmation(native.closest('.map'));
    const legend = document.createElement('div');
    legend.className = 'venue-seat-legend';
    const priceFilters = document.createElement('div');
    priceFilters.className = 'venue-seat-prices';
    priceFilters.setAttribute('role', 'group');
    priceFilters.setAttribute('aria-label', 'Фильтр по цене');
    watchScrollbar(legend);
    const updateLegendEdges = watchPriceScroll(legend);
    const updatePriceEdges = watchPriceScroll(priceFilters);
    let sectorColor;
    let links = [];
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

    const limitedView = document.createElement('span');
    limitedView.className = 'venue-limited-view';
    limitedView.textContent = 'С ограниченной видимостью';
    const viewNotice = document.createElement('span');
    viewNotice.className = 'venue-seat-view-notice';
    viewNotice.textContent = 'Место с ограниченной видимостью';
    document.querySelector('.window-map__sector .window-map__price')?.after(viewNotice);
    const unavailable = key('Недоступные места','#ededed');
    const chosen = key('Выбранные','#009540',true);
    const linked = key('Только вместе', 'var(--venue-link-color)');
    linked.firstChild.className = 'venue-linked-key';
    const groupNotice = document.createElement('span');
    groupNotice.className = 'venue-seat-group-notice';
    groupNotice.textContent = 'Продаются только вместе';
    viewNotice.after(groupNotice);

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
        for (const {plate, members} of links) {
            plate.classList.toggle('venue-seat-muted', members.every(place => place.classList.contains('venue-seat-muted')));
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
                ? key('Доступные', color)
                : key(price.toLocaleString('ru-RU')+' ₽', color, false, price));
        }
        links = markLinkedSeats(seats, places, colors);
        linked.style.setProperty('--venue-seat-color', palette[0] || '');
        for (const place of places) {
            place.style.setProperty('--venue-seat-color', colors.get(Number(place.dataset.price)) || '#808a87');
            if (place.dataset.limitedView === 'true') markLimitedView(place);
        }
        const notices = links.length ? [limitedView, linked] : [limitedView];
        applySeatFilter(places);
        if (prices.length > 1) {
            priceFilters.replaceChildren(...entries);
            legend.replaceChildren(unavailable, chosen, ...notices, priceFilters);
            updatePriceEdges();
        } else {
            legend.replaceChildren(unavailable, ...entries, chosen, ...notices);
        }
        updateLegendEdges();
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
        // The mobile template moves its close controls into the event header.
        // Keep a stable back button in the seat header and reuse the native action.
        const row = seats.querySelector('.sector_popup__header--row');
        const close = row?.querySelector('.sector_popup__close');
        if (close) {
            const back = document.createElement('button');
            back.type = 'button';
            back.className = 'venue-seat-back';
            back.textContent = close.textContent.trim();
            row.prepend(back);
            connectSeatSheet(seats, close);
        }
        seats.querySelector('.mapa').before(legend);
        clearOnClose(seats, 'active', 'venue-seat-purchase');
    }

    const gallery = createSectorGallery('venue-group-photo');
    const details = document.createElement('header');
    details.className = 'venue-group-details';
    details.innerHTML = `
        <p class="venue-group-eyebrow" hidden>Сектора:</p>
        <h2></h2>
        <span class="venue-placement-type" hidden>Свободный формат размещения</span>
        <p data-description></p>`;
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
            || 'При заказе более одного билета все места будут расположены рядом — в одном из перечисленных секторов.';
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
            childList:true, subtree:true, attributes:true, attributeFilter:['data-price', 'data-limited-view', 'data-linked-tickets-id']
        });
    }
    return {
        openQuantity(record, sector, description, photos, offers) {
            const grouped = record.node.classList.contains('active-group') || native.closest('.map')?.dataset.saleType === 'Y';
            if ((!grouped && !offers?.length) || !quantity) return false;
            quantitySector = record.node.dataset.id;
            quantity.classList.add('venue-group-purchase');
            quantity.removeAttribute('data-id');
            quantity.querySelector('.popup-group__seats-cvalue').textContent = '0';
            quantity.querySelector('.popup-group__count-free').textContent = '';
            quantity.querySelector('.popup-group__price').textContent = record.price.toLocaleString('ru-RU') + ' ₽';
            const names = (record.node.dataset.name || '').split(',').map(name => name.trim()).filter(Boolean);
            details.querySelector('.venue-group-eyebrow').hidden = names.length < 2;
            details.querySelector('h2').textContent = names.length > 1 ? names.join(', ') : sector.name;
            const freeAdmission = sector.category === 'ga';
            details.querySelector('.venue-placement-type').hidden = !freeAdmission;
            quantity.querySelector('.venue-group-placement').hidden = freeAdmission;
            setDescription(description);
            gallery.setPhotos(photos);
            if (offers?.length) {
                showOfferPicker(quantity, sector, offers);
                return true;
            }
            record.node.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true}));
            return true;
        },
        start(baseColor) {
            selectedSeatPrices.clear();
            sectorColor = baseColor;
            legend.scrollLeft = priceFilters.scrollLeft = 0;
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
