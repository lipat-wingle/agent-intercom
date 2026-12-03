import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROTOCOL_VERSION, getProtocolVersionResult } from '../protocol';

test('reports voice as supported on every packaged target', () => {
  for (const [platform, arch] of [
    ['win32', 'x64'],
    ['darwin', 'x64'],
    ['darwin', 'arm64'],
    ['linux', 'x64'],
    ['linux', 'arm64'],
  ]) {
    assert.deepEqual(getProtocolVersionResult(platform!, arch!), {
      protocolVersion: PROTOCOL_VERSION,
      voiceSupported: true,
    });
  }
});

test('reports voice as unsupported on a platform without a packaged target', () => {
  for (const [platform, arch] of [
    ['win32', 'arm64'],
    ['linux', 'arm'],
    ['freebsd', 'x64'],
  ]) {
    assert.deepEqual(getProtocolVersionResult(platform!, arch!), {
      protocolVersion: PROTOCOL_VERSION,
      voiceSupported: false,
    });
  }
});

test('reports voice as unsupported in the build without a target, also on a packaged target', () => {
  assert.deepEqual(getProtocolVersionResult('linux', 'x64', true), {
    protocolVersion: PROTOCOL_VERSION,
    voiceSupported: false,
  });
});
