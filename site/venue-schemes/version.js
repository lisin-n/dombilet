import {mountSectorDescription} from './sector-description.js';
import {createSectorGallery} from './sector-gallery.js';
import {connectTicketView} from './ticket-view.js';
// The native map remains the authority for sector IDs, availability and purchase actions.
const asset = file => new URL(file, import.meta.url);
// The north and south tiles now use a four-column grid. Keep cached tiles from the old layout out of it.
const aerialAsset = file => asset('assets/' + file + (file.startsWith('yas-') ? '?v=4x4-sand' : ''));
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

function mountAerialTiles(svg, overview, folder, count, gutter) {
    const layer = document.createElementNS(svg.namespaceURI, 'g');
    layer.setAttribute('class', overview.getAttribute('class'));
    overview.after(layer);
    const tiles = new Map();
    const originX = overview.x.baseVal.value, originY = overview.y.baseVal.value;
    const spanX = overview.width.baseVal.value / count, spanY = overview.height.baseVal.value / count;
    const loading = new Set();
    let queue = [], visible = new Set(), onScreen = false, timer;

    function loadNext() {
        while (loading.size < 2 && queue.length) {
            const {key, col, row} = queue.shift();
            const tile = document.createElementNS(svg.namespaceURI, 'image');
            // Overlapping gutters keep neighbouring images seamless at fractional zoom.
            tile.setAttribute('x', originX + col * spanX - gutter);
            tile.setAttribute('y', originY + row * spanY - gutter);
            tile.setAttribute('width', spanX + 2 * gutter);
            tile.setAttribute('height', spanY + 2 * gutter);
            tile.setAttribute('preserveAspectRatio', 'none');
            loading.add(key);
            tiles.set(key, tile);
            tile.onload = tile.onerror = event => {
                loading.delete(key);
                if (event.type === 'error' || !visible.has(key)) {
                    tiles.delete(key);
                    tile.remove();
                }
                loadNext();
            };
            layer.append(tile);
            tile.setAttribute('href', aerialAsset(folder + '/' + key + '.webp'));
        }
    }

    function refresh() {
        const rect = svg.getBoundingClientRect(), matrix = svg.getScreenCTM();
        visible = new Set();
        if (onScreen && svg.classList.contains('realistic') && rect.width && rect.height && matrix && getComputedStyle(overview).display !== 'none') {
            const inverse = matrix.inverse();
            const start = new DOMPoint(rect.left, rect.top).matrixTransform(inverse);
            const end = new DOMPoint(rect.right, rect.bottom).matrixTransform(inverse);
            const centerX = (start.x + end.x) / 2, centerY = (start.y + end.y) / 2;
            for (let row = Math.max(0, Math.floor((start.y - originY) / spanY)); row < count && originY + row * spanY < end.y; row++) {
                for (let col = Math.max(0, Math.floor((start.x - originX) / spanX)); col < count && originX + col * spanX < end.x; col++) {
                    const key = col + '-' + row;
                    visible.add(key);
                    if (tiles.has(key)) continue;
                    const distance = Math.hypot(originX + (col + .5) * spanX - centerX, originY + (row + .5) * spanY - centerY);
                    queue.push({key, col, row, distance});
                }
            }
        }
        for (const [key, tile] of tiles) {
            if (visible.has(key) || loading.has(key)) continue;
            tile.remove();
            tiles.delete(key);
        }
        queue.sort((a, b) => a.distance - b.distance);
        loadNext();
    }

    function schedule() {
        // Paint the overview first. Rebuild the pending queue after gestures settle.
        queue = [];
        clearTimeout(timer);
        timer = setTimeout(refresh, 90);
    }
    new IntersectionObserver(([entry]) => {
        onScreen = entry.isIntersecting;
        schedule();
    }).observe(svg);
    new MutationObserver(schedule).observe(svg, {attributes:true, attributeFilter:['class', 'viewBox']});
    new ResizeObserver(schedule).observe(svg);
}

