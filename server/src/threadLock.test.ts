import assert from 'node:assert/strict';
import test from 'node:test';
import { extractThreadId, isAuthOrCheckpointUrl, isLockedThreadUrl } from './threadLock.js';

test('extractThreadId parses Messenger and Facebook thread URLs', () => {
  assert.equal(extractThreadId('https://www.messenger.com/t/1000123456789'), '1000123456789');
  assert.equal(extractThreadId('https://messenger.com/e2ee/t/987654321/'), '987654321');
  assert.equal(
    extractThreadId('https://www.facebook.com/messages/t/555666777?notif_id=1'),
    '555666777'
  );
  assert.equal(
    extractThreadId('https://www.facebook.com/messages/e2ee/t/1122334455'),
    '1122334455'
  );
});

test('extractThreadId rejects non-thread or non-Messenger URLs', () => {
  assert.equal(extractThreadId('https://www.messenger.com/'), null);
  assert.equal(extractThreadId('https://www.google.com/t/12345'), null);
  assert.equal(extractThreadId('not-a-url'), null);
});

test('isLockedThreadUrl strictly matches only the locked thread ID', () => {
  assert.equal(
    isLockedThreadUrl('https://www.messenger.com/t/1000123456789', '1000123456789'),
    true
  );
  assert.equal(
    isLockedThreadUrl('https://www.facebook.com/messages/t/1000123456789', '1000123456789'),
    true
  );
  assert.equal(
    isLockedThreadUrl('https://www.messenger.com/t/9999999999999', '1000123456789'),
    false
  );
  assert.equal(isLockedThreadUrl('https://www.messenger.com/t/1000123456789', null), false);
});

test('isAuthOrCheckpointUrl detects login and checkpoint routes', () => {
  assert.equal(isAuthOrCheckpointUrl('https://www.facebook.com/login/?next=...'), true);
  assert.equal(isAuthOrCheckpointUrl('https://www.messenger.com/login/'), true);
  assert.equal(isAuthOrCheckpointUrl('https://www.facebook.com/checkpoint/123'), true);
  assert.equal(isAuthOrCheckpointUrl('https://www.messenger.com/t/1000123456789'), false);
});
