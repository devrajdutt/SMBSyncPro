import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTailscaleAddress,
  resolveTailscalePolicy,
  shouldDisconnectTailscaleAfterSync,
} from './tailscale';

test('isTailscaleAddress accurately identifies 100.64.0.0/10, fd7a ULA, and .ts.net hosts', () => {
  assert.equal(isTailscaleAddress('100.104.145.50'), true);
  assert.equal(isTailscaleAddress('100.64.0.1'), true);
  assert.equal(isTailscaleAddress('100.127.255.254'), true);
  assert.equal(isTailscaleAddress('my-nas.tail1234.ts.net'), true);
  assert.equal(isTailscaleAddress('fd7a:115c:a1e0::1'), true);

  assert.equal(isTailscaleAddress('100.63.255.1'), false);
  assert.equal(isTailscaleAddress('100.128.0.1'), false);
  assert.equal(isTailscaleAddress('192.168.1.150'), false);
  assert.equal(isTailscaleAddress(''), false);
});

test('resolveTailscalePolicy inherits global settings or applies per-job overrides cleanly', () => {
  const inherited = resolveTailscalePolicy(
    {
      autoConnectTailscale: true,
      autoDisconnectTailscale: true,
      tailscaleDisconnectOnlyIfStartedByApp: true,
    },
    'inherit'
  );
  assert.deepEqual(inherited, {
    connectBeforeSync: true,
    disconnectAfterSync: true,
    onlyDisconnectIfStartedByApp: true,
  });

  const jobConnectOnly = resolveTailscalePolicy(
    {
      autoConnectTailscale: true,
      autoDisconnectTailscale: true,
      tailscaleDisconnectOnlyIfStartedByApp: true,
    },
    'connect_only'
  );
  assert.deepEqual(jobConnectOnly, {
    connectBeforeSync: true,
    disconnectAfterSync: false,
    onlyDisconnectIfStartedByApp: true,
  });

  const jobOff = resolveTailscalePolicy(
    {
      autoConnectTailscale: true,
      autoDisconnectTailscale: true,
      tailscaleDisconnectOnlyIfStartedByApp: false,
    },
    'off'
  );
  assert.deepEqual(jobOff, {
    connectBeforeSync: false,
    disconnectAfterSync: false,
    onlyDisconnectIfStartedByApp: false,
  });
});

test('shouldDisconnectTailscaleAfterSync respects pre-existing sessions unless always-disconnect is chosen', () => {
  const safePolicy = {
    connectBeforeSync: true,
    disconnectAfterSync: true,
    onlyDisconnectIfStartedByApp: true,
  };
  assert.equal(
    shouldDisconnectTailscaleAfterSync(safePolicy, {
      connectedByApp: true,
      alreadyActive: false,
    }),
    true
  );
  assert.equal(
    shouldDisconnectTailscaleAfterSync(safePolicy, {
      connectedByApp: false,
      alreadyActive: true,
    }),
    false
  );

  const forcePolicy = {
    connectBeforeSync: true,
    disconnectAfterSync: true,
    onlyDisconnectIfStartedByApp: false,
  };
  assert.equal(
    shouldDisconnectTailscaleAfterSync(forcePolicy, {
      connectedByApp: false,
      alreadyActive: true,
    }),
    true
  );
});
