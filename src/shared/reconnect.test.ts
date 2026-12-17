import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AUTO_RECONNECT_ATTEMPTS,
  getReconnectDelayMs,
  isPermanentPairingRejection,
  shouldAutoReconnect,
} from './reconnect';

test('getReconnectDelayMs scales with attempt index and caps at 15s', () => {
  assert.equal(getReconnectDelayMs(0), 1000);
  assert.equal(getReconnectDelayMs(1), 2000);
  assert.equal(getReconnectDelayMs(2), 4000);
  assert.equal(getReconnectDelayMs(7), 15_000);
  assert.equal(getReconnectDelayMs(20), 15_000);
});

test('shouldAutoReconnect waits when offline and resumes when online', () => {
  const offline = shouldAutoReconnect({
    hasSession: true,
    revokedByMonitor: false,
    userDisconnected: false,
    attempt: 0,
    isOnline: false,
  });
  assert.deepEqual(offline, { action: 'wait_online', delayMs: 0 });

  const online = shouldAutoReconnect({
    hasSession: true,
    revokedByMonitor: false,
    userDisconnected: false,
    attempt: 2,
    isOnline: true,
  });
  assert.deepEqual(online, { action: 'retry_now', delayMs: 4000 });
});

test('shouldAutoReconnect stops on monitor revoke, user disconnect, permanent rejection, or max attempts', () => {
  assert.equal(
    shouldAutoReconnect({
      hasSession: true,
      revokedByMonitor: true,
      userDisconnected: false,
      attempt: 0,
      isOnline: true,
    }).action,
    'stop',
  );
  assert.equal(
    shouldAutoReconnect({
      hasSession: true,
      revokedByMonitor: false,
      userDisconnected: true,
      attempt: 0,
      isOnline: true,
    }).action,
    'stop',
  );
  assert.equal(
    shouldAutoReconnect({
      hasSession: true,
      revokedByMonitor: false,
      userDisconnected: false,
      attempt: 0,
      isOnline: true,
      permanentRejection: true,
    }).action,
    'stop',
  );
  assert.equal(
    shouldAutoReconnect({
      hasSession: true,
      revokedByMonitor: false,
      userDisconnected: false,
      attempt: MAX_AUTO_RECONNECT_ATTEMPTS,
      isOnline: true,
    }).action,
    'stop',
  );
});

test('isPermanentPairingRejection distinguishes rejections from transient drops', () => {
  assert.equal(isPermanentPairingRejection('Pairing rejected by monitor.'), true);
  assert.equal(isPermanentPairingRejection('Maximum of 4 paired companions reached.'), true);
  assert.equal(isPermanentPairingRejection('Timed out establishing peer-to-peer link'), false);
  assert.equal(isPermanentPairingRejection('Unable to reach Firebase signaling.'), false);
});
