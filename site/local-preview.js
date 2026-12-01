/* Local adapter for the original page: saved read responses, no production writes. */
(() => {
  const $ = window.jQuery;
  const source = document.querySelector('link[rel=canonical]').href;
  const nativeFetch = window.fetch.bind(window);
  const products = new Map();

  function basket() {
    const items = [...products.values()];
    return { status: 'success', data: {
      FULL_PRICE: items.reduce((sum, item) => sum + item.PRICE * item.QUANTITY, 0),
      PRODUCTS: items, PROMO_CODES: []
    }};
  }

  function changeQuantity(product) {
    const props = Object.fromEntries(product.PROPS.map(p => [p.CODE, p]));
    const type = props.TYPE.VALUE;
    const id = type === 'local' ? props.ID_TICKET.VALUE : product.NAME;
    const key = type + ':' + id;
    const quantity = Number(product.QUANTITY) + (type === 'local' ? 0 : (products.get(key)?.QUANTITY || 0));
    if (quantity > 0) products.set(key, { ...product, PROPS: props, QUANTITY: quantity });
    else products.delete(key);
    return basket();
  }

  window.fetch = function (input, options) {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    if (path === '/api/controllers/basket/clear/' || path === '/api/controllers/basket/getAllProductsForBasket/') {
      if (path.endsWith('/clear/')) products.clear();
      return Promise.resolve(new Response(JSON.stringify(basket()), { headers: { 'Content-Type': 'application/json' } }));
    }
    if (path.startsWith('/api/') || path.startsWith('/ajax/')) {
      notice();
      return Promise.resolve(new Response(JSON.stringify({ status: 'error', errors: [{ message: 'Локальная копия' }] }), { headers: { 'Content-Type': 'application/json' } }));
    }
    return nativeFetch(input, options);
  };

  function notice() {
    let box = document.getElementById('local-preview-notice');
    if (!box) {
      box = document.createElement('div');
      box.id = 'local-preview-notice';
      box.setAttribute('role', 'status');
      box.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:100000;background:#fff;border:1px solid #ff7f00;border-radius:16px;padding:18px 24px;box-shadow:0 8px 32px #0002;max-width:calc(100vw - 32px);font:16px/1.5 sans-serif;color:#333';
      box.append('Это локальная копия. Оформление заказа доступно на ');
      const link = document.createElement('a');
      link.href = source;
      link.textContent = 'dombilet.ru';
      link.style.color = '#e87919';
      box.append(link, '.');
      document.body.append(box);
    }
    box.hidden = false;
    clearTimeout(notice.timer);
    notice.timer = setTimeout(() => { box.hidden = true; }, 6000);
  }

  const read = $.ajax.bind($);
  $.ajax = function (url, options) {
    const opts = typeof url === 'string' ? { ...options, url } : { ...url };
    const path = new URL(opts.url || '', location.href).pathname;
    const data = typeof opts.data === 'string'
      ? Object.fromEntries(new URLSearchParams(opts.data)) : (opts.data || {});
    const file = {
      '/ajax/sectors.php': 'sectors.json',
      '/ajax/ticket-list.php': 'list.html',
      '/ajax/sector.php': 'sector-' + Number(data.sector) + '.json',
      '/ajax/ticket-list-sector.php': 'list-' + Number(data.sector) + '.html'
    }[path];
    if (file) return read({ ...opts, url: new URL('offers/' + file, location.href).href,
      type: 'GET', method: 'GET', data: undefined, dataType: 'text',
      dataFilter(text) {
        if (path !== '/ajax/sector.php') return text;
        const sector = JSON.parse(text);
        for (const seat of sector[1].tickets) seat.selected = products.has('local:' + seat.eid);
        return JSON.stringify(sector);
      }
    });
    const deferred = $.Deferred();
    const xhr = deferred.promise({ abort() {} });
    let value;
    if (path === '/api/controllers/basket/get/') value = basket();
    else if (path === '/api/controllers/basket/addProduct/') value = changeQuantity(JSON.parse(data.data));
    else if (path === '/api/controllers/basket/groupTypeCheck/') {
      const group = products.get('group:' + data.data.NAME);
      value = {status: true, data: {quantity: group?.QUANTITY || 0}};
    }
    else if (path === '/ajax/checkCart.php') {
      const count = [...products.values()].filter(p => p.PROPS.TYPE.VALUE === 'group' && Number(p.PRICE) === Number(data.price)).reduce((n, p) => n + p.QUANTITY, 0);
      value = {success: 'true', quantity: count};
    }
    else if (path === '/ajax/vote.php') {
      value = {};
      if (data.vote) notice();
    }
    setTimeout(() => {
      if (value !== undefined) {
        opts.success?.(value, 'success', xhr);
        deferred.resolve(value, 'success', xhr);
        opts.complete?.(xhr, 'success');
      } else {
        if (/addProduct|removeProduct|clear|vote|order/i.test(path)) notice();
        opts.error?.(xhr, 'error', 'Local preview');
        deferred.reject(xhr, 'error', 'Local preview');
        opts.complete?.(xhr, 'error');
      }
    }, 0);
    return xhr;
  };

  document.addEventListener('submit', event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    notice();
  }, true);
  document.addEventListener('click', event => {
    if (window.DomBiletScheme && event.target.closest('.page__bottom-cart')) return;
    if (event.target.closest('#pay_order_button, a[href*="/cart/"], a[href*="/order/"]')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      notice();
    }
  }, true);
})();
