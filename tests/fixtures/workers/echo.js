// A classic worker for the worker capture tests. It loads a helper with a relative URL.
importScripts('./helper.js');
self.onmessage = function (event) {
  var data = event.data;
  if (data === 'boom') throw new Error('boom from worker');
  if (data === 'log') {
    console.log('from worker', { n: 1 });
    console.warn('careful');
    console.info('note');
    console.debug('detail');
    console.log(function named() {});
    return;
  }
  if (data === 'close') {
    self.close();
    return;
  }
  if (data === 'spin') {
    var until = Date.now() + 600;
    while (Date.now() < until) { /* keep the event loop busy */ }
    postMessage('spun');
    return;
  }
  if (data === 'reject') {
    Promise.reject(new Error('rejected in worker'));
    return;
  }
  if (data === 'helper') {
    postMessage(self.helperLoaded === true);
    return;
  }
  if (data === 'fetch') {
    fetch('./helper.js').then(function (r) { postMessage('fetch ' + r.status); });
    return;
  }
  if (data === 'xhr') {
    var xhr = new XMLHttpRequest();
    xhr.open('GET', './helper.js');
    xhr.onload = function () { postMessage('xhr ' + xhr.status); };
    xhr.send();
    return;
  }
  postMessage({ echo: data });
};
