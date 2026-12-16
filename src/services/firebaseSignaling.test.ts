import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ICE_COUNT,
  MAX_PEER_LABEL_LEN,
  createSignalId,
  isValidSignalCode,
  isValidSignalId,
  parseIceCandidates,
  sanitizeIceCandidates,
  sanitizePeerLabel,
} from './firebaseSignaling';

test('signal code and peer ID validators enforce blueprint patterns', () => {
  assert.equal(isValidSignalCode('482910'), true);
  assert.equal(isValidSignalCode('000001'), true);
  assert.equal(isValidSignalCode('12345'), false);
  assert.equal(isValidSignalCode('12345a'), false);

  const monId = createSignalId('mon');
  const vwId = createSignalId('vw');
  assert.equal(isValidSignalId(monId), true);
  assert.equal(isValidSignalId(vwId), true);
  assert.notEqual(monId, vwId);
  assert.equal(isValidSignalId('ab'), false);
  assert.equal(isValidSignalId('bad/id'), false);
});

test('sanitizePeerLabel and ICE candidate helpers enforce size bounds', () => {
  assert.equal(sanitizePeerLabel('   '), 'Viewer');
  assert.equal(sanitizePeerLabel('iPhone'.repeat(30)).length, MAX_PEER_LABEL_LEN);

  const manyCandidates: RTCIceCandidateInit[] = Array.from({ length: 45 }, (_, i) => ({
    candidate: `candidate:${i} 1 udp 2122260223 192.168.1.${i} 50000 typ host`,
    sdpMid: '0',
    sdpMLineIndex: 0,
  }));
  const serialized = sanitizeIceCandidates(manyCandidates);
  assert.equal(serialized.length, MAX_ICE_COUNT);

  const parsed = parseIceCandidates([...serialized, 'invalid-json']);
  assert.equal(parsed.length, MAX_ICE_COUNT);
  assert.equal(parsed[0].sdpMid, '0');
});
