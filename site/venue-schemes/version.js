import {mountSectorDescription} from './sector-description.js?v=2';
import {createSectorGallery} from './sector-gallery.js';
import {connectTicketView} from './ticket-view.js?v=45';
// The native map remains the authority for sector IDs, availability and purchase actions.
const asset = file => new URL(file, import.meta.url);
const normalize = value => (value || '').toLowerCase().replace(/^(?:сектор|sector|sektor)[ _-]*/u,'').replace(/[^a-zа-яё0-9]/gu,'');

function aliasesFor(config, venue) {
    const aliases = new Map();
    for (const sector of Object.values(config.sectors)) {
        const names = [sector.id, sector.name, sector.alias];
        if (venue === 'krasnodar') names.push('k' + sector.id);
        if (sector.id === 'general-admission') names.push('Abu Dhabi Hill');
        for (const name of names) aliases.set(normalize(name), sector.id);
    }
    return aliases;
}

// Flatten the native half-opacity sector paint over its RGB(227, 231, 234) base.
function opaqueSectorFill(color) {
    const backdrop = [227, 231, 234];
    const channels = backdrop.map((base, i) => {
        const channel = parseInt(color.slice(1 + i * 2, 3 + i * 2), 16);
        return Math.round(channel / 2) + Math.floor(base / 2);
    });
    return `rgb(${channels.join(', ')})`;
}

function inventoryFrom(map, aliases) {
    const records = new Map();
    for (const node of map.querySelectorAll('svg g.active, svg g.active-group')) {
        const d = node.dataset;
        const key = [node.id, d.id, d.name].map(normalize).map(name => aliases.get(name)).find(Boolean);
        const [low, high] = (d.price || '').replace(/\s/g, '').split(/[-–—]/);
        const price = Number(d.minPrice?.replace(/\s/g, '') || low);
        const maxPrice = Number(d.maxPrice?.replace(/\s/g, '') || high || price);
        // Ambiguous or seat-level markup must stay on the original map.
        if (!key || records.has(key) || !Number.isFinite(price) || price <= 0 || !(Number(d.count) > 0)) return null;
        const color = /^#[\da-f]{6}$/i.test(d.color) ? d.color : '#598773';
        const fill = opaqueSectorFill(color);
        records.set(key, {node, price, maxPrice, count: Number(d.count), stock: d.count + ' бил.', color, fill});
    }
    // A group offer can cover several named shapes but has only one cart item.
    for (const [key, record] of Array.from(records)) {
        if (map.closest('.map')?.dataset.saleType !== 'Y' && !record.node.classList.contains('active-group')) continue;
        const names = (record.node.dataset.name || '').split(',');
        if (names.length < 2) continue;
        const members = names.map(name => aliases.get(normalize(name)));
        if (!members.includes(key) || members.some(id => !id || (records.has(id) && records.get(id) !== record))) continue;
        record.members = members;
        for (const id of members) records.set(id, record);
    }
    if (!records.size && !Array.from(map.querySelectorAll('svg g[id]')).some(g => aliases.has(normalize(g.id)))) {
        return null;
    }
    return records;
}

function mountViewTabs(map, nativeHeader) {
    const trigger = map.querySelector('.text-under-map .js-change-scheme-view');
    const scheme = map.querySelector('.map__condition-scheme');
    const list = map.querySelector('.map__condition-tickets');
    if (!trigger || !scheme || !list) return;

    const tabs = document.createElement('div');
    tabs.className = 'venue-view-tabs';
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Вид выбора билетов');
    tabs.innerHTML = '<button type="button" data-view="scheme"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m2 4 5-2 6 2 5-2v14l-5 2-6-2-5 2V4Zm5-2v14m6-12v14"/></svg>Схема</button>'
        + '<button type="button" data-view="list"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="M7 5h11M7 10h11M7 15h11M2 5h1M2 10h1M2 15h1"/></svg>Список</button>';
    const currentView = () => list.classList.contains('active') ? 'list' : 'scheme';
    function syncTabs() {
        scheme.inert = list.classList.contains('active');
        for (const tab of tabs.children) {
            tab.setAttribute('aria-pressed', String(tab.dataset.view === currentView()));
        }
    }
    tabs.onclick = event => {
        const tab = event.target.closest('button');
        if (tab && tab.dataset.view !== currentView()) trigger.click();
    };
    syncTabs();
    new MutationObserver(syncTabs).observe(list, {attributes:true, attributeFilter:['class']});
    const desktop = matchMedia('(min-width:769px)');
    const header = document.createElement('div');
    header.className = 'venue-view-header';
    const prices = document.createElement('div');
    prices.className = 'venue-desktop-prices';
    if (map.querySelector('[data-event-map]')) prices.classList.add('arena-prices');
    const priceRoot = prices.attachShadow({mode:'open'});
    header.append(prices);
    map.prepend(header);

    const marker = document.createComment('native price header');
    nativeHeader?.before(marker);
    let legend, legendMarker;
    function layout() {
        if (desktop.matches) {
            if (nativeHeader) header.prepend(nativeHeader);
            if (legend) priceRoot.append(legend);
            header.append(tabs);
        } else {
            if (nativeHeader) marker.after(nativeHeader);
            if (legend) legendMarker.after(legend);
            trigger.after(tabs);
        }
        trigger.hidden = true;
    }
    desktop.addEventListener('change', layout);
    layout();
    return (newLegend, stylesheet) => {
        legend = newLegend;
        legendMarker = document.createComment('mobile price legend');
        legend.before(legendMarker);
        priceRoot.append(stylesheet.cloneNode());
        layout();
    };
}

