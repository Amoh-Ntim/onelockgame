// Contract between client and server. Nothing in here may ever carry the secret
// code of a lock that is still open.

export const SYMBOLS = ['skull', 'anchor', 'compass', 'cutlass', 'parrot', 'gem', 'doubloon', 'map'] as const;
export type SymbolName = (typeof SYMBOLS)[number];

/** A code is a list of indexes into SYMBOLS, one per slot. */
export type Code = number[];

export type Feedback = {
  /** Right symbol, right slot. */
  exact: number;
  /** Right symbol, wrong slot. */
  close: number;
};

export type Difficulty = {
  slots: number;
  symbols: number;
  /** Locks the crew must open to open the chest. More locks keep coming after that, until reset. */
  goal: number;
  /** About how many codes the parrot's clues leave possible when a lock begins. */
  startCodes: number;
};

/** A free guess with its answer, already on the board when a lock begins. */
export type Clue = {
  guess: Code;
  feedback: Feedback;
  before: number;
  after: number;
};

export type Player = {
  name: string;
  snoovatarUrl: string | null;
};

export type ReactionTier = 'wasted' | 'weak' | 'decent' | 'strong' | 'keyClue' | 'crack';

export type GuessRecord = {
  /** 1-based, gapless per lock. The client uses it to dedupe and to spot missed messages. */
  id: number;
  tumbler: number;
  guess: Code;
  feedback: Feedback;
  player: Player;
  at: number;
  remainingBefore: number;
  remainingAfter: number;
  tier: ReactionTier;
  wasted: boolean;
  /** True if it was the best clue of the day when it was made. */
  isKeyClue: boolean;
};

export type KeyClue = {
  guessId: number;
  player: Player;
  before: number;
  after: number;
};

/** 'open' until reset, even once the chest is open. Then 'cracked' if the chest was opened, else 'held'. */
export type LockStatus = 'open' | 'cracked' | 'held';

export type LockPublicState = {
  postId: string;
  number: number;
  difficulty: Difficulty;
  /** How many locks are open, which is also the 0-based index of the one being attacked. */
  tumbler: number;
  /** The parrot's clues for the lock being attacked. */
  clues: Clue[];
  status: LockStatus;
  openedAt: number;
  closesAt: number;
  /** When the chest came open, i.e. the last lock of the goal. */
  crackedAt: number | null;
  /** Codes possible when the current lock began, after the parrot's clues. */
  total: number;
  remaining: number;
  guessCount: number;
  cracker: Player | null;
  keyClue: KeyClue | null;
  /** Codes already public: every open lock, plus the last one once the day is over. */
  revealed: Code[];
};

export type Viewer = {
  name: string;
  snoovatarUrl: string | null;
  guessesUsed: number;
  guessesMax: number;
  streak: { current: number; best: number };
  /** Has posted today's result as a comment. */
  commented: boolean;
};

/** How far the crew got before. */
export type CrewHistory = {
  record: number;
  previous: { number: number; depth: number } | null;
};

export type InitResponse = {
  lock: LockPublicState;
  guesses: GuessRecord[];
  /** null when logged out. */
  viewer: Viewer | null;
  serverNow: number;
  next: { opensAt: number; slots: number; symbols: number } | null;
  crew: CrewHistory;
  subreddit: string | null;
  /** If this chest is over and a newer one is out: its post. */
  newer: string | null;
  /** Realtime channel for this lock. */
  channel: string;
};

export type GuessRequest = { tumbler: number; guess: Code };

export type GuessErrorCode =
  | 'LOGGED_OUT'
  | 'NO_GUESSES_LEFT'
  | 'DUPLICATE'
  | 'MALFORMED'
  | 'LOCK_CLOSED'
  | 'TUMBLER_MOVED'
  | 'SERVER';

export type GuessResponse =
  | { ok: true; record: GuessRecord; lock: LockPublicState; viewer: Viewer }
  | { ok: false; code: GuessErrorCode; message: string };

export type RealtimeMessage =
  | { type: 'guess_added'; record: GuessRecord }
  | {
      type: 'tumbler_cracked';
      tumbler: number;
      player: Player;
      code: Code;
      /** The lock behind it. */
      next: { clues: Clue[]; total: number };
      /** Set when this was the last lock of the goal. */
      crackedAt: number | null;
    }
  | { type: 'lock_closed'; status: 'cracked' | 'held'; codes: Code[] };

/** For the one-tap Reddit actions on the result card. */
export type ActionResponse = { ok: boolean };
