import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { attachRooms } from '../server/rooms.mjs';

test('private rooms isolate pairs, reject a third seat and release disconnected rooms', {timeout: 6000}, async t => {
  const server = createServer();
  const rooms = attachRooms(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    for (const s of rooms.clients) s.terminate();
    server.close();
  });
  async function open(type, code = 'B7H8ZK3P') {
    const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/duel');
    await once(socket, 'open');
    socket.send(JSON.stringify({type, code}));
    return socket;
  }
  const read = async s => JSON.parse((await once(s, 'message'))[0].toString());
  const denied = async (type, code, reason) => {
    const [status, why] = await once(await open(type, code), 'close');
    assert.equal(status, 4000);
    assert.match(why.toString(), reason);
  };
  await denied('join', 'xxxxxxxx', /Invalid/);
  await denied('join', 'A2B3C4D5', /not found/);
  const a = await open('create');
  assert.ok((await read(a)).waiting);
  const c = await open('create', 'A2B3C4D5');
  assert.ok((await read(c)).waiting);
  c.on('message', () => assert.fail('other room received a packet'));
  const joined = read(a);
  const b = await open('join');
  assert.ok((await read(b)).paired && (await joined).paired);
  await denied('join', undefined, /full/);
  await denied('create', undefined, /in use/);
  for (const [sender, receiver] of [[a,b],[b,a]]) {
    sender.send('{"type":"frames","first":0,"keys":[16]}');
    assert.deepEqual(JSON.parse((await read(receiver)).packet).keys,[16]);
  }
  const closed = once(a, 'close');
  b.close();
  assert.match((await closed)[1].toString(), /left/);
  await denied('join', undefined, /not found/);
  c.close();
});
