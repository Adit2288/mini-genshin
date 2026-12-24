import { HEROES, type HeroId } from '../heroes';
import { sound } from '../audio';
import { Room, cleanCode, validCode, prettyCode, newCode, direct } from './network';
import type { Pair, Side } from './match';
import './duel.css';

type Packet = Record<string, unknown>;
export interface Session {
  heroes: Pair<HeroId>;
  side: Side;
  send: (message: object) => void;
  listen: (receive: (packet: Packet) => void) => void;
  leave: (reason?: string) => void;
}
export function setupLobby(initial: HeroId, start: (session: Session) => void) {
  const menu = document.getElementById('map-menu')!;
  const pane = document.getElementById('duel-pick')!;
  const solo = document.getElementById('solo-mode')!;
  const versus = document.getElementById('duel-mode')!;
  const quality = document.getElementById('quality')!;
  const get = <T extends HTMLElement = HTMLElement>(key: string) => pane.querySelector<T>('#' + key)!;
  const ids = Object.keys(HEROES) as HeroId[];
  let hero = initial;
  let other: HeroId | null = null;
  let room: Room | undefined;
  let paired = false, mine = false, theirs = false, playing = false;
  let receiver: ((packet: Packet) => void) | null = null;
  const pending: Packet[] = [];
  pane.innerHTML = `
    <div class="d-heading">Private duel &nbsp; · &nbsp; Online</div>
    <div class="d-lobby">
      <section class="d-hero">
        <img id="d-portrait" alt=""/>
        <div class="d-caption"><small>Your fighter</small><h2 id="d-name"></h2><span id="d-info"></span></div>
        <div class="d-roster">${ids.map(id => `<button type="button" aria-label="${HEROES[id].name}" title="${HEROES[id].name}" data-hero="${id}"><img src="./heroes/${id}.jpg" alt=""/></button>`).join('')}</div>
      </section>
      <section class="d-panel">
        <div id="d-door">
          <h2>Challenge a friend</h2>
          <p>Share a private code. One fighter per PC.</p>
          <button class="d-gold" id="d-create">Create room</button>
          <div class="d-divider">or join a friend</div>
          <form id="d-join"><input type="text" id="d-code" inputmode="text" placeholder="Room code" autocomplete="off" spellcheck="false" maxlength="12" aria-label="Room code"/><button class="d-out" type="submit">Join</button></form>
        </div>
        <div id="d-room" hidden>
          <small>Private room</small>
          <button class="d-code-copy" id="d-copy"><b></b><span>Copy code</span></button>
          <div id="d-opponent"></div>
          <button class="d-gold" id="d-ready">Ready</button>
          <button class="d-text" id="d-cancel">Leave room</button>
        </div>
        <div role="status" id="d-status"></div>
      </section>
    </div>
    <p class="d-note">90 seconds &nbsp; · &nbsp; Knockout or highest HP percentage &nbsp; · &nbsp; No adventure gear</p>
    <p class="d-hint">${direct ? 'Direct connection via PeerJS. Play with friends you trust. Peers may see each other’s IP address.' : 'Private server room. Share the code only with your opponent.'}</p>`;
  const status = get('d-status');
  const input = get<HTMLInputElement>('d-code');
  const ready = get<HTMLButtonElement>('d-ready');
  const copy = get<HTMLButtonElement>('d-copy');
  function showHero() {
    get<HTMLImageElement>('d-portrait').src = `./heroes/${hero}.jpg`;
    get('d-name').textContent = HEROES[hero].name;
    get('d-info').textContent = HEROES[hero].blurb;
    for (const b of pane.querySelectorAll<HTMLButtonElement>('[data-hero]')) {
      b.disabled = mine;
      b.setAttribute('aria-pressed', String(b.dataset.hero === hero));
    }
  }
  function render() {
    get('d-door').hidden = !!room;
    get('d-room').hidden = !room;
    quality.hidden = !!room;
    ready.disabled = !other || mine;
    ready.textContent = mine ? 'Ready · Waiting for opponent' : 'Ready';
    get('d-opponent').textContent = other ? `${HEROES[other].name}  ·  ${theirs ? 'Ready' : 'Choosing a fighter'}` :
      paired ? 'Your friend is connecting…' : 'Waiting for a friend…';
    showHero();
  }
  function setMode(duel: boolean) {
    if (!duel) close();
    menu.classList.toggle('duel', duel);
    pane.hidden = !duel;
    solo.setAttribute('aria-pressed', String(!duel));
    versus.setAttribute('aria-pressed', String(duel));
    const url = new URL(location.href);
    if (duel) url.searchParams.set('mode', 'duel');
    else url.searchParams.delete('mode');
    history.replaceState(null, '', url);
  }
  function close(error = '') {
    room?.close();
    room = undefined;
    if (playing) {
      const url = new URL(location.href);
      url.searchParams.set('mode', 'duel');
      try { if (error) sessionStorage.setItem('cronic.duelNotice', error); } catch {}
      location.replace(url);
      return;
    }
    paired = mine = theirs = false;
    other = null;
    status.textContent = error;
    render();
  }
  function publish() { room?.send({type: 'pick', version: 1, hero, ready: mine}); }
  function tryStart() {
    if (!mine || !theirs || !room || !other || playing) return;
    playing = true;
    const side = room.host ? 0 : 1;
    start({
      heroes: side === 0 ? [hero, other] : [other, hero], side,
      send: data => room?.send(data), leave: close,
      listen: cb => { receiver = cb; pending.splice(0).forEach(cb); },
    });
  }
  function open(code: string, host: boolean) {
    if (room) return;
    if (!validCode(code)) { status.textContent = 'Enter the eight characters of your friend’s code.'; return; }
    sound.unlock('enkanomiya');
    status.textContent = 'Connecting…';
    copy.querySelector('b')!.textContent = prettyCode(code);
    copy.querySelector('span')!.textContent = 'Copy code';
    copy.disabled = true;
    try {
      room = new Room(code, host, {
        waiting() { copy.disabled = false; status.textContent = ''; },
        paired() { copy.disabled = false; paired = true; status.textContent = ''; publish(); render(); },
        data(packet) {
          if (playing) {
            if (receiver) receiver(packet);
            else if (pending.length < 64) pending.push(packet);
            return;
          }
          if (packet.type !== 'pick') return;
          if (packet.version !== 1) { close('Update both games to the same version.'); return; }
          if (!ids.includes(packet.hero as HeroId) || typeof packet.ready !== 'boolean') return;
          if (!other) publish();
          other = packet.hero as HeroId;
          theirs = packet.ready;
          render();
          tryStart();
        },
        lost: reason => close(reason),
      });
    } catch { close('Cannot reach the room server. Check your connection.'); }
    render();
  }
  for (const b of pane.querySelectorAll<HTMLButtonElement>('[data-hero]')) {
    b.onclick = () => { if (mine) return; hero = b.dataset.hero as HeroId; showHero(); publish(); };
  }
  get('d-create').onclick = () => open(newCode(), true);
  get('d-join').onsubmit = e => { e.preventDefault(); open(cleanCode(input.value), false); };
  ready.onclick = () => {
    sound.unlock('enkanomiya');
    mine = !mine;
    publish();
    render();
    tryStart();
  };
  copy.onclick = async () => {
    if (!room) return;
    try { await navigator.clipboard.writeText(room.code); copy.querySelector('span')!.textContent = 'Copied'; }
    catch { status.textContent = 'Select and copy the code above.'; }
  };
  get('d-cancel').onclick = () => close();
  solo.onclick = () => setMode(false);
  versus.onclick = () => setMode(true);
  window.addEventListener('pagehide', () => room?.close());
  setMode(new URLSearchParams(location.search).get('mode') === 'duel');
  try {
    status.textContent = sessionStorage.getItem('cronic.duelNotice');
    sessionStorage.removeItem('cronic.duelNotice');
  } catch {}
  render();
}
