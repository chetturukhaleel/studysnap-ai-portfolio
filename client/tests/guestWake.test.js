import test from 'node:test';
import assert from 'node:assert/strict';
import { wakeGuestBackend } from '../src/api/guestWake.js';

test('wake sends one credential-free opaque request without using its result', async () => {
  const original = globalThis.fetch;
  const requests = [];
  try {
    globalThis.fetch = async (url, options) => { requests.push({url, options}); return {type:'opaque'}; };
    wakeGuestBackend(); wakeGuestBackend();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, 'https://studysnap-public-guest-api.onrender.com/health');
    assert.equal(requests[0].options.mode, 'no-cors');
    assert.equal(requests[0].options.credentials, 'omit');
    assert.equal(requests[0].options.method, 'GET');
    assert.ok(requests[0].options.signal instanceof AbortSignal);
  } finally { globalThis.fetch = original; }
});
