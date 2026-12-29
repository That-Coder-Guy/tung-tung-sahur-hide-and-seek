// Practice: the whole game runs on this device, in a worker of its own (host-worker.js) or, where that is refused or dies, in the page.
import { decodeSnapshot } from '../shared/protocol.js';
import { HostRunner } from './host.js';

const PATIENCE_MS = 2500;                 // the worker has been hired long before; if it is not there by now, start without it

/** What the page may ask of a game that runs in a worker. It is a HostRunner without its insides. */
class RemoteRunner {
  constructor(worker, seed, onSnapshot, onDead) {
    const game = this.game = RemoteRunner.count = (RemoteRunner.count ?? 0) + 1;
    this.worker = worker;
    worker.onmessage = ({ data }) => { if (data[0] === 'snapshot' && data[1] === game && !this.stopped) onSnapshot(data[2]); };
    worker.onerror = e => { e.preventDefault?.(); if (!this.stopped) { this.stopped = true; onDead(); } };
    this.#tell('start', game, seed, null);
  }
  #tell(...order) { if (!this.stopped) this.worker.postMessage(order); }
  admit(id, cs) { this.#tell('state', cs); }
  setPaused(on) { if (this.paused !== on) this.#tell('pause', this.paused = on); }
  endRound() { this.#tell('end'); }
  stop() { this.#tell('stop'); this.stopped = true; }
}

export class LocalTransport {
  /** host: { hire() -> Promise<Worker | null>, fire(), supply(worker) -> stop() } or nothing: then the page does it all. */
  constructor({ clock, handlers, seed, SimClass, host }) {
    Object.assign(this, { clock, handlers, seed, SimClass, host });
    this.selfId = 'me';
    this.isHost = true;
  }

  async connect() {
    const worker = this.host && await Promise.race([this.host.hire(), new Promise(done => { this.clock.after(PATIENCE_MS, () => done(null)); })]);
    if (worker) {
      this.stopSupply = this.host.supply(worker);
      this.runner = new RemoteRunner(worker, this.seed, encoded => this.#show(encoded), () => this.#takeOver());
    } else this.#runHere(null);
    this.handlers.status('online');
  }

  #runHere(restore) {
    this.runner = new HostRunner({ clock: this.clock, seed: this.seed, restore, peers: new Set(['me']), SimClass: this.SimClass, onSnapshot: encoded => this.#show(encoded) });
  }
  /** The worker has died in the middle of a game: go on from the last picture. */
  #takeOver() {
    this.stopSupply?.();
    this.host.fire();
    const { paused } = this.runner;
    this.#runHere(this.last ?? null);
    this.runner.setPaused(!!paused);
  }

  #show(encoded) {
    const S = decodeSnapshot(encoded);
    if (S) { this.last = S; this.handlers.snapshot(S, 'solo'); }
  }
  send(cs) { this.runner.admit(this.selfId, cs); }
  async leave() { this.stopSupply?.(); this.runner?.stop(); }
}
