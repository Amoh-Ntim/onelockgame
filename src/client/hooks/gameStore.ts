import type { Code, CrewHistory, GuessRecord, GuessResponse, InitResponse, LockPublicState, Player, Viewer } from '../../shared/types.ts';

export type GameState = {
  phase: 'loading' | 'error' | 'ready';
  lock: LockPublicState | null;
  guesses: GuessRecord[];
  viewer: Viewer | null;
  next: InitResponse['next'];
  crew: CrewHistory;
  subreddit: string | null;
  newer: string | null;
  /** Add to Date.now() to get server time. */
  skew: number;
  live: boolean;
};

export const EMPTY_STATE: GameState = {
  phase: 'loading',
  lock: null,
  guesses: [],
  viewer: null,
  next: null,
  crew: { record: 0, previous: null },
  subreddit: null,
  newer: null,
  skew: 0,
  live: false,
};

/** Things that happened, in order. captainDirector turns these into acting. */
export type GameEvent =
  | { type: 'guess'; record: GuessRecord; mine: boolean; remaining: number; total: number }
  | { type: 'tumbler'; opened: number; player: Player | null; mine: boolean; lock: LockPublicState }
  /** The chest came open. In the daily game the locks keep coming. */
  | { type: 'cracked'; lock: LockPublicState }
  /** The day is over. */
  | { type: 'closed'; lock: LockPublicState };

/** Daily lock and practice lock look the same to the screens. */
export interface GameStore {
  readonly mode: 'daily' | 'practice';
  getState(): GameState;
  subscribe(listener: () => void): () => void;
  onEvent(listener: (e: GameEvent) => void): () => void;
  /** Asks the lock. Nothing on screen changes until `release()`, so the reveal can be staged. */
  submit(guess: Code): Promise<GuessResponse>;
  release(): void;
  retry(): void;
  stop(): void;
  comment(): Promise<boolean>;
  join(): Promise<boolean>;
}

/** Shared plumbing: state, subscriptions, and turning state changes into events. */
export class BaseStore {
  protected state: GameState = EMPTY_STATE;
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(e: GameEvent) => void>();

  getState = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  onEvent(listener: (e: GameEvent) => void) {
    this.eventListeners.add(listener);
    return () => void this.eventListeners.delete(listener);
  }

  protected set(patch: Partial<GameState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  protected emit(e: GameEvent) {
    this.eventListeners.forEach((l) => l(e));
  }

  /** Moves to a newer lock state and announces whatever changed on the way. */
  protected advance(lock: LockPublicState, fresh: GuessRecord[], patch: Partial<GameState> = {}) {
    const before = this.state.lock;
    this.set({ ...patch, lock, guesses: fresh.length ? [...this.state.guesses, ...fresh] : this.state.guesses });
    if (!before) return;
    const myName = this.state.viewer?.name;
    for (const record of fresh.slice(-3)) {
      // Judge it against the lock it was made on, not the one that may have opened behind it.
      const total = record.tumbler === before.tumbler ? before.total : lock.total;
      this.emit({ type: 'guess', record, mine: record.player.name === myName, remaining: record.remainingAfter, total });
    }
    if (before.crackedAt === null && lock.crackedAt !== null) {
      this.emit({ type: 'cracked', lock });
    } else if (lock.status !== before.status) {
      this.emit({ type: 'closed', lock });
    } else if (lock.tumbler > before.tumbler) {
      const opener = this.state.guesses.findLast((g) => g.tumbler === lock.tumbler - 1 && g.tier === 'crack');
      this.emit({ type: 'tumbler', opened: lock.tumbler - 1, player: opener?.player ?? null, mine: !!opener && opener.player.name === myName, lock });
    }
  }
}
