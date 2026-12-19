// A shared worker for the worker capture tests.
self.onconnect = function (event) {
  var port = event.ports[0];
  port.onmessage = function (message) { port.postMessage('shared:' + message.data); };
};
