// A module worker for the worker capture tests.
import { double } from './lib.js';
self.onmessage = (event) => {
  console.log('module says', double(event.data));
  postMessage(double(event.data));
};
