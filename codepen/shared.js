/*
 * The OnTheGo demo's shared worker. Every tab of the demo connects to the
 * same one, so it can count connections. Each one gets the count, and every
 * tab hears when another one joins.
 */
var ports = [];
var joined = 0;

function broadcast(message) {
  ports.forEach(function (port) { port.postMessage(message); });
}

self.onconnect = function (event) {
  var port = event.ports[0];
  ports.push(port);
  joined++;
  port.onmessage = function (message) {
    if (message.data && message.data.type === 'hello') {
      broadcast({ type: 'tabs', connections: ports.length, joinedSoFar: joined, from: message.data.page });
    } else {
      port.postMessage({ type: 'echo', data: message.data, at: new Date().toISOString() });
    }
  };
  port.start();
};