function mountEntranceToggle(footer, entrances) {
    if (!footer || !entrances) return;
    const label = document.createElement('label');
    label.className = 'venue-entrance-toggle';
    label.innerHTML = '<input type="checkbox" role="switch" aria-label="Показать входы"><span><span class="venue-entrance-verb">Показать </span>входы</span>';
    const input = label.querySelector('input');
    input.addEventListener('change', () => entrances.setAttribute('display', input.checked ? 'inline' : 'none'));
    footer.append(label);
}

// SVG files carry relative WebP references so they also open as standalone maps.
// In the picker, request detail tiles only when their part of the map is visible.
function prepareDrawing(source, url) {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    if (doc.documentElement.localName !== 'svg') throw Error('Invalid venue SVG');
    const svg = document.importNode(doc.documentElement, true);
    if (svg.dataset.initialViewBox) svg.setAttribute('viewBox', svg.dataset.initialViewBox);
    for (const image of svg.querySelectorAll('image[href]')) {
        const resource = new URL(image.getAttribute('href'), url);
        if (svg.dataset.initialViewBox && url.search && !resource.search) resource.search = url.search;
        const href = resource.href;
        if (image.closest('[data-detail-tiles]')) {
            image.dataset.src = href;
            image.removeAttribute('href');
        } else {
            image.setAttribute('href', href);
        }
    }
    return svg;
}

function loadVisibleTiles(svg) {
    const pending = new Set();
    const visible = new Set();
    const loading = new Set();
    function loadNext() {
        for (const tile of pending) {
            if (loading.size >= 2) break;
            pending.delete(tile);
            loading.add(tile);
            tile.onload = tile.onerror = event => {
                loading.delete(tile);
                if (event.type === 'error' || !visible.has(tile)) tile.removeAttribute('href');
                loadNext();
            };
            tile.setAttribute('href', tile.dataset.src);
        }
    }
    const observer = new IntersectionObserver(entries => {
        for (const {target, isIntersecting} of entries) {
            if (isIntersecting) {
                visible.add(target);
                if (!target.hasAttribute('href')) pending.add(target);
            } else {
                visible.delete(target);
                pending.delete(target);
                if (!loading.has(target)) target.removeAttribute('href');
            }
        }
        loadNext();
    });
    svg.querySelectorAll('[data-detail-tiles] image').forEach(tile => observer.observe(tile));
}

function fitMobileScheme(modal) {
    const viewport = window.visualViewport;
    if (!modal || !viewport) return;
    const cart = document.querySelector('.page__bottom-cart');
    const cartSize = new ResizeObserver(() => {
        modal.style.setProperty('--venue-cart-height', cart.offsetHeight + 'px');
    });
    function fit() {
        modal.style.setProperty('--venue-screen-top', viewport.offsetTop + 'px');
        modal.style.setProperty('--venue-screen-left', viewport.offsetLeft + 'px');
        modal.style.setProperty('--venue-screen-height', viewport.height + 'px');
        modal.style.setProperty('--venue-screen-width', viewport.width + 'px');
    }
    // The site moves the map into this dialog at the end of its opening transition.
    modal.addEventListener('shown.bs.modal', () => {
        fit();
        if (cart) cartSize.observe(cart);
        viewport.addEventListener('resize', fit);
        viewport.addEventListener('scroll', fit);
    });
    modal.addEventListener('hidden.bs.modal', () => {
        cartSize.disconnect();
        viewport.removeEventListener('resize', fit);
        viewport.removeEventListener('scroll', fit);
    });
}

