import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, setupAdmin, player } from './helpers.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('TV wall: screens report what each TV is showing, channels report a cover', async (t) => {
  const { base, port } = await startServer(t);
  const admin = await setupAdmin(base);
  const [main] = (await admin.get('/api/channels')).data;
  assert.equal(main.coverMediaId, null, 'an empty channel has no cover');

  const a = (await admin.post('/api/media/text', { title: 'A' })).data;
  await admin.post(`/api/channels/${main.id}/items`, { mediaId: a.id });
  assert.equal((await admin.get('/api/channels')).data[0].coverMediaId, a.id);

  const p = player(port);
  await p.open;
  t.after(() => p.close());
  p.send({ type: 'hello', deviceId: 'device-wall', slug: main.slug });
  await p.next((m) => m.type === 'state');
  p.send({ type: 'hb', mediaId: a.id });
  let screen;
  for (let i = 0; i < 40; i++) {
    screen = (await admin.get('/api/screens')).data.find((s) => s.online);
    if (screen?.currentMediaId) break;
    await wait(50);
  }
  assert.equal(screen.currentMediaId, a.id);
});
