/*
 * OnTheGo demo. Everything here is ordinary page code: OnTheGo records it
 * from the moment the page starts, whether or not the panel is open yet.
 */
(function () {
  'use strict';

  var otg = window.OnTheGo || null;
  var params = new URLSearchParams(location.search);
  var toolsRequested = params.has('otg.tools');
  var toolsOn = Boolean(otg);

  // ---------------------------------------------------------------------------
  // Links that turn the tools on and off
  // ---------------------------------------------------------------------------

  /** This page's URL with the tools on (optionally opening one), keeping the page's own parameters. */
  function toolsUrl(open) {
    var own = new URLSearchParams(location.search);
    own.delete('otg.tools');
    own.delete('otg.open');
    var query = own.toString();
    query += (query ? '&' : '') + 'otg.tools' + (open ? '&otg.open=' + encodeURIComponent(open) : '');
    return location.pathname + '?' + query + location.hash;
  }

  /** This page's URL without any OnTheGo parameters. */
  function plainUrl() {
    var own = new URLSearchParams(location.search);
    Array.from(own.keys()).forEach(function (key) {
      if (key.indexOf('otg.') === 0) own.delete(key);
    });
    var query = own.toString();
    return location.pathname + (query ? '?' + query : '') + location.hash;
  }

  function hasTool(id) {
    return Boolean(otg && otg.tools().some(function (tool) { return tool.id === id; }));
  }

  /** Opens the panel on a tool when it's loaded; otherwise returns false so the link reloads with it. */
  function openTool(id) {
    if (!otg || !otg.ui || (id && !hasTool(id))) return false;
    otg.ui.open(id || undefined);
    return true;
  }

  document.querySelectorAll('[data-tools-link]').forEach(function (link) {
    link.href = toolsUrl(link.getAttribute('data-open'));
    link.addEventListener('click', function (event) {
      if (openTool(link.getAttribute('data-open'))) event.preventDefault();
    });
  });
  document.querySelectorAll('[data-tools-off-link]').forEach(function (link) {
    link.href = plainUrl();
  });
  document.querySelectorAll('[data-open-panel]').forEach(function (button) {
    button.addEventListener('click', function () {
      if (!openTool()) toast('The panel is still loading. Try again in a moment.');
    });
  });

  document.body.classList.toggle('tools-on', toolsOn);
  document.querySelectorAll('[data-when]').forEach(function (el) {
    el.hidden = el.getAttribute('data-when') !== (toolsOn ? 'on' : 'off');
  });
  setText('[data-status]', toolsOn ? 'Tools are on' : 'Tools are off');

  // The script tag that loaded OnTheGo, for the snippet and the version.
  var bootstrap = document.querySelector('script[src*="bootstrap.js"]');
  var src = bootstrap ? bootstrap.src : '';
  var tag = (src.match(/@(v\d+\.\d+\.\d+)/) || [])[1] || '';
  setText('[data-snippet]', '<script src="' + src.split('?')[0] + '"></script>');
  setText('[data-version]', otg ? 'v' + otg.version : tag);

  if (toolsRequested && !toolsOn) {
    toast('OnTheGo didn’t load. Check the network, then reload.');
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function setText(selector, text) {
    document.querySelectorAll(selector).forEach(function (el) { el.textContent = text; });
  }

  var toastEl = document.querySelector('.toast');
  var toastTimer = null;

  /** Shows a short message; with a tool id, adds a link that opens that tool. */
  function toast(message, tool) {
    toastEl.textContent = message + ' ';
    if (tool) {
      var link = document.createElement('a');
      link.href = toolsUrl(tool);
      link.textContent = toolsOn ? 'Show me' : 'Open the tools';
      link.addEventListener('click', function (event) {
        if (openTool(tool)) event.preventDefault();
      });
      toastEl.appendChild(link);
    }
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4000);
  }

  function done(tool, what) {
    toast(what, tool);
  }

  function readJson(key, fallback) {
    try {
      var value = localStorage.getItem(key);
      return value ? JSON.parse(value) : fallback;
    } catch (err) {
      return fallback;
    }
  }

  function cookie(name) {
    var match = document.cookie.split('; ').filter(function (c) { return c.indexOf(name + '=') === 0; })[0];
    return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
  }

  // ---------------------------------------------------------------------------
  // A small "shop" for the console prompt to poke at
  // ---------------------------------------------------------------------------

  function Order(id, items) {
    this.id = id;
    this.items = items;
    this.placedAt = new Date();
  }
  Object.defineProperty(Order.prototype, 'total', {
    get: function () {
      return this.items.reduce(function (sum, item) { return sum + item.price * item.qty; }, 0);
    }
  });

  var shop = {
    menu: [],
    user: null,
    get cart() { return readJson('demo:cart', { items: [] }); },
    checkout: function (payment) {
      // Reads a property of null when there's no payment method: a realistic bug.
      return payment.method.toUpperCase();
    }
  };
  window.shop = shop;

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  var colors = ['#e4572e', '#2f5bea', '#1f8a4c', '#8e44ad', '#d4a017'];
  var colorIndex = 0;

  var actions = {
    'log-objects': function () {
      console.log('Signed-in user:', shop.user || { name: 'Ada', roles: ['admin', 'dev'] });
      console.log('An order:', new Order('A-1042', [{ sku: 'OTG-042', price: 12, qty: 2 }]));
      console.log('Collections:', new Map([['latte', 4.5], ['mocha', 5]]), new Set(['oat', 'soy']), [3, 1, 4, 1, 5, 9, 2, 6]);
      console.log('Other types:', new Date(), /otg\.[a-z]+/g, null, undefined, 42n, function checkout(payment) {});
      done('console', 'Logged objects. Tap ▸ to expand them.');
    },
    'log-table': function () {
      console.table(shop.menu.length ? shop.menu : [{ name: 'Latte', price: 4.5 }, { name: 'Mocha', price: 5 }]);
      done('console', 'Logged the menu as a table.');
    },
    'log-group': function () {
      console.group('Checkout');
      console.log('Validating cart', shop.cart);
      console.groupCollapsed('Payment details');
      console.log('Provider: demo-pay');
      console.log('3-D Secure: skipped');
      console.groupEnd();
      console.info('Order ready to place');
      console.groupEnd();
      done('console', 'Logged a group with a collapsed child.');
    },
    'log-timer': function () {
      console.time('render menu');
      console.count('menu renders');
      setTimeout(function () {
        console.timeEnd('render menu');
        done('console', 'Timed a task with console.time.');
      }, 120 + Math.round(Math.random() * 80));
    },
    'log-levels': function () {
      console.debug('Debug: cache warm');
      console.info('Info: 3 items in stock');
      console.warn('Warning: price list is 2 days old');
      console.error('Error: could not reach the loyalty service');
      console.assert(shop.menu.length > 100, 'expected more than 100 menu items, got %d', shop.menu.length);
      done('console', 'Logged every level.');
    },
    'log-styled': function () {
      console.log('%cOnTheGo%c styled with %c%%c',
        'color:#fff;background:#2f5bea;padding:2px 6px;border-radius:4px;font-weight:bold', '',
        'font-family:monospace;color:#e4572e');
      console.log('%s ordered %d items for $%f', 'Ada', 3, 13.5);
      done('console', 'Logged styled and formatted text.');
    },
    'throw': function () {
      setTimeout(function () { shop.checkout(null); });
      done('console', 'Threw an uncaught TypeError.');
    },
    'reject': function () {
      Promise.reject(new Error('Payment service unavailable'));
      done('console', 'Left a promise rejection unhandled.');
    },
    'reload': function () {
      console.log('Reloading at', new Date().toLocaleTimeString());
      location.reload();
    },

    'log-element': function () {
      console.log(document.getElementById('product'));
      done('console', 'Logged the card element.');
    },
    'restyle': function () {
      colorIndex = (colorIndex + 1) % colors.length;
      document.getElementById('product').style.setProperty('--accent', colors[colorIndex]);
      done('elements', 'Changed --accent in the card’s inline style.');
    },

    'get-json': function () {
      fetch('data/menu.json', { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function () { done('network', 'Fetched data/menu.json.'); })
        .catch(function () { done('network', 'The request failed.'); });
    },
    'get-xhr': function () {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', 'data/user.json?via=xhr');
      xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
      xhr.onloadend = function () { done('network', 'Loaded data/user.json with XHR (' + xhr.status + ').'); };
      xhr.send();
    },
    'post-json': function () {
      fetch('api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Demo': 'onthego' },
        body: JSON.stringify({ customer: 'Ada', items: shop.cart.items, note: 'Extra hot' })
      })
        .then(function (r) {
          done('network', r.status === 201 ? 'Placed an order; the service worker answered 201.' : 'Sent a POST; the host answered ' + r.status + ' (the service worker isn’t running yet).');
        })
        .catch(function () { done('network', 'Sent a POST; it failed.'); });
    },
    'not-found': function () {
      fetch('data/missing.json').then(function (r) { done('network', 'Requested a missing file (' + r.status + ').'); });
    },
    'offline': function () {
      fetch('https://127.0.0.1:1/unreachable').catch(function () { done('network', 'Made a request that can’t connect.'); });
    },
    'slow': function () {
      var controller = new AbortController();
      fetch('data/menu.json?abort=1', { signal: controller.signal }).catch(function () {});
      controller.abort();
      done('network', 'Started a request and aborted it.');
    },
    'slow-api': function () {
      var started = Date.now();
      fetch('api/slow?ms=1500')
        .then(function (r) { return r.text().then(function (text) { return [r.status, text.length]; }); })
        .then(function (result) {
          done('network', 'A slow response: ' + result[0] + ', ' + result[1] + ' characters after ' + (Date.now() - started) + ' ms. See it on the timeline.');
        })
        .catch(function () { done('network', 'The slow request failed.'); });
    },
    'events': function () {
      openEventStream(true);
    },
    'websocket': function () {
      if (socket && socket.readyState <= 1) {
        socket.send(JSON.stringify({ type: 'ping', at: Date.now() }));
        done('network', 'Sent another message on the open WebSocket.');
        return;
      }
      openSocket(true);
    },

    'add-to-cart': function () {
      var cart = shop.cart;
      var line = cart.items.filter(function (item) { return item.sku === 'OTG-042'; })[0];
      if (line) line.qty += 1;
      else cart.items.push({ sku: 'OTG-042', name: 'Pocket Inspector', price: 12, qty: 1 });
      cart.updatedAt = new Date().toISOString();
      localStorage.setItem('demo:cart', JSON.stringify(cart));
      console.log('Added to cart', cart);
      renderReadouts();
      done('storage', 'Saved the cart to local storage.');
    },
    'visit': function () {
      sessionStorage.setItem('demo:visits', String(Number(sessionStorage.getItem('demo:visits') || 0) + 1));
      renderReadouts();
      done('storage', 'Counted a visit in session storage.');
    },
    'consent': function () {
      var next = cookie('demo_consent') === 'yes' ? 'no' : 'yes';
      document.cookie = 'demo_consent=' + next + '; path=/; max-age=31536000; samesite=lax';
      renderReadouts();
      done('storage', 'Set the demo_consent cookie to "' + next + '".');
    },
    'seed-idb': function (quiet) {
      if (!window.indexedDB) {
        if (!quiet) done('storage', 'IndexedDB isn’t available here.');
        return;
      }
      openShopDb(function (db) {
        var tx = db.transaction(['orders', 'settings'], 'readwrite');
        var orders = tx.objectStore('orders');
        var id = 'A-' + (1040 + Math.floor(Math.random() * 900));
        orders.put({ id: id, customer: 'Ada', items: shop.cart.items, total: 12, status: 'paid' });
        orders.put({ id: 'A-1001', customer: 'Grace', items: [{ sku: 'OTG-042', qty: 1 }], total: 12, status: 'shipped', placedAt: new Date() });
        tx.objectStore('settings').put({ currency: 'USD', taxRate: 0.08 }, 'shop');
        tx.oncomplete = function () {
          db.close();
          renderAsyncReadouts();
          if (!quiet) done('storage', 'Saved orders to the demo-shop database.');
        };
      });
    },
    'write-file': function (quiet) {
      if (!navigator.storage || !navigator.storage.getDirectory) {
        if (!quiet) done('storage', 'This browser has no origin private file system.');
        return;
      }
      if (!window.FileSystemFileHandle || !FileSystemFileHandle.prototype.createWritable) {
        if (!quiet) done('storage', 'This browser only writes these files from a worker. Files can still be viewed.');
        return;
      }
      navigator.storage.getDirectory()
        .then(function (root) { return root.getDirectoryHandle('receipts', { create: true }); })
        .then(function (dir) { return dir.getFileHandle('receipt-' + Date.now() + '.json', { create: true }); })
        .then(function (handle) { return handle.createWritable(); })
        .then(function (writable) {
          return writable.write(JSON.stringify({ customer: 'Ada', cart: shop.cart, printedAt: new Date() }, null, 2))
            .then(function () { return writable.close(); });
        })
        .then(function () {
          renderAsyncReadouts();
          if (!quiet) done('storage', 'Wrote a receipt to the origin private file system.');
        })
        .catch(function (err) {
          if (!quiet) done('storage', 'Writing the file failed: ' + err.message);
        });
    },
    'reset-storage': function () {
      localStorage.removeItem('demo:cart');
      localStorage.removeItem('demo:theme');
      sessionStorage.removeItem('demo:visits');
      document.cookie = 'demo_consent=; path=/; max-age=0';
      if (window.indexedDB) indexedDB.deleteDatabase('demo-shop');
      if (navigator.storage && navigator.storage.getDirectory) {
        navigator.storage.getDirectory()
          .then(function (root) { return root.removeEntry('receipts', { recursive: true }); })
          .catch(function () {})
          .then(renderAsyncReadouts);
      }
      renderReadouts();
      done('storage', 'Removed the demo data.');
    },

    'worker-start': function () {
      startWorker();
      done('workers', 'Started the primes worker and gave it a job.');
    },
    'worker-busy': function () {
      if (!worker) startWorker();
      worker.postMessage({ busy: 3000 });
      setText('[data-readout="worker"]', 'busy for 3 s');
      done('workers', 'Kept the worker busy for 3 seconds. Its page in Workers says so.');
    },
    'shared-hello': function () {
      if (!shared) startShared();
      shared.port.postMessage({ note: 'hi from a tab', at: Date.now() });
      done('workers', 'Sent the shared worker a message.');
    },
    'sw-message': function () {
      var target = navigator.serviceWorker && navigator.serviceWorker.controller;
      if (!target) {
        done('workers', 'The service worker isn’t controlling this page yet. Reload, then try again.');
        return;
      }
      target.postMessage({ type: 'ping', at: new Date().toISOString() });
      done('workers', 'Sent the service worker a message; its answer is on its page in Workers.');
    },
    'worker-job': function () {
      if (!worker) actions['worker-start']();
      else worker.postMessage({ below: 1000 * (5 + Math.floor(Math.random() * 95)) });
      done('workers', 'Sent the worker a job.');
    },
    'worker-throw': function () {
      if (!worker) actions['worker-start']();
      worker.postMessage({ below: -1 });
      done('workers', 'Asked the worker for something it can’t do.');
    },
    'worker-stop': function () {
      if (worker) worker.terminate();
      worker = null;
      setText('[data-readout="worker"]', 'stopped');
      done('workers', 'Terminated the worker.');
    }
  };

  var socket = null;
  var socketPings = 0;
  var worker = null;
  var shared = null;
  var stream = null;

  function startWorker() {
    if (worker) worker.terminate();
    worker = new Worker('primes.js', { name: 'primes' });
    worker.onmessage = function (event) {
      var data = event.data;
      if (data.type === 'primes') setText('[data-readout="answer"]', data.primes + ' primes below ' + data.below);
      setText('[data-readout="worker"]', 'running · ' + data.jobs + (data.jobs === 1 ? ' job' : ' jobs') + ' done');
    };
    worker.onerror = function (event) {
      event.preventDefault();
      setText('[data-readout="worker"]', 'threw: ' + event.message);
    };
    worker.postMessage({ below: 10000 });
    setText('[data-readout="worker"]', 'running');
  }

  function startShared() {
    if (!window.SharedWorker) {
      setText('[data-readout="shared"]', 'not supported here');
      return;
    }
    try {
      shared = new SharedWorker('shared.js', { name: 'tab-counter' });
    } catch (err) {
      setText('[data-readout="shared"]', 'couldn’t start');
      return;
    }
    shared.port.onmessage = function (event) {
      if (event.data.type === 'tabs') setText('[data-readout="shared"]', event.data.connections + (event.data.connections === 1 ? ' connection' : ' connections'));
    };
    shared.port.postMessage({ type: 'hello', page: document.title });
  }

  /** The service worker serves the demo's fake API (api/…) and answers messages. */
  function startServiceWorker() {
    var container = navigator.serviceWorker;
    if (!container || !window.isSecureContext) {
      setText('[data-readout="sw"]', 'not available here');
      return;
    }
    container.addEventListener('message', function (event) {
      if (event.data && event.data.type === 'pong') {
        setText('[data-readout="sw"]', 'active · caches ' + event.data.cached.length + (event.data.cached.length === 1 ? ' file' : ' files'));
        console.log('The service worker answered:', event.data);
      }
    });
    container.addEventListener('controllerchange', function () {
      setText('[data-readout="sw"]', 'active · controls this page');
      openEventStream(false);
    });
    container.register('sw.js').then(function (registration) {
      var worker = registration.installing || registration.waiting || registration.active;
      console.info('Service worker registered for', registration.scope, worker ? '(' + worker.state + ')' : '');
      if (container.controller) {
        setText('[data-readout="sw"]', 'active · controls this page');
        openEventStream(false);
      } else {
        setText('[data-readout="sw"]', worker ? worker.state : 'registered');
      }
    }).catch(function (err) {
      setText('[data-readout="sw"]', 'couldn’t register');
      console.warn('The service worker couldn’t be registered, so the api/ requests will fail:', err.message);
    });
  }

  /** Price updates over EventSource, served by the service worker. */
  function openEventStream(tell) {
    if (!window.EventSource) return;
    if (stream && stream.readyState !== 2) stream.close();
    stream = new EventSource('api/events');
    stream.addEventListener('price', function (event) {
      var data = JSON.parse(event.data);
      setText('[data-readout="price"]', '$' + data.price.toFixed(2) + ' (update ' + event.lastEventId + ')');
    });
    stream.addEventListener('error', function () {
      if (stream.readyState === 2) setText('[data-readout="price"]', 'stream closed');
    });
    if (tell) done('network', 'Opened the price stream; its events are under WS.');
  }

  /** A WebSocket to a public echo server, pinged a few times so there are messages both ways. */
  function openSocket(tell) {
    socket = new WebSocket('wss://echo.websocket.org/');
    socketPings = 0;
    socket.addEventListener('open', function () {
      socket.send(JSON.stringify({ type: 'hello', from: 'OnTheGo demo' }));
      socket.send('plain text works too');
      if (tell) done('network', 'Opened a WebSocket and sent two messages.');
      var timer = setInterval(function () {
        if (!socket || socket.readyState !== 1 || ++socketPings > 5) {
          clearInterval(timer);
          return;
        }
        socket.send(JSON.stringify({ type: 'ping', n: socketPings, at: Date.now() }));
      }, 4000);
    });
    socket.addEventListener('error', function () {
      if (tell) done('network', 'The echo server didn’t answer; the failed connection is in the log.');
    });
  }

  /** <otg-rating value="4.5">: stars drawn inside an open shadow root, for the Elements tree. */
  function defineRating() {
    if (!window.customElements || customElements.get('otg-rating')) return;
    customElements.define('otg-rating', class extends HTMLElement {
      connectedCallback() {
        if (this.shadowRoot) return;
        var value = Number(this.getAttribute('value')) || 0;
        var root = this.attachShadow({ mode: 'open' });
        var style = document.createElement('style');
        style.textContent = ':host { display: inline-flex; gap: 1px; color: var(--accent, #e4572e); } ' +
          '.star { font-size: 14px; } .star.off { opacity: .3; } .half { position: relative; }';
        root.appendChild(style);
        for (var i = 1; i <= 5; i++) {
          var star = document.createElement('span');
          star.className = 'star' + (value >= i ? '' : value >= i - 0.5 ? ' half' : ' off');
          star.textContent = value >= i - 0.5 ? '★' : '☆';
          root.appendChild(star);
        }
      }
    });
  }

  function openShopDb(then) {
    var request = indexedDB.open('demo-shop', 1);
    request.onupgradeneeded = function () {
      var orders = request.result.createObjectStore('orders', { keyPath: 'id' });
      orders.createIndex('byCustomer', 'customer');
      request.result.createObjectStore('settings');
    };
    request.onsuccess = function () { then(request.result); };
  }

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-run]');
    if (!button) return;
    var action = actions[button.getAttribute('data-run')];
    if (action) action(false);
  });

  // ---------------------------------------------------------------------------
  // Readouts that follow storage and the viewport
  // ---------------------------------------------------------------------------

  function renderReadouts() {
    var cart = shop.cart;
    var count = cart.items.reduce(function (sum, item) { return sum + item.qty; }, 0);
    setText('[data-readout="cart"]', count ? count + (count === 1 ? ' item' : ' items') : 'empty');
    setText('[data-readout="visits"]', sessionStorage.getItem('demo:visits') || '0');
    setText('[data-readout="consent"]', cookie('demo_consent') || 'not set');
  }

  var dark = window.matchMedia('(prefers-color-scheme: dark)');
  function renderLive() {
    setText('[data-live="viewport"]', window.innerWidth + ' × ' + window.innerHeight);
    setText('[data-live="dpr"]', String(window.devicePixelRatio));
    setText('[data-live="scheme"]', dark.matches ? 'dark' : 'light');
  }

  /** Counts orders and receipt files without creating the database or folder. */
  function renderAsyncReadouts() {
    if (window.indexedDB && indexedDB.databases) {
      indexedDB.databases().then(function (dbs) {
        if (!dbs.some(function (db) { return db.name === 'demo-shop'; })) {
          setText('[data-readout="orders"]', 'none');
          return;
        }
        openShopDb(function (db) {
          var count = db.transaction('orders').objectStore('orders').count();
          count.onsuccess = function () {
            setText('[data-readout="orders"]', count.result + (count.result === 1 ? ' order' : ' orders'));
            db.close();
          };
        });
      });
    }
    if (navigator.storage && navigator.storage.getDirectory) {
      navigator.storage.getDirectory()
        .then(function (root) { return root.getDirectoryHandle('receipts'); })
        .then(function (dir) {
          var names = [];
          var it = dir.keys();
          function next() {
            return it.next().then(function (step) {
              if (step.done) return names;
              names.push(step.value);
              return next();
            });
          }
          return next();
        })
        .then(function (names) { setText('[data-readout="files"]', names.length + (names.length === 1 ? ' file' : ' files')); })
        .catch(function () { setText('[data-readout="files"]', 'none'); });
    }
  }

  // The Storage tool can change values at any time; follow it.
  setInterval(renderReadouts, 1000);
  setInterval(renderAsyncReadouts, 3000);
  window.addEventListener('storage', renderReadouts);
  window.addEventListener('resize', renderLive);
  if (dark.addEventListener) dark.addEventListener('change', renderLive);

  // ---------------------------------------------------------------------------
  // What the page does as it loads: all of it lands in the tools
  // ---------------------------------------------------------------------------

  console.log('Demo page started', { tools: toolsOn ? otg.tools().map(function (t) { return t.id; }) : 'off', at: new Date() });
  console.debug('Feature flags', { newCheckout: true, loyalty: false, experiments: ['menu-v2'] });
  console.warn('This Pen has no server: the api/ requests are answered by its service worker.');
  sessionStorage.setItem('demo:visits', String(Number(sessionStorage.getItem('demo:visits') || 0) + 1));
  sessionStorage.setItem('demo:lastPage', JSON.stringify({ url: location.pathname, at: new Date().toISOString() }));
  if (!localStorage.getItem('demo:theme')) localStorage.setItem('demo:theme', JSON.stringify({ mode: 'system', accent: '#2f5bea' }));
  if (!localStorage.getItem('demo:cart')) {
    localStorage.setItem('demo:cart', JSON.stringify({ items: [{ sku: 'OTG-042', name: 'Pocket Inspector', price: 12, qty: 1 }], updatedAt: new Date().toISOString() }));
  }
  if (!cookie('demo_consent')) document.cookie = 'demo_consent=yes; path=/; max-age=31536000; samesite=lax';
  document.cookie = 'demo_last_visit=' + encodeURIComponent(new Date().toISOString()) + '; path=/; max-age=86400; samesite=lax';

  // Seed IndexedDB and the private file system the first time, so Storage has something to open.
  if (window.indexedDB && indexedDB.databases) {
    indexedDB.databases().then(function (dbs) {
      if (!dbs.some(function (db) { return db.name === 'demo-shop'; })) actions['seed-idb'](true);
    });
  }
  if (navigator.storage && navigator.storage.getDirectory) {
    navigator.storage.getDirectory()
      .then(function (root) { return root.getDirectoryHandle('receipts'); })
      .catch(function () { actions['write-file'](true); });
  }

  startServiceWorker();
  startWorker();
  startShared();
  if (window.WebSocket) openSocket(false);
  defineRating();
  renderReadouts();
  renderAsyncReadouts();
  renderLive();

  var list = document.querySelector('[data-menu]');
  var source = document.querySelector('[data-menu-source]');
  var fallback = [{ name: 'Latte', price: 4.5 }, { name: 'Cortado', price: 4 }, { name: 'Mocha', price: 5 }];

  function renderMenu(items, note) {
    shop.menu = items;
    list.replaceChildren.apply(list, items.map(function (item) {
      var li = document.createElement('li');
      var name = document.createElement('span');
      var price = document.createElement('span');
      name.textContent = item.name;
      price.textContent = '$' + item.price.toFixed(2);
      li.append(name, price);
      return li;
    }));
    source.textContent = note;
  }

  fetch('data/menu.json')
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      renderMenu(data.items, 'from data/menu.json');
      console.info('Menu loaded', data);
    })
    .catch(function (err) {
      renderMenu(fallback, 'built in (data/menu.json didn’t load)');
      console.warn('Using the built-in menu:', err.message);
    });

  var who = new XMLHttpRequest();
  who.open('GET', 'data/user.json');
  who.onload = function () {
    try {
      shop.user = JSON.parse(who.responseText);
    } catch (err) {
      shop.user = null;
    }
  };
  who.send();
})();
