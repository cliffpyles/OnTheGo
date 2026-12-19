/*
 * The OnTheGo demo's service worker. It answers a small fake API, so the
 * Network tool has more to show than static files, and it talks back to the
 * page, so the Workers tool has messages to show:
 *
 *   POST api/orders   201 with the order it was sent, plus an id
 *   GET  api/slow     waits, then streams its body in chunks
 *   GET  api/events   an EventSource stream of price updates
 *
 * Everything else goes to the network as usual. Messages from the page get
 * an answer with what this worker has cached.
 */
var VERSION = 'demo-v1';
var BASE = new URL('./', self.location).pathname;

self.addEventListener('install', function (event) {
  self.skipWaiting();
  event.waitUntil(caches.open(VERSION).then(function (cache) {
    return cache.addAll(['data/menu.json']).catch(function () {});
  }));
});

self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) { return key !== VERSION; }).map(function (key) { return caches.delete(key); }));
  }).then(function () {
    return self.clients.claim();
  }));
});

function json(body, status) {
  return new Response(JSON.stringify(body, null, 2), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json', 'X-Served-By': 'demo service worker', 'Cache-Control': 'no-store' }
  });
}

function wait(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

/** A body that arrives in pieces over time, so the timeline shows waiting and then downloading. */
function slowBody(chunks, every) {
  var encoder = new TextEncoder();
  var sent = 0;
  return new ReadableStream({
    pull: function (controller) {
      if (sent >= chunks) {
        controller.close();
        return undefined;
      }
      return wait(every).then(function () {
        controller.enqueue(encoder.encode(JSON.stringify({ chunk: ++sent, of: chunks, padding: 'x'.repeat(2000) }) + '\n'));
      });
    }
  });
}

/** Server-sent events: a price tick each second, a status event now and then, then the stream ends. */
function eventStream() {
  var encoder = new TextEncoder();
  var tick = 0;
  var price = 12;
  return new ReadableStream({
    start: function (controller) {
      // Wait a minute before reconnecting once the stream ends.
      controller.enqueue(encoder.encode('retry: 60000\n\n'));
    },
    pull: function (controller) {
      if (tick >= 30) {
        controller.close();
        return undefined;
      }
      return wait(1000).then(function () {
        tick++;
        price = Math.max(1, Math.round((price + (Math.random() - 0.5)) * 100) / 100);
        var text = 'id: ' + tick + '\nevent: price\ndata: ' + JSON.stringify({ sku: 'OTG-042', price: price, at: new Date().toISOString() }) + '\n\n';
        if (tick % 5 === 0) text += 'data: ' + JSON.stringify({ status: 'still streaming', tick: tick }) + '\n\n';
        controller.enqueue(encoder.encode(text));
      });
    }
  });
}

self.addEventListener('fetch', function (event) {
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf(BASE) !== 0) return;
  var path = url.pathname.slice(BASE.length);

  if (path === 'api/orders' && event.request.method === 'POST') {
    event.respondWith(event.request.json().catch(function () { return {}; }).then(function (order) {
      return json({ id: 'A-' + (1000 + Math.floor(Math.random() * 9000)), status: 'received', order: order, receivedAt: new Date().toISOString() }, 201);
    }));
  } else if (path === 'api/orders') {
    event.respondWith(json({ error: 'Use POST to place an order.' }, 405));
  } else if (path === 'api/slow') {
    var delay = Math.min(Number(url.searchParams.get('ms')) || 1500, 10000);
    event.respondWith(wait(delay).then(function () {
      return new Response(slowBody(6, 250), { headers: { 'Content-Type': 'application/x-ndjson', 'X-Served-By': 'demo service worker' } });
    }));
  } else if (path === 'api/events') {
    event.respondWith(new Response(eventStream(), {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Served-By': 'demo service worker' }
    }));
  }
});

self.addEventListener('message', function (event) {
  caches.open(VERSION).then(function (cache) { return cache.keys(); }).then(function (keys) {
    return self.clients.matchAll().then(function (clients) {
      var answer = {
        type: 'pong',
        version: VERSION,
        youSent: event.data,
        cached: keys.map(function (request) { return new URL(request.url).pathname.slice(BASE.length); }),
        clients: clients.length
      };
      if (event.source) event.source.postMessage(answer);
    });
  });
});
