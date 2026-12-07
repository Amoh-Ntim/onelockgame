import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Code, GuessRecord, GuessResponse, LockPublicState, RealtimeMessage } from '../../shared/types.ts';
import { loadTransport, type Transport } from '../api/transport.ts';
import { BaseStore, type GameStore } from './gameStore.ts';
import { RealtimeLink } from './useRealtimeLock.ts';

/** Today's shared lock: state from /api/init, kept current by realtime messages. */
export class LockStore extends BaseStore implements GameStore {
  readonly mode = 'daily';
  private transport: Transport | null;
  private link: RealtimeLink | null = null;
  /** While the player's own result is being revealed, the world waits. */
  private holding = false;
  private inbox: RealtimeMessage[] = [];
  private heldResponse: Extract<GuessResponse, { ok: true }> | null = null;
  private refetching = false;
  /** The last refusal means our picture of the lock is out of date. */
  private resync = false;
  private stopped = false;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;
  private pollTimer: ReturnType<typeof setInterval> | undefined;

  /** The transport is picked automatically; tests pass their own. */
  constructor(transport: Transport | null = null) {
    super();
    this.transport = transport;
  }

  start() {
    this.stopped = false;
    document.addEventListener('visibilitychange', this.onVisible);
    // Realtime is the normal path; this keeps the board moving when it is down.
    this.pollTimer = setInterval(() => {
      if (!this.state.live && !this.holding) this.onVisible();
    }, 20_000);
    void this.load();
  }

  stop() {
    this.stopped = true;
    this.link?.close();
    this.link = null;
    clearTimeout(this.closeTimer);
    clearInterval(this.pollTimer);
    document.removeEventListener('visibilitychange', this.onVisible);
  }

  retry() {
    this.set({ phase: 'loading' });
    void this.load();
  }

  private onVisible = () => {
    if (!document.hidden && this.state.phase === 'ready') void this.load();
  };

  private async load() {
    if (this.refetching) return;
    this.refetching = true;
    try {
      this.transport ??= await loadTransport();
      const data = await this.transport.init();
      if (this.stopped) return;
      // A reply that lands mid-reveal would spoil it; release() refetches instead.
      if (this.holding) return;
      const known = this.state.lock?.postId === data.lock.postId ? this.lastId() : 0;
      // Never step backwards if realtime got ahead of this response.
      const stale = known > data.lock.guessCount;
      const rest = {
        phase: 'ready' as const,
        viewer: data.viewer,
        next: data.next,
        crew: data.crew,
        subreddit: data.subreddit,
        newer: data.newer,
        skew: data.serverNow - Date.now(),
      };
      if (stale) this.set(rest);
      else if (known === 0) this.set({ ...rest, lock: data.lock, guesses: data.guesses });
      else this.advance(data.lock, data.guesses.filter((g) => g.id > known), rest);
      this.watchClosing();
      this.link ??= new RealtimeLink(this.transport, data.channel, {
        onMessage: (m) => this.receive(m),
        onConnect: (again) => {
          this.set({ live: true });
          if (again) void this.load();
        },
        onDisconnect: () => this.set({ live: false }),
      });
    } catch {
      if (!this.stopped && this.state.phase !== 'ready') this.set({ phase: 'error' });
    } finally {
      this.refetching = false;
    }
  }

  /** When the clock runs out, ask the server how it ended (the reset job may lag a little). */
  private watchClosing() {
    clearTimeout(this.closeTimer);
    const { lock, skew } = this.state;
    if (!lock || lock.status !== 'open') return;
    const ms = Math.max(5_000, lock.closesAt - (Date.now() + skew) + 1_500);
    if (ms < 2 ** 31) this.closeTimer = setTimeout(() => void this.load(), ms);
  }

  private lastId() {
    return this.state.guesses.at(-1)?.id ?? 0;
  }

  async submit(guess: Code): Promise<GuessResponse> {
    const { lock } = this.state;
    if (!lock || !this.transport) return { ok: false, code: 'SERVER', message: 'Still loading.' };
    this.holding = true;
    const res = await this.transport.guess(lock.tumbler, guess);
    if (res.ok) this.heldResponse = res;
    else this.resync = res.code !== 'LOGGED_OUT';
    return res;
  }

  release() {
    this.holding = false;
    const res = this.heldResponse;
    this.heldResponse = null;
    // Other people's guesses that landed during the reveal come first if they were made first.
    const inbox = this.inbox.splice(0);
    if (res) {
      const early = inbox.filter((m) => m.type === 'guess_added' && m.record.id < res.record.id);
      early.forEach((m) => this.receive(m));
      const missing = res.record.id > this.lastId() + 1;
      if (res.record.id > this.lastId()) this.advance(res.lock, [res.record], { viewer: res.viewer });
      else this.set({ viewer: res.viewer });
      if (missing) void this.reload();
    }
    inbox.forEach((m) => this.receive(m));
    if (this.resync) void this.load();
    this.resync = false;
  }

  /** Full resync, used when the board has a hole in it. */
  private async reload() {
    if (!this.transport) return;
    try {
      const data = await this.transport.init();
      if (this.stopped || this.holding || data.lock.guessCount < this.lastId()) return;
      this.set({ lock: data.lock, guesses: data.guesses, viewer: data.viewer, next: data.next });
    } catch {
      // The next message or visibility change tries again.
    }
  }

  private receive(msg: RealtimeMessage) {
    if (this.holding) {
      this.inbox.push(msg);
      return;
    }
    const { lock } = this.state;
    if (!lock) return;
    switch (msg.type) {
      case 'guess_added': {
        const { record } = msg;
        if (record.id <= this.lastId()) return;
        if (record.id > this.lastId() + 1) return void this.load();
        this.advance(withGuess(lock, record), [record]);
        return;
      }
      case 'tumbler_cracked': {
        if (msg.tumbler !== lock.tumbler || lock.status !== 'open') return;
        const { clues, total } = msg.next;
        this.advance(
          {
            ...lock,
            tumbler: lock.tumbler + 1,
            clues,
            total,
            remaining: total,
            revealed: [...lock.revealed, msg.code],
            ...(msg.crackedAt !== null && { crackedAt: msg.crackedAt, cracker: msg.player }),
          },
          [],
        );
        return;
      }
      case 'lock_closed':
        if (lock.status !== 'open') return;
        this.advance({ ...lock, status: msg.status, revealed: msg.codes }, []);
        // For the next chest's post and the crew's record.
        void this.load();
    }
  }

  async comment() {
    const ok = (await this.transport?.comment()) ?? false;
    if (ok && this.state.viewer) this.set({ viewer: { ...this.state.viewer, commented: true } });
    return ok;
  }

  async join() {
    return (await this.transport?.join()) ?? false;
  }
}

function withGuess(lock: LockPublicState, r: GuessRecord): LockPublicState {
  return {
    ...lock,
    remaining: r.remainingAfter,
    guessCount: r.id,
    keyClue: r.isKeyClue ? { guessId: r.id, player: r.player, before: r.remainingBefore, after: r.remainingAfter } : lock.keyClue,
  };
}

export function useStore(store: GameStore) {
  return useSyncExternalStore(store.subscribe, store.getState);
}

/** Creates the daily store once and keeps it running while mounted. */
export function useLock() {
  const [store] = useState(() => new LockStore());
  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);
  return store;
}