function mountBackground(control, shadow, venue) {
    const isYas = venue === 'yas';
    const button = document.createElement('button');
    button.type = 'button';
    button.hidden = true;
    control.append(button);
    const variantMode = isYas ? 'light-water' : 'sparse-green';
    const variantButton = document.createElement('button');
    variantButton.type = 'button';
    variantButton.hidden = true;
    variantButton.className = isYas ? 'venue-water-toggle' : 'venue-tree-toggle';
    variantButton.textContent = isYas ? 'Светлая вода' : 'Редкие деревья';
    control.append(variantButton);
    const facadeButton = isYas ? null : document.createElement('button');
    if (facadeButton) {
        facadeButton.type = 'button';
        facadeButton.hidden = true;
        facadeButton.className = 'venue-facade-toggle';
        facadeButton.textContent = 'Проёмы фасада';
        control.append(facadeButton);
    }
    const defaultBackground = control.dataset.defaultBackground;
    const requestedBackground = new URL(location.href).searchParams.get('background') || defaultBackground;
    const supported = requestedBackground === 'realistic' || requestedBackground === variantMode;
    let mode = supported ? requestedBackground : 'schematic';
    let openFacade = !isYas && supported && new URL(location.href).searchParams.get('facade') === 'openings';
    let image, loaded = false;
    let sparseImage, sparseReady = false;

    function loadSparseTrees(svg) {
        sparseImage = image.cloneNode(false);
        sparseImage.removeAttribute('href');
        sparseImage.setAttribute('class', 'kras-aerial kras-sparse-trees');
        image.before(sparseImage);
        sparseImage.onload = () => {
            sparseReady = true;
            mountAerialTiles(svg, sparseImage, 'krasnodar-sparse-detail', 6, 1);
            sync(!button.hidden);
        };
        sparseImage.onerror = () => {
            sparseImage.remove();
            sparseImage = null;
            if (mode === variantMode) setMode('realistic');
            sync(!button.hidden);
        };
        sparseImage.setAttribute('href', asset('assets/krasnodar-sparse-aerial.webp'));
    }

    function sync(active) {
        const svg = shadow.querySelector('.map-svg');
        const wanted = mode !== 'schematic';
        const variantSelected = mode === variantMode;
        button.hidden = !active;
        button.textContent = wanted ? 'Схематичная подложка' : 'Реалистичная подложка';
        variantButton.hidden = !active;
        variantButton.setAttribute('aria-pressed', String(variantSelected));
        if (facadeButton) {
            facadeButton.hidden = !active;
            facadeButton.setAttribute('aria-pressed', String(openFacade && wanted));
        }
        if (!svg) return;
        const showRealistic = active && wanted && loaded;
        if (svg.classList.contains('realistic') !== showRealistic) {
            svg.classList.toggle('realistic', showRealistic);
            svg.dispatchEvent(new Event('venue-background-change'));
        }
        if (isYas) {
            const tint = svg.querySelector('#yas-water-tint');
            svg.classList.toggle('light-water', showRealistic && variantSelected);
            if (showRealistic && variantSelected && tint && !tint.hasAttribute('href')) tint.setAttribute('href', asset('assets/yas-light-water.svg'));
        } else {
            const facade = svg.querySelector('#kras-facade-openings');
            svg.classList.toggle('open-facade', showRealistic && openFacade);
            if (showRealistic && openFacade && !facade.hasAttribute('href')) {
                facade.setAttribute('href', asset('assets/krasnodar-facade-openings.webp'));
            }
            svg.classList.toggle('sparse-trees', showRealistic && variantSelected && sparseReady);
            if (showRealistic && variantSelected && !sparseImage) loadSparseTrees(svg);
        }
        if (!active || !wanted || image) return;
        if (isYas) {
            image = svg.querySelector('#yas-aerial-overview');
        } else {
            image = document.createElementNS(svg.namespaceURI, 'image');
            image.setAttribute('class', 'kras-aerial kras-original-trees');
            image.setAttribute('x', '-415');
            image.setAttribute('y', '-535');
            image.setAttribute('width', '1800');
            image.setAttribute('height', '1800');
            svg.querySelector('.kras-landscape').after(image);
        }
        image.onload = () => {
            if (isYas) {
                mountAerialTiles(svg, image, 'yas-detail', 4, 1.5625);
                for (const side of ['north', 'south']) {
                    const extension = svg.querySelector('#yas-' + side + '-overview');
                    extension.setAttribute('href', aerialAsset('yas-' + side + '.webp'));
                    mountAerialTiles(svg, extension, 'yas-' + side, 4, 1.5625);
                }
            } else {
                const annex = document.createElementNS(svg.namespaceURI, 'image');
                annex.setAttribute('class', 'kras-aerial');
                annex.setAttribute('x', '93');
                annex.setAttribute('y', '4');
                annex.setAttribute('width', '782');
                annex.setAttribute('height', '214');
                annex.setAttribute('href', asset('assets/krasnodar-annex.webp'));
                svg.querySelector('.kras-promenade').after(annex);
                mountAerialTiles(svg, image, 'krasnodar-detail', 6, 1);
            }
            loaded = true;
            sync(!button.hidden);
        };
        image.onerror = () => {
            if (isYas) image.removeAttribute('href');
            else image.remove();
            image = null;
            setMode('schematic');
            sync(!button.hidden);
            button.textContent = 'Повторить загрузку подложки';
        };
        image.setAttribute('href', aerialAsset(venue + '-aerial.webp'));
    }
    function setMode(next) {
        mode = next;
        const url = new URL(location.href);
        if (mode === 'schematic' && defaultBackground !== 'realistic') url.searchParams.delete('background');
        else url.searchParams.set('background', mode);
        if (facadeButton) {
            if (mode === 'schematic') openFacade = false;
            if (openFacade) url.searchParams.set('facade', 'openings');
            else url.searchParams.delete('facade');
        }
        history.replaceState(history.state, '', url);
    }
    if (facadeButton) facadeButton.onclick = () => {
        openFacade = !openFacade;
        setMode(mode === 'schematic' ? 'realistic' : mode);
        sync(true);
    };
    variantButton.onclick = () => {
        setMode(mode === variantMode ? 'realistic' : variantMode);
        sync(true);
    };
    button.onclick = () => {
        setMode(mode === 'schematic' ? 'realistic' : 'schematic');
        sync(true);
    };
    return {sync, requested: supported, reset() { setMode('schematic'); }};
}

