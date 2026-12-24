import type { DataConnection, Peer } from 'peerjs';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), x => alphabet[x % alphabet.length]).join('');
}
export const cleanCode = (v: string) => v.toUpperCase().replace(/[\s-]/g, '');
export const validCode = (v: string) => /^[A-HJ-NP-Z2-9]{8}$/.test(v);
export const prettyCode = (v: string) => v.slice(0, 4) + ' ' + v.slice(4);

interface Events {
  waiting(): void;
  paired(): void;
  data(data: Record<string, unknown>): void;
  lost(reason: string): void;
}
const endpoint: string | undefined = import.meta.env.VITE_DUEL_SERVER ||
  document.querySelector<HTMLMetaElement>('meta[name="duel-server"]')?.content ||
  (import.meta.env.MODE === 'relay' ? '/duel' : undefined);
export const direct = !endpoint;

/** Same reliable ordered protocol on a self-hosted relay and on static pages. */
export class Room {
  private socket?: WebSocket;
  private peer?: Peer;
  private link?: DataConnection;
  private finished = false;
  private sequence = 0;
  private lastSeen = 0;
  private connected = false;
  private timer = 0;
  constructor(readonly code: string, readonly host: boolean, private events: Events) {
    this.arm(20000);
    if (endpoint) this.relay(endpoint);
    else void this.p2p().catch(() => this.fail('Could not start a direct connection.'));
  }
  private arm(delay: number) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.fail('Connection timed out. Check the room or try a relay.'), delay);
  }
  private waiting() {
    this.arm(15 * 60000);
    this.events.waiting();
  }
  private paired() {
    if (this.finished || this.connected) return;
    clearTimeout(this.timer);
    this.connected = true;
    this.events.paired();
  }
  private receive(raw: unknown) {
    if (!this.connected || typeof raw !== 'string' || raw.length > 4096) return;
    let value;
    try { value = JSON.parse(raw); } catch { return; }
    if (!value || !Number.isSafeInteger(value.seq) || value.seq <= this.lastSeen) return;
    if (value.seq !== this.lastSeen + 1) { this.fail('Room messages arrived out of order.'); return; }
    this.lastSeen = value.seq;
    this.events.data(value);
  }
  private relay(endpoint: string) {
    const url = new URL(endpoint, location.href);
    if (url.protocol.startsWith('http')) url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    if (url.pathname === '/') url.pathname = '/duel';
    const ws = this.socket = new WebSocket(url);
    ws.onopen = () => ws.send(JSON.stringify({type: this.host ? 'create' : 'join', code: this.code}));
    ws.onclose = e => this.fail(e.reason || 'Room connection closed. Check the server.');
    ws.onmessage = e => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg?.waiting === true) this.waiting();
      else if (msg?.paired === true) this.paired();
      else this.receive(msg?.packet);
    };
  }
  private async p2p() {
    const { Peer } = await import('peerjs');
    if (this.finished) return;
    const id = 'cronic-duel-v1-' + this.code;
    const peer = this.peer = this.host ? new Peer(id, { secure: true }) : new Peer({ secure: true });
    const attach = (link: DataConnection) => {
      if (this.link || this.finished) { link.close(); return; }
      this.link = link;
      this.arm(20000);
      link.on('open', () => this.paired());
      link.on('data', data => this.receive(data));
      link.on('error', () => this.fail('Could not open the direct link.'));
      link.on('close', () => this.fail('Your opponent left the room.'));
    };
    peer.on('open', () => {
      if (this.host) this.waiting();
      else attach(peer.connect(id, { reliable: true, serialization: 'json' }));
    });
    peer.on('connection', c => {
      if (this.host && !this.link) attach(c);
      else c.close();
    });
    peer.on('error', e => {
      if (this.connected && this.link?.open && e.type !== 'webrtc') return;
      this.fail(e.type === 'peer-unavailable' ? 'Room not found. Check the code.' :
        'Direct connection failed. Try again or use the hosted relay.');
    });
  }
  send(payload: object) {
    if (this.finished || !this.connected) return;
    const msg = JSON.stringify({...payload, seq: ++this.sequence});
    try {
      if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(msg);
      else if (this.link?.open) this.link.send(msg);
    } catch { this.fail('Connection lost.'); }
  }
  private fail(reason: string) {
    if (this.finished) return;
    this.close();
    this.events.lost(reason);
  }
  close() {
    this.finished = true;
    clearTimeout(this.timer);
    this.socket?.close();
    this.link?.close();
    this.peer?.destroy();
  }
}
