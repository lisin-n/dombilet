// Adapt a small per-sector fixture to both of the market's ticket endpoints.
// Everything, including list mode, uses the same prices, seat numbers and IDs.
(() => {
  const esc = v => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  const rub = n => Number(n).toLocaleString('ru-RU') + ' ₽';

  function ticketsFor(plan) {
    return plan.offers.map(([index,price,linked,limited]) => {
      const [,,,s,r] = plan.points[index];
      return {
        is_active:true, eid:String(plan.id*10000 + index),
        location:plan.name + ', ряд ' + r + ', место ' + s,
        selected:false, p:String(price), qty_available:1, r, s, r2:'', s2:'',
        sn:plan.name, ss:plan.slug, date:false,
        linked_tickets_id:linked ? plan.id + '-' + linked : '', limited_view:Boolean(limited)
      };
    });
  }

  function seatSvg({points,labels,tables,slug,field}) {
    const coords = points.concat(labels);
    const xs = coords.map(t => t[0]), ys = coords.map(t => t[1]);
    const left = Math.min(...xs) - 21, top = Math.min(...ys) - 15;
    const w = Math.ceil(Math.max(...xs) + 21 - left), h = Math.ceil(Math.max(...ys) + 60 - top);
    const rows = new Map();
    for (const [x,y,size,seat,row] of points) {
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push('<g data-point-id="' + esc(seat) + '">' +
        '<rect class="cls-1001" x="'+(x-size/2)+'" y="'+(y-size/2)+'" width="'+size+'" height="'+size+'" rx="0.8"/>' +
        '<text class="cls-1002" x="'+x+'" y="'+y+'" font-size="'+(size*.76)+'">'+esc(seat)+'</text></g>');
    }
    const rowShapes = Array.from(rows, ([n, seats]) =>
      '<g data-row-id="'+esc(n)+'">'+seats.join('')+'</g>').join('');
    const rowLabels = labels.map(([x,y,n]) =>
      '<text class="cls-1006" x="'+x+'" y="'+y+'">'+esc(n)+'</text>').join('');
    const furniture = tables.map(([x,y,r]) =>
      '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="#e1e6e5" stroke="#a8b7b2"/>').join('');
    const mid = left + w/2, line = Math.min(w*.28,150);
    return '<svg id="spartak" xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="'+
      [left,top,w,h].join(' ')+'" font-family="Arial, sans-serif" text-anchor="middle" dominant-baseline="central">' +
      '<defs><style>#spartak .cls-1001{fill:#ededed;stroke:#bbb;stroke-width:.63px}#spartak text{pointer-events:none;dominant-baseline:central}#spartak g[data-point-id]:not(.active) text{display:none}#spartak .cls-1006{font-size:12px}</style>' +
      '<pattern id="check" width="1" height="1" viewBox="0 0 16 16"><rect width="16" height="16" fill="#00973e"/><path d="M3 8l3.5 3.5L13 5" fill="none" stroke="#fff" stroke-width="1.8"/></pattern>' +
      '<pattern id="cross" width="1" height="1" viewBox="0 0 16 16"><rect width="16" height="16" fill="#e65339"/><path d="M4 4l8 8m-8 0 8-8" fill="none" stroke="#fff" stroke-width="1.8"/></pattern></defs>' +
      '<g class="small-active"><g id="'+slug+'">'+furniture+rowShapes+'<g>'+rowLabels+'</g></g></g>' +
      '<g transform="translate('+mid+' '+(top+h-32)+')"><path d="M-'+line+' 0H'+line+'" stroke="#252929"/>' +
      '<text y="17" font-size="16">'+field+'</text></g></svg>';
  }

  function seatList(tickets) {
    const groups = new Map();
    for (const t of tickets) {
      const key = t.r + '/' + t.p;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    const item = t => '<div class="ticket-row_list-item" json="'+esc(JSON.stringify(t).replaceAll('"',"'"))+
      '" data-price="'+t.p+'" data-seat="'+esc(t.s)+'" data-row="'+esc(t.r)+'" data-ot="" data-st="" data-sector="'+
      esc(t.sn)+'" data-linked-tickets-id="'+t.linked_tickets_id+'" data-limited-view="'+t.limited_view+'">'+esc(t.s)+'</div>';
    return '<div class="tickets">'+Array.from(groups.values(), group =>
      '<div class="ticket-row"><div class="ticket-row_header"><b>Ряд '+esc(group[0].r)+'</b> | '+rub(group[0].p) +
      '</div><div class="ticket-row_list">'+group.map(item).join('')+'</div></div>').join('')+'</div>';
  }

  // The snapshot chooses the control that returns from a sector by user agent.
  // Here the actual choice between an inline map and a modal is responsive.
  document.addEventListener('DOMContentLoaded', () => {
    const mobile = matchMedia('(max-width: 768px)');
    if (window.isMobile) window.isMobile.any = () => mobile.matches;
    mobile.addEventListener('change', () => {
      document.querySelector('#schemeModal.show .modal-mobile__btn-close')?.click();
    });
    // The original seat overlay reserves 300px above the plan. On short
    // landscape screens the actual header leaves considerably more room.
    const pane = document.getElementById('mapa');
    const resizeSeats = new ResizeObserver(() => {
      const map = window.map_2;
      if (!map || !pane.clientHeight || innerHeight > 560) return;
      map.eachLayer(layer => {
        if (!(layer instanceof L.SVGOverlay)) return;
        const bounds = [[0,0],[pane.clientHeight-12,pane.clientWidth*.85]];
        map.invalidateSize({pan:false});
        layer.setBounds(bounds);
        map.setMaxBounds(bounds).fitBounds(bounds,{animate:false});
      });
    });
    resizeSeats.observe(pane);
  });

  document.addEventListener('click', event => {
    const action = event.target.closest('[data-event-tickets], [data-event-vip], [data-event-all], .venue-view-tabs [data-view="scheme"], .btn-mobile-scheme-show');
    if (!action) return;
    const map = document.querySelector('.map');
    if (action.matches('[data-event-all], .venue-view-tabs button, .btn-mobile-scheme-show')) {
      map.classList.remove('arena-vip-only');
      return;
    }
    const vip = action.hasAttribute('data-event-vip');
    const trigger = document.querySelector('.btn-mobile-scheme-show');
    if (trigger?.offsetWidth && !document.querySelector('#schemeModal.show')) trigger.click();
    else map.scrollIntoView({behavior:'smooth',block:'center'});
    map.classList.toggle('arena-vip-only', vip);
    if (vip) {
      map.querySelector('[data-view="list"]')?.click();
      map.querySelector('.sectors')?.scrollTo(0,0);
    }
  });

  window.arenaPreview = {
    resource(file) {
      return file?.replace(/^list-(\d+)\.html$/, 'sector-$1.json');
    },
    response(file,text) {
      if (!file.startsWith('sector-') && !file.startsWith('list-')) return text;
      const plan = JSON.parse(text), tickets = ticketsFor(plan);
      return file.startsWith('list-') ? seatList(tickets) : JSON.stringify([seatSvg(plan), {tickets}]);
    }
  };
})();