function fitMobileScheme(modal) {
    const viewport = window.visualViewport;
    if (!modal || !viewport) return;
    function fit() {
        modal.style.setProperty('--venue-screen-top', viewport.offsetTop + 'px');
        modal.style.setProperty('--venue-screen-left', viewport.offsetLeft + 'px');
        modal.style.setProperty('--venue-screen-height', viewport.height + 'px');
        modal.style.setProperty('--venue-screen-width', viewport.width + 'px');
    }
    // The site moves the map into this dialog at the end of its opening transition.
    modal.addEventListener('shown.bs.modal', () => {
        fit();
        viewport.addEventListener('resize', fit);
        viewport.addEventListener('scroll', fit);
    });
    modal.addEventListener('hidden.bs.modal', () => {
        viewport.removeEventListener('resize', fit);
        viewport.removeEventListener('scroll', fit);
    });
}

async function mount(control) {
    const venue = control.dataset.venue;
    const native = control.parentElement.querySelector('#map');
    const nativeHeader = native.parentElement.querySelector('.map-header');
    const descriptions = JSON.parse(native.parentElement.querySelector('.venue-sector-descriptions')?.textContent || '{}');
    const attachLegend = mountViewTabs(native.closest('.map'), nativeHeader);
    fitMobileScheme(document.getElementById('schemeModal'));
    const button = control.querySelector('button');
    const key = 'venue-map-version:' + venue;
    const host = document.createElement('div');
    host.className = 'venue-scheme-map';
    host.hidden = true;
    native.before(host);
    const eventBody = native.closest('.events__body-wrapper');
    const stickers = eventBody?.parentElement.querySelector(':scope > .events__stickers');
    if (stickers) stickers.after(control);
    else (eventBody || native.closest('.map-group') || host).before(control);
    const shadow = host.attachShadow({mode:'open'});
    const background = mountBackground(control, shadow, venue);
    let enabled = false, render, aliases, info, selected;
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
    let preferred = false;
    try { preferred = localStorage.getItem(key) === 'new'; } catch {}

    preferred ||= Boolean(background?.requested);

    function display(active) {
        enabled = active;
        host.hidden = !active;
        background?.sync(active);
        native.classList.toggle('venue-scheme-original', active);
        native.inert = active;
        nativeHeader?.classList.toggle('venue-scheme-header-hidden', active);
        button.textContent = active ? 'Вернуться к обычной схеме' : 'Новая схема';
        button.setAttribute('aria-pressed', String(active));
        if (!active) {
            ticketView?.reset();
            info?.close();
            window.map?.invalidateSize?.({pan:false});
        }
    }
    function showInfo(sector, record) {
        selected = sector.id;
        const content = descriptions[record.node.dataset.pk];
        const text = typeof content === 'string' ? content : content?.description || '';
        const memberPhotos = record.members?.map(id => sectors[id].photo);
        const photos = (content?.photos ?? memberPhotos ?? sector.photos ?? [sector.photo]).filter(photo => photo?.src);
        if (ticketView.openQuantity(record, sector, text, photos)) return;
        info.querySelector('h2').textContent = sector.name;
        info.querySelector('[data-stock]').textContent = record.stock;
        info.querySelector('[data-price]').textContent = 'от ' + record.price.toLocaleString('ru-RU') + ' ₽';
        setDescription(text);
        gallery.setPhotos(photos);
        info.showModal();
    }
    function sync() {
        if (!render) return;
        const loading = native.classList.contains('loading');
        const records = inventoryFrom(native,aliases);
        const usable = records !== null;
        if (enabled && !loading && !usable) display(false);
        control.hidden = !enabled && (!usable || loading);
        if (enabled || (preferred && usable && !loading)) {
            if (!enabled) display(true);
            render(loading ? new Map() : records || new Map());
        }
    }
    async function prepare() {
        const files = await Promise.all([fetch(asset(venue+'.html')),fetch(asset(venue+'.json'))]);
        if (!files.every(r=>r.ok)) throw Error('Map assets unavailable');
        const [markup,config,{mountMap}] = await Promise.all([files[0].text(),files[1].json(),import('./map.js')]);
        sectors = config.sectors;
        aliases = aliasesFor(config,venue);
        shadow.innerHTML = markup;
        setHeading();
        const css = document.createElement('link');
        css.rel='stylesheet'; css.href=asset('map.css');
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
            if (!enabled || !trigger) return;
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
                ticketView.start(venue === 'krasnodar' ? record.fill : undefined);
                record.node.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
                // On phones the native map asks to open the sector again; the buyer just confirmed that here.
                const mobileOpen = document.querySelector('.mobile_sector.active .mobile_sector__button');
                if (mobileOpen && mobileOpen.dataset.id === record.node.dataset.id) mobileOpen.click();
            }
        };
        render = mountMap(shadow,config,venue==='yas',showInfo,nativeHeader,background.requested);
        attachLegend?.(shadow.getElementById('price-legend'), css);
        mountEntranceToggle(native.closest('.map').querySelector('.text-under-map'), shadow.querySelector('[data-entrances]'));
    }
    // Load the drawing only when this venue actually has a buyer who requests it.
    let ready;
    async function activate() {
        button.disabled = true;
        try {
            await (ready ||= prepare());
            const records = inventoryFrom(native,aliases);
            if (native.classList.contains('loading')) {
                preferred = true;
                sync();
                return;
            }
            if (!records) { sync(); return; }
            display(true);
            render(records);
            preferred = true;
            try { localStorage.setItem(key,'new'); } catch {}
        } catch (error) {
            console.warn('Could not load optional map', error);
            ready = null;
            display(false);
            button.textContent = 'Повторить загрузку новой схемы';
        } finally { button.disabled = false; }
    }
    button.onclick = () => {
        if (!enabled) { activate(); return; }
        preferred = false;
        background?.reset();
        try { localStorage.removeItem(key); } catch {}
        display(false);
    };
    control.hidden = false;
    new MutationObserver(sync).observe(native,{subtree:true,childList:true,attributes:true,
        attributeFilter:['id','class','data-price','data-min-price','data-max-price','data-color','data-count','data-name','data-id']});
    if (preferred) await activate();
}
for (const control of document.querySelectorAll('.venue-map-version[data-venue]')) mount(control);
