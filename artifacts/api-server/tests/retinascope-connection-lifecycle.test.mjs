import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const base = path.resolve(import.meta.dirname, '..');
const original = await fs.readFile(path.resolve(base, '../../test_imgs/retina.jpg'));
const hash = crypto.createHash('sha256').update(original).digest('hex');
const secret = 'test-pairing-key-for-connection-lifecycle';

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(url) {
  for (let attempt = 0; attempt < 60; attempt++) {
    try { const response = await fetch(url); if (response.ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Server failed to start: ${url}`);
}

test('RetinaScope Connection State Lifecycle (TESTS A through G)', async () => {
  const captures = await fs.mkdtemp(path.join(os.tmpdir(), 'cardiovision-conn-test-'));
  const apiPort = await freePort();
  const mlPort = await freePort();
  const api = `http://127.0.0.1:${apiPort}/api`;

  const ml = http.createServer(async (req, res) => {
    if (req.url !== '/prepare-retinascope') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      image_base64: original.toString('base64'),
      image_mime: 'image/jpeg',
      roi_box: [0, 0, 224, 224],
      quality: { profile: 'fundus-original-v1' }
    }));
  });
  await new Promise(resolve => ml.listen(mlPort, '127.0.0.1', resolve));

  let child;
  const start = async () => {
    child = spawn(process.execPath, ['dist/index.mjs'], {
      cwd: base,
      stdio: 'ignore',
      env: {
        ...process.env,
        PORT: String(apiPort),
        RETINASCOPE_BIND_HOST: '127.0.0.1',
        RETINASCOPE_SHARED_SECRET: secret,
        RETINASCOPE_CAPTURES_DIR: captures,
        RETINASCOPE_CLIENT_TIMEOUT_MS: '2000',
        ML_SERVICE_URL: `http://127.0.0.1:${mlPort}`,
        ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
      }
    });
    await waitFor(`${api}/health/ping`);
  };

  const stop = async () => {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise(resolve => child.once('exit', resolve));
    }
  };

  try {
    await start();

    // ========================================================
    // TEST B & C: Phone offline, Desktop started
    // Expected: Desktop displays DISCONNECTED (no stale connected state)
    // ========================================================
    const desktopHeartbeat = await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' });
    assert.equal(desktopHeartbeat.status, 200);
    const initialDesktopState = await desktopHeartbeat.json();
    assert.equal(initialDesktopState.state, 'disconnected', 'Desktop initial state must be disconnected when phone is offline');
    assert.equal(initialDesktopState.client_connected, false, 'client_connected must be false');
    assert.equal(initialDesktopState.desktop_ready, true, 'Desktop should be ready to receive once heartbeat emitted');

    // Verify unauthenticated ping does NOT connect client
    const pingRes = await fetch(`${api}/health/ping`);
    assert.equal(pingRes.status, 200);
    const postPingDesktop = await (await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' })).json();
    assert.equal(postPingDesktop.state, 'disconnected', 'Unauthenticated ping must not cause connected state');

    // Verify pairing query does NOT connect client
    const pairingRes = await fetch(`${api}/retinascope/pairing`);
    assert.equal(pairingRes.status, 200);
    const postPairingDesktop = await (await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' })).json();
    assert.equal(postPairingDesktop.state, 'disconnected', 'Pairing endpoint query must not cause connected state');

    // ========================================================
    // TEST D: Smartphone application genuinely connects
    // Authenticated heartbeat sent via existing GET /api/retinascope/status
    // Expected: Desktop displays CONNECTED (phone linked, standby)
    // ========================================================
    const phoneStatusRes = await fetch(`${api}/retinascope/status`, {
      headers: { 'x-retinascope-key': secret, 'x-device-id': 'samsung-galaxy-m53' }
    });
    assert.equal(phoneStatusRes.status, 200);
    const phoneStatus = await phoneStatusRes.json();
    // Verify phone receives required fields per RetinaScope Decodable ReceiverStatus
    assert.equal(phoneStatus.protocol_version, 2);
    assert.equal(phoneStatus.state, 'ready', 'Phone must receive state=ready so mobile UI shows Mac Ready');
    assert.equal(phoneStatus.desktop_ready, true);
    assert.equal(phoneStatus.client_connected, true);

    // Verify desktop now sees the client connected (in standby)
    const desktopWithPhone = await (await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' })).json();
    assert.equal(desktopWithPhone.state, 'connected', 'Desktop must display connected when authenticated client is linked in standby');
    assert.equal(desktopWithPhone.client_connected, true);
    assert.equal(desktopWithPhone.client_device_id, 'samsung-galaxy-m53');

    // ========================================================
    // TEST D-2: Real client READY
    // Explicit camera readiness flagged by client
    // Expected: Desktop displays READY FOR CAPTURE
    // ========================================================
    const readyRes = await fetch(`${api}/retinascope/client/ready`, {
      method: 'POST',
      headers: { 'x-retinascope-key': secret, 'x-device-id': 'samsung-galaxy-m53' }
    });
    assert.equal(readyRes.status, 200);
    const desktopReady = await (await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' })).json();
    assert.equal(desktopReady.state, 'ready', 'Desktop must transition to ready when client signals capture readiness');
    assert.equal(desktopReady.client_capture_ready, true);

    // Client standby restores state to connected
    const standbyRes = await fetch(`${api}/retinascope/client/standby`, {
      method: 'POST',
      headers: { 'x-retinascope-key': secret, 'x-device-id': 'samsung-galaxy-m53' }
    });
    assert.equal(standbyRes.status, 200);
    const desktopStandby = await (await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' })).json();
    assert.equal(desktopStandby.state, 'connected', 'Desktop must return to connected on standby');

    // ========================================================
    // TEST E & A: Smartphone connection interrupted / force-stopped
    // Expected: Timeout expiration causes state to return to DISCONNECTED
    // ========================================================
    // Wait for the documented timeout window (2.2 seconds) without sending heartbeats
    await new Promise(resolve => setTimeout(resolve, 2200));

    const expiredDesktop = await (await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' })).json();
    assert.equal(expiredDesktop.state, 'disconnected', 'Desktop must transition to disconnected after heartbeat timeout');
    assert.equal(expiredDesktop.client_connected, false);

    // ========================================================
    // TEST F: Reconnection through the existing protocol
    // Expected: Desktop returns to connected immediately
    // ========================================================
    const reconnectRes = await fetch(`${api}/retinascope/status`, {
      headers: { 'x-retinascope-key': secret, 'x-device-id': 'samsung-galaxy-m53' }
    });
    assert.equal(reconnectRes.status, 200);

    const reconnectedDesktop = await (await fetch(`${api}/retinascope/desktop/heartbeat`, { method: 'POST' })).json();
    assert.equal(reconnectedDesktop.state, 'connected', 'Desktop must return to connected on client reconnection');
    assert.equal(reconnectedDesktop.client_connected, true);

    // ========================================================
    // TEST G: Existing photo capture transfer
    // Expected: Ingestion succeeds without regression
    // ========================================================
    const payload = {
      protocol_version: 2,
      capture_id: 'cap-regression-test-01',
      image_sha256: hash,
      image_mime: 'image/jpeg',
      image_base64: original.toString('base64'),
      metadata: {
        image_role: 'camera-original',
        processing_profile: 'fundus-original-v1'
      }
    };

    const uploadRes = await fetch(`${api}/retinascope/captures`, {
      method: 'POST',
      headers: { 'x-retinascope-key': secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    assert.equal(uploadRes.status, 201);
    const receipt = await uploadRes.json();
    assert.equal(receipt.accepted, true);
    assert.equal(receipt.capture_id, 'cap-regression-test-01');

    // Clean up capture
    for (let i = 0; i < 50; i++) {
      const cur = await (await fetch(`${api}/retinascope/status`, { headers: { 'x-retinascope-key': secret } })).json();
      if (cur.state === 'prepared') break;
      await new Promise(r => setTimeout(r, 50));
    }
    await fetch(`${api}/retinascope/captures/cap-regression-test-01/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: 'analyzing' })
    });
    await fetch(`${api}/retinascope/captures/cap-regression-test-01/state`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: 'completed' })
    });
    await fetch(`${api}/retinascope/ready`, { method: 'POST' });

  } finally {
    await stop();
    await new Promise(resolve => ml.close(resolve));
    await fs.rm(captures, { recursive: true, force: true });
  }
});
