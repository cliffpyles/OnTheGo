/*
 * The OnTheGo demo's dedicated worker. It counts primes when asked, keeps
 * its event loop busy on request (so the Workers tool can show it as busy),
 * and logs as it goes (so its console output shows on its page in Workers,
 * and in Console).
 */
var jobs = 0;

function countPrimes(below) {
  var sieve = new Uint8Array(below);
  var count = 0;
  for (var i = 2; i < below; i++) {
    if (sieve[i]) continue;
    count++;
    for (var j = i * i; j < below; j += i) sieve[j] = 1;
  }
  return count;
}

self.onmessage = function (event) {
  var job = event.data || {};
  jobs++;
  if (job.busy) {
    console.warn('Keeping busy for', job.busy, 'ms; the Workers tool should say so');
    var until = Date.now() + job.busy;
    var spins = 0;
    while (Date.now() < until) spins++;
    postMessage({ type: 'busy', ms: job.busy, spins: spins, jobs: jobs });
    return;
  }
  var below = job.below;
  if (!(below > 1)) throw new RangeError('Need a number above 1, got ' + below);
  console.log('Counting primes below', below);
  var started = Date.now();
  var primes = countPrimes(below);
  console.info('Done:', { below: below, primes: primes, ms: Date.now() - started, jobs: jobs });
  postMessage({ type: 'primes', below: below, primes: primes, jobs: jobs });
};

console.log('Primes worker ready');
