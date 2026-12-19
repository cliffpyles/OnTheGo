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
      fetch('data/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Demo': 'onthego' },
        body: JSON.stringify({ customer: 'Ada', items: shop.cart.items, note: 'Extra hot' })
      })
        .then(function (r) { done('network', 'Sent a POST; the static host answered ' + r.status + '.'); })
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
    'websocket': function () {
      if (socket && socket.readyState <= 1) {
        socket.send(JSON.stringify({ type: 'ping', at: Date.now() }));
        done('network', 'Sent another message on the open WebSocket.');
        return;
      }
      socket = new WebSocket('wss://echo.websocket.org/');
      socket.addEventListener('open', function () {
        socket.send(JSON.stringify({ type: 'hello', from: 'OnTheGo demo' }));
        socket.send('plain text works too');
        done('network', 'Opened a WebSocket and sent two messages.');
      });
      socket.addEventListener('error', function () {
        done('network', 'The echo server didn’t answer; the failed connection is in the log.');
      });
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
    'seed-idb': function () {
      if (!window.indexedDB) {
        done('storage', 'IndexedDB isn’t available here.');
        return;
      }
      openShopDb(function (db) {
        var tx = db.transaction('orders', 'readwrite');
        var orders = tx.objectStore('orders');
        var id = 'A-' + (1040 + Math.floor(Math.random() * 900));
        orders.put({ id: id, customer: 'Ada', items: shop.cart.items, total: 12, status: 'paid' });
        orders.put({ id: 'A-1001', customer: 'Grace', items: [{ sku: 'OTG-042', qty: 1 }], total: 12, status: 'shipped', placedAt: new Date() });
        tx.oncomplete = function () {
          db.close();
          renderAsyncReadouts();
          done('storage', 'Saved orders to the demo-shop database.');
        };
      });
    },
    'write-file': function () {
      if (!navigator.storage || !navigator.storage.getDirectory) {
        done('storage', 'This browser has no origin private file system.');
        return;
      }
      if (!window.FileSystemFileHandle || !FileSystemFileHandle.prototype.createWritable) {
        done('storage', 'This browser only writes these files from a worker. Files can still be viewed.');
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
          done('storage', 'Wrote a receipt to the origin private file system.');
        })
        .catch(function (err) { done('storage', 'Writing the file failed: ' + err.message); });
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
      if (worker) worker.terminate();
      worker = new Worker(URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' })), { name: 'primes' });
      worker.onmessage = function (event) {
        setText('[data-readout="answer"]', event.data.primes + ' primes below ' + event.data.below);
      };
      worker.onerror = function (event) {
        event.preventDefault();
        setText('[data-readout="worker"]', 'threw: ' + event.message);
      };
      worker.postMessage({ below: 10000 });
      setText('[data-readout="worker"]', 'running');
      done('workers', 'Started the primes worker and gave it a job.');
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
  var worker = null;
  var WORKER_SOURCE = [
    'self.onmessage = function (event) {',
    '  var below = event.data.below;',
    "  if (!(below > 1)) throw new RangeError('Need a number above 1, got ' + below);",
    "  console.log('Counting primes below', below);",
    '  var sieve = new Uint8Array(below), count = 0;',
    '  for (var i = 2; i < below; i++) {',
    '    if (sieve[i]) continue;',
    '    count++;',
    '    for (var j = i * i; j < below; j += i) sieve[j] = 1;',
    '  }',
    "  console.info('Done:', { below: below, primes: count });",
    '  postMessage({ below: below, primes: count });',
    '};'
  ].join('\n');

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
    if (action) action();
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
  if (!sessionStorage.getItem('demo:visits')) sessionStorage.setItem('demo:visits', '1');
  if (!localStorage.getItem('demo:theme')) localStorage.setItem('demo:theme', JSON.stringify({ mode: 'system', accent: '#2f5bea' }));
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
