import Peer, { type DataConnection } from 'peerjs';

export type Msg = { t: string } & Record<string, unknown>;

export interface Member {
  id: string;
  name: string;
  conn: DataConnection;
}

const PREFIX = 'laststop-';

export function roomCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
}

/**
 * A room of friends. The host's browser is the table: it decides the seed and the seat order, and
 * every action is relayed through it. Only the public PeerJS broker is needed to meet; after that
 * the browsers talk directly.
 */
export class Net {
  readonly members: Member[] = [];
  readonly host: boolean;
  onMessage: (from: string, msg: Msg) => void = () => {};
  onRoster: () => void = () => {};
  onStatus: (text: string) => void = () => {};
  private peer: Peer;
  private link: DataConnection | null = null;

  private constructor(code: string, readonly name: string, hosting: boolean) {
    this.host = hosting;
    this.peer = hosting ? new Peer(PREFIX + code, { debug: 0 }) : new Peer({ debug: 0 });
    this.peer.on('error', (error) => {
      const said: Record<string, string> = {
        'unavailable-id': 'That code is taken. Start another table.',
        'peer-unavailable': 'No table with that code. Check the four letters.',
        network: 'Cannot reach the meeting service. Check the connection.',
      };
      this.onStatus(said[error.type] ?? `Connection problem: ${error.type}`);
    });
    if (hosting) {
      this.members.push({ id: '', name, conn: null as unknown as DataConnection });
      this.peer.on('open', (id) => {
        this.members[0]!.id = id;
        this.onStatus('Table open');
        this.roster();
      });
      this.peer.on('connection', (conn) => this.welcome(conn));
    } else {
      this.peer.on('open', () => {
        const conn = this.peer.connect(PREFIX + code, { reliable: true });
        this.link = conn;
        conn.on('open', () => {
          conn.send({ t: 'hello', name });
          this.onStatus('At the table');
        });
        conn.on('data', (data) => {
          const msg = data as Msg;
          if (msg.t === 'roster') this.adopt(msg.ids as string[], msg.names as string[]);
          else if (msg.t !== 'hello') this.onMessage(String(msg.from ?? ''), msg);
        });
        conn.on('close', () => this.onStatus('The host closed the table.'));
      });
    }
  }

  static host(code: string, name: string) {
    return new Net(code, name, true);
  }

  static join(code: string, name: string) {
    return new Net(code, name, false);
  }

  get id() {
    return this.peer.id;
  }

  /** My seat, in join order: the host is always seat 0. */
  get seat() {
    return this.host ? 0 : this.members.findIndex((m) => m.id === this.id);
  }

  private welcome(conn: DataConnection) {
    conn.on('data', (data) => {
      const msg = data as Msg;
      if (msg.t !== 'hello') return this.onMessage(conn.peer, msg);
      const member: Member = { id: conn.peer, name: String(msg.name ?? 'Passenger').slice(0, 18), conn };
      this.members.push(member);
      conn.on('close', () => {
        const at = this.members.indexOf(member);
        if (at > 0) this.members.splice(at, 1);
        this.onMessage(member.id, { t: 'left' });
        this.roster();
      });
      this.roster();
    });
  }

  private adopt(ids: string[], names: string[]) {
    this.members.length = 0;
    ids.forEach((id, i) => this.members.push({ id, name: names[i] ?? 'Passenger', conn: (id === this.id ? null : this.link) as DataConnection }));
    this.onRoster();
  }

  private roster() {
    const ids = this.members.map((m) => m.id);
    const names = this.members.map((m) => m.name);
    for (const member of this.members) if (member.conn?.open) member.conn.send({ t: 'roster', ids, names });
    this.onRoster();
  }

  get names() {
    return this.members.map((m) => m.name);
  }

  broadcast(msg: Msg) {
    for (const member of this.members) if (member.conn?.open) member.conn.send(msg);
  }

  /** Sent by one of the guests; the host fans it out. */
  send(msg: Msg) {
    if (this.host) this.broadcast({ ...msg, from: this.id });
    else if (this.link?.open) this.link.send({ ...msg, from: this.id });
  }

  close() {
    try {
      this.peer.destroy();
    } catch {
      // Already gone.
    }
  }
}