async function mount(control) {
    const venue = control.dataset.venue;
    const eventMap = control.hasAttribute('data-event-map');
    const native = control.parentElement.querySelector('#map');
    const nativeHeader = native.parentElement.querySelector('.map-header');
    const descriptions = JSON.parse(native.parentElement.querySelector('.venue-sector-descriptions')?.textContent || '{}');
    const attachLegend = mountViewTabs(native.closest('.map'), nativeHeader);
    fitMobileScheme(document.getElementById('schemeModal'));
    control.replaceChildren();
    control.hidden = true;
    native.classList.add('venue-scheme-original');
    native.inert = true;
    nativeHeader?.classList.add('venue-scheme-header-hidden');
    const host = document.createElement('div');
    host.className = 'venue-scheme-map';

    native.before(host);
    const shadow = host.attachShadow({mode:'open'});
    let render, aliases, info, selected;
    let ticketView, gallery, sectors, setDescription;
    const readEvent = selector => document.querySelector('#schemeModal .modal__event-info--'+selector)?.textContent.trim();
    function setHeading() {
        const heading = shadow.querySelector('.venue-event-heading');
        if (!heading) return;
        heading.querySelector('h2').textContent = readEvent('title') || document.querySelector('h1')?.textContent.trim() || '';
        heading.querySelector('p').textContent = readEvent('date') || '';
    }
    const sourceHeading = document.querySelector('#schemeModal .modal__event-info');
    if (sourceHeading) new MutationObserver(setHeading).observe(sourceHeading, {childList:true,subtree:true,characterData:true});
    new ResizeObserver(([entry]) => {
        if (entry.contentRect.height) host.style.setProperty('--native-map-height', entry.contentRect.height+'px');
    }).observe(native);
    function showInfo(sector, record) {
        selected = sector.id;
        const content = record && descriptions[record.node.dataset.pk];
        const memberPhotos = record?.members?.flatMap(id => sectors[id].photos);
        const photos = content?.photos ?? memberPhotos ?? sector.photos;
        const text = record ? (typeof content === 'string' ? content : content?.description || '') : 'Билетов в продаже нет.';
        if (record && ticketView.openQuantity(record, sector, text, photos, content?.offers)) return;
        info.classList.toggle('is-photo-only', !record);
        info.querySelector('dl').hidden = !record;
        info.querySelector('[data-choose]').hidden = !record;
        info.querySelector('h2').textContent = sector.name;
        info.querySelector('[data-stock]').textContent = record?.stock || '';
        info.querySelector('[data-price]').textContent = record ? 'от ' + record.price.toLocaleString('ru-RU') + ' ₽' : '';
        setDescription(text);
        gallery.setPhotos(photos);
        info.showModal();
    }
    function sync() {
        if (!render) return;
        const loading = native.classList.contains('loading');
        const records = inventoryFrom(native,aliases);
        render(loading || !records ? new Map() : records);
    }
    async function prepare() {
        const venueFile = eventMap ? file => new URL(file, document.baseURI) : asset;
        const revision = eventMap ? '?v=' + ({'ska-arena':6,'tatneft-arena':5,'cska-arena':6,'lukoil-arena':7,'gazprom-arena':5}[venue] || 3) : '';
        const svgURL = venueFile(venue+'.svg'+revision);
        const files = await Promise.all([fetch(svgURL), fetch(venueFile(venue+'.json'+(revision || '?v=2'))), fetch(asset('map-shell.html'))]);
        if (!files.every(r => r.ok)) throw Error('Map assets unavailable');
        const [drawing, config, shell, {mountMap}] = await Promise.all([
            files[0].text(), files[1].json(), files[2].text(), import('./map.js?v=18')
        ]);
        sectors = config.sectors;
        // Photo previews share the event's price palette without adding tickets to inventory.
        const ranges = Object.entries(JSON.parse(native.dataset.priceRanges || '{}'));
        for (const sector of Object.values(sectors)) {
            sector.photos = (sector.photos?.length ? sector.photos : [sector.photo]).filter(photo => photo?.src);
            if (!sector.photos.length || !sector.previewPrice) continue;
            const band = ranges.find(([, [min, max]]) => sector.previewPrice >= min && sector.previewPrice <= max);
            if (band) sector.previewBand = {color: band[0], fill: opaqueSectorFill(band[0])};
        }
        aliases = aliasesFor(config,venue);
        shadow.innerHTML = shell;
        const stage = shadow.getElementById('map-stage');
        stage.classList.add(venue+'-map');
        const svg = prepareDrawing(drawing, svgURL);
        if (eventMap) {
            stage.classList.add('arena-map');
            svg.classList.add('map-svg');
            svg.dataset.orient = 'stadium';
            for (const zone of svg.querySelectorAll('[data-sectors] > [data-id]')) {
                zone.classList.add('sector');
                zone.dataset.sector = zone.dataset.id;
                zone.setAttribute('role','button');
            }
        }
        stage.prepend(svg);
        setHeading();
        const css = document.createElement('link');
        css.rel='stylesheet'; css.href=asset('map.css?v=15');
        const loaded = new Promise((resolve,reject)=>{css.onload=resolve;css.onerror=reject;});
        shadow.prepend(css);
        await loaded;
        info = document.createElement('dialog');
        info.className = 'sector-dialog sector-details';
        info.setAttribute('aria-labelledby', 'sector-details-title');
        info.innerHTML = `
            <div class="sector-details-copy">
                <h2 id="sector-details-title"></h2>
                <p data-description></p>
                <dl>
                    <div><dt>В наличии</dt><dd data-stock></dd></div>
                    <div><dt>Цена</dt><dd data-price></dd></div>
                </dl>
            </div>
            <div class="sector-details-actions">
                <button type="button" class="button button-primary" data-choose>Выбрать билеты</button>
                <button type="button" class="button" data-return>Назад к схеме</button>
            </div>
            <button type="button" class="close-button" aria-label="Закрыть">×</button>`;
        setDescription = mountSectorDescription(info.querySelector('[data-description]'));
        gallery = createSectorGallery('sector-gallery');
        info.prepend(gallery.element);
        shadow.append(info);
        info.querySelector('.close-button').onclick = () => info.close();
        // Let the native dialog handle Escape before the surrounding map modal.
        info.onkeydown = event => {
            if (event.key === 'Escape') event.stopPropagation();
        };
        info.onclick = event => {
            if (event.target !== info) return;
            const rect = info.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) info.close();
        };
        info.querySelector('[data-return]').onclick = () => info.close();
        ticketView = connectTicketView(native);
        native.closest('.map').querySelector('.map__condition-tickets')?.addEventListener('click', event => {
            const trigger = event.target.closest('.js-btn-active-group');
            if (!trigger) return;
            const key = aliases.get(normalize(trigger.dataset.id));
            const record = inventoryFrom(native, aliases)?.get(key);
            if (!record) return;
            event.preventDefault();
            event.stopPropagation();
            showInfo(config.sectors[key], record);
        });
        info.querySelector('[data-choose]').onclick = () => {
            const record = inventoryFrom(native,aliases)?.get(selected);
            info.close();
            if (record && !native.classList.contains('loading')) {
                // Dispatch the same bubbling click handled by the market's sale-type specific code.
                ticketView.start(venue === 'krasnodar' || eventMap ? record.fill : undefined);
                record.node.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
                // On phones the native map asks to open the sector again; the buyer just confirmed that here.
                const mobileOpen = document.querySelector('.mobile_sector.active .mobile_sector__button');
                if (mobileOpen && mobileOpen.dataset.id === record.node.dataset.id) mobileOpen.click();
            }
        };
        render = mountMap(shadow,config,venue==='yas',showInfo,nativeHeader);
        loadVisibleTiles(svg);
        attachLegend?.(shadow.getElementById('price-legend'), css);
        mountEntranceToggle(native.closest('.map').querySelector('.text-under-map'), shadow.querySelector('[data-entrances]'));
    }
    try {
        await prepare();
        sync();
        new MutationObserver(sync).observe(native,{subtree:true,childList:true,attributes:true,
            attributeFilter:['id','class','data-price','data-min-price','data-max-price','data-color','data-count','data-name','data-id']});
    } catch (error) {
        console.warn('Could not load venue map', error);
        // Keep the existing ticket list accessible when an SVG or its inventory cannot load.
        native.closest('.map').querySelector('.venue-view-tabs [data-view="list"]')?.click();
        shadow.replaceChildren('Не удалось загрузить схему. Обновите страницу, чтобы повторить.');
    }
}
for (const control of document.querySelectorAll('.venue-map-version[data-venue]')) mount(control);
