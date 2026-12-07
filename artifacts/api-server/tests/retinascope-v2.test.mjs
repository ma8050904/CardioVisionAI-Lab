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
const secret = 'test-pairing-key-of-sufficient-length';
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

test('one original, durable receipt, prepared barrier and desktop readiness', async () => {
  const captures = await fs.mkdtemp(path.join(os.tmpdir(), 'cardiovision-receiver-'));
  const apiPort = await freePort();
  const mlPort = await freePort();
  const api = `http://127.0.0.1:${apiPort}/api`;
  let rejectPreparation = false;
  const ml = http.createServer(async (req, res) => {
    if (req.url !== '/prepare-retinascope') { res.writeHead(404).end(); return; }
    let input = '';
    for await (const chunk of req) input += chunk;
    assert.equal(JSON.parse(input).image_base64, original.toString('base64'));
    if (rejectPreparation) {
      res.writeHead(422, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'fundus-quality-low' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ image_base64: original.toString('base64'), image_mime: 'image/jpeg',
      roi_box: [0, 0, 224, 224], quality: { profile: 'fundus-original-v1' } }));
  });
  await new Promise(resolve => ml.listen(mlPort, '127.0.0.1', resolve));
  let child;
  const start = async () => {
    child = spawn(process.execPath, ['dist/index.mjs'], { cwd: base, stdio: 'ignore',
      env: { ...process.env, PORT: String(apiPort), RETINASCOPE_BIND_HOST: '127.0.0.1',
        RETINASCOPE_SHARED_SECRET: secret, RETINASCOPE_CAPTURES_DIR: captures,
        ML_SERVICE_URL: `http://127.0.0.1:${mlPort}`, ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex') } });
    await waitFor(`${api}/health/ping`);
  };
  const stop = async () => {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
  };
  const request = async (route, method = 'GET', body, key = secret) => {
    const response = await fetch(`${api}/retinascope/${route}`, { method,
      headers: { 'x-retinascope-key': key, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { code: response.status, data: await response.json() };
  };
  const payload = id => ({ protocol_version: 2, capture_id: id, image_sha256: hash,
    image_mime: 'image/jpeg', image_base64: original.toString('base64'),
    metadata: { image_role: 'camera-original', processing_profile: 'fundus-original-v1' } });
  try {
    await start();
    assert.equal((await request('status', 'GET', undefined, 'wrong')).code, 401);
    const initial = await request('status');
    assert.equal(initial.data.desktop_ready, false);
    assert.equal(initial.data.protocol_version, 2);
    assert.equal((await request('captures', 'POST', payload('capture-A'))).code, 409);
    assert.equal((await request('desktop/heartbeat', 'POST')).data.desktop_ready, true);
    const competing = await Promise.all([
      request('captures', 'POST', payload('capture-A')),
      request('captures', 'POST', payload('capture-B')),
    ]);
    assert.deepEqual(competing.map(item => item.code).sort(), [201, 409]);
    const winner = competing.find(item => item.code === 201).data.capture_id;
    assert.equal(competing.find(item => item.code === 201).data.image_sha256, hash);
    for (let i = 0; i < 50; i++) {
      const current = await request('status');
      if (current.data.state === 'prepared') break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal((await request('status')).data.state, 'prepared');
    const prepared = await request(`captures/${winner}/prepared`);
    assert.equal(prepared.code, 200);
    assert.equal(prepared.data.image_base64, original.toString('base64'));
    assert.equal((await request('captures', 'POST', payload(winner))).code, 200);
    const altered = Buffer.from(original); altered[altered.length - 4] ^= 1;
    const changed = payload(winner);
    changed.image_base64 = altered.toString('base64');
    changed.image_sha256 = crypto.createHash('sha256').update(altered).digest('hex');
    assert.equal((await request('captures', 'POST', changed)).code, 409);
    assert.deepEqual(await fs.readFile(path.join(captures, winner, 'original.jpg')), original);
    await stop();
    await start();
    assert.equal((await request('status')).data.state, 'prepared');
    assert.equal((await request('captures', 'POST', payload(winner))).code, 200);
    assert.equal((await request(`captures/${winner}/state`, 'POST', { state: 'analyzing' })).code, 200);
    assert.equal((await request(`captures/${winner}/state`, 'POST', { state: 'analyzing' })).code, 409);
    assert.equal((await request(`captures/${winner}/state`, 'POST', { state: 'completed' })).code, 200);
    await stop();
    await start();
    const restarted = await request('desktop/heartbeat', 'POST');
    assert.equal(restarted.data.capture_id, null);
    assert.equal(restarted.data.desktop_ready, true);
    assert.deepEqual(await fs.readFile(path.join(captures, winner, 'original.jpg')), original);
    const replay = await request('captures', 'POST', payload(winner));
    assert.equal(replay.code, 200);
    assert.equal(replay.data.state, 'completed');
    rejectPreparation = true;
    const rejected = await request('captures', 'POST', payload('capture-C'));
    assert.equal(rejected.code, 201);
    for (let i = 0; i < 50; i++) {
      if ((await request('status')).data.state === 'failed') break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal((await request('status')).data.failure, 'fundus-quality-low');
    assert.deepEqual(await fs.readFile(path.join(captures, 'capture-C', 'original.jpg')), original);
    assert.equal((await request('ready', 'POST')).code, 200);
  } finally {
    if (child && child.exitCode === null) await stop();
    await new Promise(resolve => ml.close(resolve));
    await fs.rm(captures, { recursive: true, force: true });
  }
});
