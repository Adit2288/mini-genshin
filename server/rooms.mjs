import { WebSocketServer, WebSocket } from 'ws';

/** Ephemeral, two-seat invite rooms. The relay assigns the seats and never trusts a sender ID. */
export function attachRooms(httpServer) {
  const server = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  const rooms = new Map();
  function upgrade(req, socket, head) {
    if (req.url?.split('?')[0] !== '/duel') return;
    server.handleUpgrade(req, socket, head, client => server.emit('connection', client, req));
  }
  httpServer.on('upgrade', upgrade);
  const refuse = (s, message) => s.close(4000, message);
  const send = (s, data) => {
    if (s.readyState !== WebSocket.OPEN) return;
    if (s.bufferedAmount > 262144) return refuse(s, 'Link too slow');
    s.send(data);
  };
  const pulse = setInterval(() => {
    for (const s of server.clients) {
      if (!s.alive) { s.terminate(); continue; }
      s.alive = false;
      s.ping();
    }
  }, 15000);
  pulse.unref();
  server.on('connection', s => {
    s.alive = true;
    s.on('pong', () => { s.alive = true; });
    s.on('error', () => s.terminate());
    let room, partner, since = Date.now(), count = 0;
    const timeout = setTimeout(() => refuse(s, 'Room request expired'), 10000);
    s.on('message', (data, binary) => {
      if (Date.now() - since >= 1000) { since = Date.now(); count = 0; }
      if (binary || ++count > 180) return refuse(s, 'Invalid message rate');
      const text = data.toString();
      if (room) {
        partner = room.host === s ? room.guest : room.host;
        if (partner) send(partner, JSON.stringify({ packet: text }));
        return;
      }
      let hello;
      try { hello = JSON.parse(text); } catch { return refuse(s, 'Invalid request'); }
      const code = hello?.code;
      if (typeof code !== 'string' || !/^[A-HJ-NP-Z2-9]{8}$/.test(code)) return refuse(s, 'Invalid room code');
      clearTimeout(timeout);
      if (hello.type === 'create') {
        if (rooms.has(code)) return refuse(s, 'Code in use. Create another room.');
        if (rooms.size >= 512) return refuse(s, 'Rooms full. Try again later.');
        room = { code, host: s, guest: null, expires: setTimeout(() => refuse(s, 'Invite expired'), 15 * 60000) };
        rooms.set(code, room);
        send(s, '{"waiting":true}');
      } else if (hello.type === 'join') {
        const found = rooms.get(code);
        if (!found || found.host.readyState !== WebSocket.OPEN) return refuse(s, 'Room not found. Check the code.');
        if (found.guest) return refuse(s, 'This room is full.');
        room = found;
        room.guest = s;
        clearTimeout(room.expires);
        send(room.host, '{"paired":true}');
        send(s, '{"paired":true}');
      } else refuse(s, 'Unknown request');
    });
    s.on('close', () => {
      clearTimeout(timeout);
      if (!room || rooms.get(room.code) !== room) return;
      rooms.delete(room.code);
      clearTimeout(room.expires);
      const other = room.host === s ? room.guest : room.host;
      if (other) refuse(other, 'Your opponent left the room.');
    });
  });
  httpServer.once('close', () => {
    clearInterval(pulse);
    for (const s of server.clients) s.terminate();
    server.close();
  });
  return server;
}
