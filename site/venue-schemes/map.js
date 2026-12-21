import {watchPriceScroll} from './price-scroll.js';

// Ticket offers and checkout stay in the native market component.
export function mountMap(root, config, isYas, onChoose, nativeHeader) {
  const $ = id => root.getElementById(id);
  const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const number = new Intl.NumberFormat('ru-RU');
  const money = value => number.format(value) + ' ₽';
  const stage = $('map-stage');
  const selectedPrices = new Set();
  const initialScale = isYas ? 0.78 : 0.65;
  let inventory = new Map();
  let animation = 0, gesture = null, pinch = null;
  let tap = null;
  const pointers = new Map();
  const views = new Map([...stage.querySelectorAll('svg.map-svg')].map(svg => {
    const initial = svg.getAttribute('viewBox').trim().split(/[ ,]+/).map(Number);
    return [svg.dataset.orient, { svg, initial, landscape: initial, bounds: initial, current: [...initial] }];
  }));
  const names = new Map(Object.values(config.sectors).map(s => [s.name.replace(/\s+/g,' ').trim().toUpperCase(),s.id]));
  stage.querySelectorAll('.map-svg text').forEach(label => {
    if(label.closest('[data-sector], [data-entrances]')) return;
    const key = names.get(label.textContent.replace(/\s+/g,' ').trim().toUpperCase());
    if(!key) return;
    label.dataset.sector = key;
    label.setAttribute('role','button');
    label.setAttribute('tabindex','0');
    label.classList.add('sector-name');
  });


  const available = key => inventory.has(key);
  const canOpen = key => available(key) || Boolean(config.sectors[key]?.previewBand);
  const priceFor = key => inventory.get(key)?.price ?? 0;
  const stockText = key => inventory.get(key)?.stock || '';
  const priceBand = sector => inventory.get(sector.id) ?? sector.previewBand;
  function matchesFilter(sector) {
    return !selectedPrices.size || selectedPrices.has(priceBand(sector)?.color.toLowerCase());
  }
  const legend = $('price-legend');
  const updateLegendEdges = watchPriceScroll(legend);
  legend.addEventListener('click', event => {
    const chip = event.target.closest('[data-price-filter]');
    if (chip) togglePriceFilter(chip.dataset.priceFilter);
  });

  function renderLegend() {
    const bands = new Map();
    for (const item of nativeHeader?.querySelectorAll('[data-colorhover]') || []) {
      const color = item.dataset.colorhover.toLowerCase();
      const label = item.querySelector('.item-price')?.textContent.trim();
      if (/^#[0-9a-f]{6}$/.test(color) && label) bands.set(color, label);
    }
    // Older event templates may omit the price legend. Use their sector colours in that case.
    for (const record of [...inventory.values()].sort((a,b) => a.price-b.price)) {
      const color = record.color.toLowerCase();
      if (!bands.has(color)) bands.set(color, record.price.toLocaleString('ru-RU') + ' +');
    }
    for (const color of selectedPrices) {
      if (!bands.has(color)) selectedPrices.delete(color);
    }
    legend.innerHTML = [...bands].map(([color,label]) =>
      `<button type="button" class="price-chip" data-price-filter="${color}" aria-label="${html(label)} ₽" aria-pressed="${selectedPrices.has(color)}" style="--chip:${color};--chip-tint:${color}20"><i aria-hidden="true"></i>${html(label)}</button>`
    ).join('') + (bands.size ? '<span class="price-currency" aria-hidden="true">₽</span>' : '');
    updateLegendEdges();
  }
  function syncStrokeWidth() {
    const source = inventory.values().next().value?.node;
    const matrix = source?.getScreenCTM();
    const width = matrix && Math.hypot(matrix.a, matrix.b);
    if (width > 0) stage.style.setProperty('--native-sector-stroke', width + 'px');
  }
  function renderMap() {
    syncStrokeWidth();
    stage.querySelectorAll('.sector[data-sector], .sector-name[data-sector], .sector-label-link[data-sector]').forEach(group => {
      const key = group.dataset.sector, sector = config.sectors[key];
      if (!sector) return;
      const canBuy = available(key);
      const enabled = canOpen(key);
      group.classList.toggle('is-unavailable', !enabled);
      group.classList.toggle('is-photo-only', enabled && !canBuy);
      group.classList.toggle('is-filtered', enabled && !matchesFilter(sector));
      group.setAttribute('tabindex', enabled ? '0' : '-1');
      group.setAttribute('aria-disabled', String(!enabled));
      if (!group.classList.contains('sector')) return;
      group.classList.remove('sold');
      const band = priceBand(sector);
      const status = canBuy ? money(priceFor(key)) + '. ' + stockText(key) : enabled ? 'Посмотреть фото. Нет билетов' : 'Нет в продаже';
      group.setAttribute('aria-label', `${sector.name}. ${status}`);
      group.style.setProperty('--sector-color', band?.color ?? '');
      group.style.setProperty('--sector-fill', band?.fill ?? '');
      const surfaces = isYas ? '.sec-shape, .zone-shape' : ':scope > :is(path, rect, polygon, ellipse, circle, polyline)';
      group.querySelectorAll(surfaces).forEach(shape => shape.classList.add('sector-surface'));
    });
  }

  function openSector(key) {
    if (canOpen(key)) onChoose(config.sectors[key],inventory.get(key));
  }
  function togglePriceFilter(key) {
    if (selectedPrices.has(key)) selectedPrices.delete(key);
    else selectedPrices.add(key);
    legend.querySelectorAll('[data-price-filter]').forEach(button => {
      button.setAttribute('aria-pressed', String(selectedPrices.has(button.dataset.priceFilter)));
    });
    renderMap();
    hideTooltip();
  }
  function currentView() { return [...views.values()].find(v=>getComputedStyle(v.svg).display!=='none') || [...views.values()][0]; }
  const phoneLayout = matchMedia(isYas ? '(max-width:760px)' : '(max-width:768px)');
  const photoRect = isYas ? $('yas-photo-bounds') : $('kras-photo-bounds')?.querySelector('rect');
  const photoBounds = photoRect && ['x','y','width','height'].map(attr => photoRect[attr].baseVal.value);
  function panBounds(view) {
    if (config.frame) return view.extent || view.landscape;
    const usePhotoBounds = isYas ? view.svg.classList.contains('realistic') : phoneLayout.matches;
    return usePhotoBounds && photoBounds ? photoBounds : view.bounds;
  }
  function limitWidth(view, width) {
    const bounds = panBounds(view);
    const aspect = view.bounds[2] / view.bounds[3];
    return Math.min(bounds[2], bounds[3] * aspect, view.bounds[2], Math.max(view.bounds[2] * .22, width));
  }
  function constrain(view, box) {
    const [x,y,width,height] = panBounds(view);
    const w = limitWidth(view, box[2]), h = w * view.bounds[3] / view.bounds[2];
    return [
      Math.max(x, Math.min(x + width - w, box[0] + (box[2] - w)/2)),
      Math.max(y, Math.min(y + height - h, box[1] + (box[3] - h)/2)),
      w, h
    ];
  }
  const watermarkPattern = $('kras-map-watermark') || (config.frame && stage.querySelector('pattern'));
  const watermarkContainers = [root.host.closest('.map'), document.getElementById('schemeModal')];
  const entrances = stage.querySelector('[data-entrances]');
  // The facade sign and its bottom-anchored gate are laid out as a pair.
  const landmarks = stage.querySelectorAll('.surrounding-labels text:not([data-facade-sign])');
  // Keep the names of nearby streets and stands unless covered by a gate.
  function syncGateLabels() {
    if (!landmarks.length) return;
    const plates = entrances.getAttribute('display') === 'inline'
      ? Array.from(entrances.querySelectorAll('rect'), r=>r.getBoundingClientRect()) : [];
    for (const label of landmarks) {
      const b=label.getBoundingClientRect();
      const covered=plates.some(a=>a.right>b.left-3 && a.left<b.right+3 && a.bottom>b.top-3 && a.top<b.bottom+3);
      label.style.visibility=covered?'hidden':'';
    }
  }
  function syncMapScale(view) {
    if (!view.svg.clientWidth) return;
    if (entrances) {
      const matrix = entrances.parentNode.getScreenCTM();
      const stadiumScale = matrix && Math.hypot(matrix.a, matrix.b);
      if (stadiumScale > 0) entrances.style.setProperty('--entrance-scale', Math.min(1.9, Math.max(1, .5 / stadiumScale)));
      if (config.frame) syncGateLabels();
    }
    const scale = view.svg.getScreenCTM()?.a;
    if (!watermarkPattern || !(scale > 0)) return;
    const size = watermarkPattern.width.baseVal.value * scale + 'px';
    for (const container of watermarkContainers) container?.style.setProperty('--venue-map-pattern-size', size);
  }
  function applyView(view, box) {
    const previousWidth = view.current[2];
    view.current = constrain(view,box);
    view.svg.style.setProperty('--sector-zoom', view.bounds[2] * initialScale / view.current[2]);
    view.svg.setAttribute('viewBox',view.current.map(n=>n.toFixed(2)).join(' '));
    if (view.current[2] !== previousWidth) syncMapScale(view);
  }
  function setArenaBleed(view, extra) {
    view.svg.querySelectorAll('[data-bleed]').forEach(n=>n.remove());
    view.extent = null;
    if (!extra) return;
    const [left, top, width, height] = view.landscape;
    const aerial = view.svg.querySelector('[data-basemap]');
    aerial.id = 'arena-aerial';
    const edge = height / 6;
    for (const bottom of [false, true]) {
      const strip = document.createElementNS(view.svg.namespaceURI,'svg');
      strip.setAttribute('data-bleed','');
      strip.setAttribute('x',left);
      strip.setAttribute('y',top+(bottom ? height-edge : -extra));
      strip.setAttribute('width',width);
      strip.setAttribute('height',edge+extra);
      strip.setAttribute('viewBox',[left,top+(bottom ? height-edge : 0),width,edge].join(' '));
      strip.setAttribute('preserveAspectRatio','none');
      strip.setAttribute('overflow','hidden');
      strip.setAttribute('pointer-events','none');
      const copy = document.createElementNS(view.svg.namespaceURI,'use');
      copy.setAttribute('href','#'+aerial.id);
      strip.append(copy);
      aerial.after(strip);
    }
    view.extent = [left,top-extra,width,height+2*extra];
  }
  function resizeMap(force = false) {
    const {width, height} = stage.getBoundingClientRect();
    if (!width || !height) return;
    syncStrokeWidth();
    for (const view of views.values()) {
      if (config.frame) {
        // Fit the overview once per layout, regardless of the visibility of the gates.
        const [cx, cy, w, h] = config.frame;
        const [gateWidth, gateHeight] = config.gateSize || [0, 0];
        const ratio = width / height;
        if (!force && view.ratio === ratio) continue;
        let maxWidth = Math.min(view.landscape[2], view.landscape[3] * ratio);
        const [left, top, oldWidth, oldHeight] = view.current;
        // Keep gate 8 above the zoom buttons in short, portrait map dialogs.
        const centered = stage.classList.contains('gazprom-arena-map');
        const cornerWidth = centered && height < 440 && width < 430 ? 1260 : 0;
        const fitWidth = Math.min(view.landscape[2], Math.max(w, gateWidth, h * ratio, gateHeight * ratio, cornerWidth));
        // On very tall phones only the decorative top and bottom edges
        // need extra height. The rink, stands and marker locations stay fixed.
        const heightAtCenter = centered ? 2 * Math.min(cy-view.landscape[1],view.landscape[1]+view.landscape[3]-cy) : view.landscape[3];
        const extra = ratio < 1 ? Math.max(0, (fitWidth/ratio-heightAtCenter)/2) : 0;
        if (extra || view.extent) {
          setArenaBleed(view, extra);
          if (extra) maxWidth = fitWidth;
        }
        const fit = Math.min(maxWidth, fitWidth);
        const reset = force || !view.ratio || oldWidth >= view.fit - 1;
        const nextWidth = reset ? fit : Math.min(fit, oldWidth);
        const centerX = reset ? cx : left + oldWidth / 2;
        const centerY = reset ? cy : top + oldHeight / 2;
        view.ratio = ratio;
        view.fit = fit;
        view.bounds = [0, 0, maxWidth, maxWidth / ratio];
        applyView(view, [centerX - nextWidth / 2, centerY - nextWidth / ratio / 2, nextWidth, nextWidth / ratio]);
        syncMapScale(view);
        continue;
      }
      const fillViewport = phoneLayout.matches || (isYas && view.svg.classList.contains('realistic'));
      const [x, y, w, h] = view.initial;
      const newHeight = fillViewport ? Math.max(h, w * height / width) : h;
      const newWidth = fillViewport ? Math.max(w, h * width / height) : w;
      if (!force && newWidth === view.bounds[2] && newHeight === view.bounds[3]) continue;
      cancelAnimationFrame(animation);
      const [currentX, currentY, currentWidth, currentHeight] = view.current;
      const zoom = currentWidth / view.bounds[2];
      view.bounds = [x + (w - newWidth) / 2, y + (h - newHeight) / 2, newWidth, newHeight];
      applyView(view, [
        currentX + (currentWidth - newWidth * zoom) / 2,
        currentY + (currentHeight - newHeight * zoom) / 2,
        newWidth * zoom,
        newHeight * zoom,
      ]);
    }
    syncMapScale(currentView());
  }
  new ResizeObserver(() => resizeMap()).observe(stage);
  if (config.frame && entrances) {
    new MutationObserver(syncGateLabels).observe(entrances, {attributes:true, attributeFilter:['display']});
  }
  function animateView(view, target) {
    cancelAnimationFrame(animation);
    target=constrain(view,target); const start=[...view.current],t0=performance.now();
    const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:240;
    function tick(now) {
      const t=duration?Math.min(1,(now-t0)/duration):1, ease=1-Math.pow(1-t,3);
      applyView(view,start.map((n,i)=>n+(target[i]-n)*ease));
      if(t<1)animation=requestAnimationFrame(tick);
    }
    animation=requestAnimationFrame(tick);
  }
  function pointInSvg(view,x,y) {
    const matrix=view.svg.getScreenCTM();
    return matrix ? new DOMPoint(x,y).matrixTransform(matrix.inverse()) : new DOMPoint();
  }
  function zoom(factor,x,y,animated=true) {
    const view=currentView(),box=[...view.current],rect=view.svg.getBoundingClientRect();
    const center=pointInSvg(view,x??rect.x+rect.width/2,y??rect.y+rect.height/2);
    const w=limitWidth(view,box[2]*factor),ratio=w/box[2];
    const next=[center.x-(center.x-box[0])*ratio,center.y-(center.y-box[1])*ratio,w,box[3]*ratio];
    if(animated) animateView(view,next); else applyView(view,next);
  }
  function hideTooltip() {
    $('map-tooltip').hidden=true;
    stage.querySelectorAll('.is-hovered').forEach(n=>n.classList.remove('is-hovered'));
  }
  function showTooltip(group,event) {
    const key=group.dataset.sector,sector=config.sectors[key];
    if(!sector||event.pointerType==='touch'){hideTooltip();return;}
    stage.querySelectorAll('.is-hovered').forEach(n=>n.classList.remove('is-hovered'));
    const record = inventory.get(key);
    for (const id of record?.members || [key]) {
      stage.querySelectorAll('.sector[data-sector="' + CSS.escape(id) + '"]').forEach(shape => shape.classList.add('is-hovered'));
    }
    const tip=$('map-tooltip');
    let details = canOpen(key) ? '<span>Посмотреть фото · Нет билетов</span>' : '<span>Нет в продаже</span>';
    if (!record && sector.previewBand) details += `<span>Категория от ${money(sector.previewPrice)}</span>`;
    if (record) {
      const price = record.maxPrice > record.price
        ? number.format(record.price) + ' - ' + money(record.maxPrice)
        : money(record.price);
      details = `<span>Свободных мест - ${number.format(record.count)}</span><span>${price}</span>`;
    }
    const title = record?.members ? record.members.map(id => config.sectors[id].name).join(', ') : sector.name;
    tip.innerHTML = `<strong>${html(title)}</strong>${details}`;
    tip.hidden=false;
    const rect=stage.getBoundingClientRect();
    const gx=event.clientX-rect.x,gy=event.clientY-rect.y;
    tip.style.left=Math.max(8,Math.min(rect.width-tip.offsetWidth-8,gx+16))+'px';
    tip.style.top=Math.max(8,Math.min(rect.height-tip.offsetHeight-8,gy-70))+'px';
  }
  function nearby(x,y) {
    $('nearby-title').textContent='Какой сектор открыть?';
    $('nearby-dialog').querySelector('.eyebrow').textContent='Рядом несколько секторов';
    const svg=currentView().svg;
    const candidates=[...svg.querySelectorAll('.sector[data-sector]')].filter(g=>canOpen(g.dataset.sector)).map(g=>{
      const r=g.getBoundingClientRect();
      const dx=Math.max(r.left-x,0,x-r.right),dy=Math.max(r.top-y,0,y-r.bottom);
      return {key:g.dataset.sector,distance:Math.hypot(dx,dy)};
    }).filter(c=>c.distance<24).sort((a,b)=>a.distance-b.distance).slice(0,3);
    if(!candidates.length)return;
    if(candidates.length===1){openSector(candidates[0].key);return;}
    $('nearby-options').innerHTML=candidates.map(({key})=>`<button type="button" data-open-sector="${key}"><span>${html(config.sectors[key].name)}</span><b>${available(key)?money(priceFor(key)):'Посмотреть фото'}</b></button>`).join('');
    $('nearby-dialog').showModal();
  }
  stage.addEventListener('pointerdown',event=>{
    tap = null;
    if(event.target.closest('button, a')||event.button>0)return;
    cancelAnimationFrame(animation);hideTooltip();
    const view=currentView();
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if (pointers.size === 1) {
      // Touch browsers can retarget a narrow SVG sector to the surrounding map.
      const hit = event.pointerType === 'touch' ? root.elementFromPoint(event.clientX, event.clientY) : null;
      const target = hit?.closest('[data-sector]') || event.target.closest('[data-sector]');
      gesture = {view, startX:event.clientX, startY:event.clientY, start:[...view.current], target, moved:false, pinched:false};
    }
    if(pointers.size===2){const [a,b]=[...pointers.values()];pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),width:view.current[2]};gesture.pinched=true;}
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove',event=>{
    if(!pointers.has(event.pointerId)){
      const group=event.target.closest('[data-sector]');
      if(group)showTooltip(group,event);else hideTooltip();
      return;
    }
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    if(pointers.size===2 && pinch){
      const [a,b]=[...pointers.values()],distance=Math.hypot(a.x-b.x,a.y-b.y);
      const factor=(pinch.width*pinch.distance/distance)/currentView().current[2];
      zoom(factor,(a.x+b.x)/2,(a.y+b.y)/2,false);return;
    }
    if(!gesture||gesture.pinched)return;
    const dx=event.clientX-gesture.startX,dy=event.clientY-gesture.startY;
    if(Math.hypot(dx,dy)<6&&!gesture.moved)return;
    gesture.moved=true;
    const scale=gesture.view.svg.getScreenCTM()?.a;
    const matrix=gesture.view.svg.getScreenCTM();
    const unit=matrix?Math.hypot(matrix.a,matrix.b):Math.abs(scale||1);
    applyView(gesture.view,[gesture.start[0]-dx/unit,gesture.start[1]-dy/unit,gesture.start[2],gesture.start[3]]);
  });
  function pointerEnd(event,cancelled=false){
    const wasPointer=pointers.delete(event.pointerId);
    if(!wasPointer)return;
    if(!pointers.size){
      if(gesture&&!gesture.moved&&!gesture.pinched&&!cancelled){
        tap = {key: gesture.target?.dataset.sector, touch: event.pointerType === 'touch'};
      }
      gesture=null;pinch=null;
    }
  }
  stage.addEventListener('pointerup',e=>pointerEnd(e));
  stage.addEventListener('pointercancel',e=>pointerEnd(e,true));
  // Open on click, after the touch sequence, so its follow-up click cannot land on the sheet.
  stage.addEventListener('click', event => {
    const selection = tap;
    tap = null;
    if (!selection || event.target.closest('button, a')) return;
    if (selection.key) {
      openSector(selection.key);
    } else if (selection.touch) nearby(event.clientX, event.clientY);
  });
  stage.addEventListener('pointerleave',()=>{if(!pointers.size)hideTooltip();});
  stage.addEventListener('wheel',event=>{
    if(!event.ctrlKey&&!event.metaKey)return;
    event.preventDefault();zoom(event.deltaY>0?1.12:.89,event.clientX,event.clientY,false);
  },{passive:false});
  stage.addEventListener('keydown',event=>{
    const group=event.target.closest('[data-sector]');
    if(group&&['Enter',' '].includes(event.key)){
      event.preventDefault();
      openSector(group.dataset.sector);
    }
    else if(['+','='].includes(event.key)){event.preventDefault();zoom(.8);}
    else if(event.key==='-'){event.preventDefault();zoom(1.25);}
  });
  $('zoom-in').addEventListener('click',()=>zoom(.8));
  $('zoom-out').addEventListener('click',()=>zoom(1.25));
  root.addEventListener('click',event=>{
    const target=event.target.closest('button');
    if(!target)return;
    if(target.dataset.openSector){if($('nearby-dialog').open)$('nearby-dialog').close();openSector(target.dataset.openSector);return;}
    if(target.dataset.close){$(target.dataset.close).close();return;}
  });
  function fitLayout() {
    if (config.frame) return resizeMap(true);
    views.forEach(view => {
      view.initial = phoneLayout.matches && !isYas ? [-65,-60,1100,850] : view.landscape;
      if (isYas) {
        const [x, y, w, h] = view.landscape;
        // The circuit spans the width; crop the excess sky and ground at entry.
        // Keep the extended horizontal overview reachable on both screen shapes.
        const overviewHeight = h * 0.98;
        view.initial = [x - w * 0.12, y + (h - overviewHeight) / 2 + 45, w * 1.24, overviewHeight];
      }
      view.bounds = view.initial;
      const [x, y, width, height] = view.bounds;
      // Leave the full surroundings reachable with the minus button.
      const mobileCircuit = isYas && phoneLayout.matches && view.svg.classList.contains('realistic');
      const scale = mobileCircuit ? 0.82 : isYas && !phoneLayout.matches ? 0.9 : initialScale;
      applyView(view, [x + width * (1 - scale) / 2, y + height * (1 - scale) / 2,
        width * scale, height * scale]);
    });
    resizeMap();
  }
  phoneLayout.addEventListener('change',fitLayout);
  fitLayout();
  return records => { inventory=records; renderLegend(); renderMap(); hideTooltip(); };
}
