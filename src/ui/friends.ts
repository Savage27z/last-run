import { Net, roomCode } from '../net/net';

export interface Session {
  net: Net;
  chambers: 6 | 8;
  bullets: 1 | 2 | 3;
  seed: number;
}

/** The "play with friends" panel: start a table, share four letters, or join one. */
export class Friends {
  private net: Net | null = null;
  private panel = document.createElement('section');
  private waiting: ((session: Session) => void) | null = null;

  constructor(private name: () => string, private started: (session: Session) => void) {
    this.panel.id = 'friends';
    this.panel.className = 'panel';
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <h2>Friends at the table</h2>
      <div id="f-home">
        <p class="note">Up to four at one table. The host's browser deals the cards.</p>
        <button type="button" class="main" id="f-host">Start a table</button>
        <label class="field">Room code<input id="f-code" maxlength="4" autocomplete="off" spellcheck="false" /></label>
        <button type="button" id="f-join">Join with that code</button>
      </div>
      <div id="f-room" hidden>
        <p id="f-share"></p>
        <ul id="f-list"></ul>
        <p id="f-status" class="note"></p>
        <div class="pair" id="f-set">
          <fieldset class="pick"><legend>Chambers</legend>
            <label><input type="radio" name="fchambers" value="6" checked /><span>6</span></label>
            <label><input type="radio" name="fchambers" value="8" /><span>8</span></label></fieldset>
          <fieldset class="pick"><legend>Rounds</legend>
            <label><input type="radio" name="frounds" value="1" checked /><span>1</span></label>
            <label><input type="radio" name="frounds" value="2" /><span>2</span></label>
            <label><input type="radio" name="frounds" value="3" /><span>3</span></label></fieldset>
        </div>
        <button type="button" class="main" id="f-deal">Deal</button>
      </div>
      <button type="button" id="f-back">Back</button>`;
    document.body.append(this.panel);
    const $ = <T extends HTMLElement>(id: string) => this.panel.querySelector<T>(`#${id}`)!;
    document.querySelector('[data-open=friends]')!.addEventListener('click', () => {
      document.getElementById('menu')!.hidden = true;
      this.panel.hidden = false;
      this.hostView();
    });
    $('f-back').onclick = () => this.leave();
    $('f-host').onclick = () => this.host();
    $('f-join').onclick = () => this.join();
    $('f-deal').onclick = () => this.deal();
  }

  /** Resolves when a table is dealt, whether I host it or join it. */
  wait() {
    return new Promise<Session>((resolve) => (this.waiting = resolve));
  }

  private leave() {
    this.net?.close();
    this.net = null;
    this.panel.hidden = true;
    const menu = document.getElementById('menu')!;
    menu.hidden = false;
  }

  private hostView() {
    const $ = <T extends HTMLElement>(id: string) => this.panel.querySelector<T>(`#${id}`)!;
    $('f-home').hidden = false;
    $('f-room').hidden = true;
    $('f-share').textContent = '';
    $('f-list').replaceChildren();
  }

  private status(text: string) {
    this.panel.querySelector('#f-status')!.textContent = text;
  }

  private show(net: Net) {
    this.net = net;
    const host = net.host;
    const code = (net.id ?? '').replace(/^laststop-/, '') || '…';
    this.panel.querySelector<HTMLElement>('#f-home')!.hidden = true;
    this.panel.querySelector<HTMLElement>('#f-room')!.hidden = false;
    this.panel.querySelector<HTMLElement>('#f-share')!.textContent = host ? `Room code: ${code}. They open the game, choose Friends at the table and join with it.` : `Joining ${code}…`;
    this.panel.querySelector<HTMLElement>('#f-set')!.hidden = !host;
    this.panel.querySelector<HTMLElement>('#f-deal')!.hidden = !host;
    net.onStatus = (text) => this.status(text);
    net.onRoster = () => this.list();
    net.onMessage = (_from, msg) => {
      if (msg.t === 'left') this.status('Someone left the table.');
      if (msg.t === 'start' && !host) {
        this.begin(Number(msg.chambers) as 6 | 8, Number(msg.bullets) as 1 | 2 | 3, Number(msg.seed));
      }
    };
    this.list();
  }

  private list() {
    const list = this.panel.querySelector('#f-list')!;
    const net = this.net!;
    list.replaceChildren(...net.names.map((name, i) => {
      const li = document.createElement('li');
      li.textContent = `${i === net.seat ? 'You' : name}${i === 0 && net.host ? ' (host)' : ''}`;
      return li;
    }));
  }

  private host() {
    let code = roomCode();
    const net = Net.host(code, this.name());
    this.show(net);
    net.onRoster = () => this.list();
    void code;
  }

  private join() {
    const input = this.panel.querySelector<HTMLInputElement>('#f-code')!;
    const code = input.value.trim().toUpperCase();
    if (code.length !== 4) return this.status('The code is four letters.');
    this.show(Net.join(code, this.name()));
  }

  private deal() {
    const net = this.net;
    if (!net) return;
    const chambers = Number(this.panel.querySelector<HTMLInputElement>('[name=fchambers]:checked')!.value) as 6 | 8;
    const bullets = Number(this.panel.querySelector<HTMLInputElement>('[name=frounds]:checked')!.value) as 1 | 2 | 3;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    net.broadcast({ t: 'start', chambers, bullets, seed });
    this.begin(chambers, bullets, seed);
  }

  private begin(chambers: 6 | 8, bullets: 1 | 2 | 3, seed: number) {
    if (!this.net) return;
    this.panel.hidden = true;
    const session: Session = { net: this.net, chambers, bullets, seed };
    (this.waiting ?? this.started)(session);
  }
}
