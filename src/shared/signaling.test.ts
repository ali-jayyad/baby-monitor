import test from 'node:test';
import assert from 'node:assert/strict';
import { SignalingRegistry, normalizePairingCode, parseQrCodePayload } from './signaling';

test('parseQrCodePayload extracts 6-digit code from plain codes and URLs', () => {
  assert.equal(parseQrCodePayload('482910'), '482910');
  assert.equal(
    parseQrCodePayload('https://local-nest.run.app/?view=companion&code=193847'),
    '193847',
  );
  assert.equal(parseQrCodePayload('?view=companion&code=005512'), '005512');
  assert.equal(parseQrCodePayload('not-a-code'), null);
  assert.equal(normalizePairingCode('12-34 5678'), '123456');
});

test('SignalingRegistry maps, rotates, and cleans up monitor codes', () => {
  const reg = new SignalingRegistry();
  assert.equal(reg.registerMonitor('m1', '123456'), true);
  assert.equal(reg.resolveMonitorByCode('123456'), 'm1');

  // Rotating code replaces previous mapping
  assert.equal(reg.registerMonitor('m1', '654321'), true);
  assert.equal(reg.resolveMonitorByCode('123456'), null);
  assert.equal(reg.resolveMonitorByCode('654321'), 'm1');

  // Unregister cleans up
  reg.unregisterMonitor('m1');
  assert.equal(reg.resolveMonitorByCode('654321'), null);
  assert.equal(reg.registerMonitor('m2', 'bad'), false);
});
