// Dev-only stand-in for the server, playing by the same rules: a chest in progress and a crew of
// fake players who keep guessing. Never bundled in production (see loadTransport).
//
//   ?day=fri          difficulty of that weekday (default wed)
//   ?goal=3           locks to open the chest (default 3)
//   ?seed=fresh       empty board   ?seed=late  one lock to go
//   ?state=opened     the chest is open, the locks keep coming
//   ?state=cracked|held|out|loggedout|error
//   ?speed=3000       ms between crew guesses (0 = silent crew)
//   ?new              a first-time player
import { CandidateSet } from '../../shared/candidates.ts';
import { difficultyFor, GUESSES_PER_DAY, sizeForWeekday } from '../../shared/difficulty.ts';
import { sameCode } from '../../shared/evaluate.ts';
import { applyGuess, openTumbler } from '../../shared/rules.ts';
import type { Code, GuessRecord, GuessResponse, LockPublicState, Player, RealtimeMessage, Viewer } from '../../shared/types.ts';
import { wait } from '../animation/spring.ts';
import type { RealtimeHandlers, Transport } from './transport.ts';

const CREW = ['yaa_plays', 'salty_dogfish', 'bilgewater', 'kraken_bait', 'mate_of_the_watch', 'redditor99', 'plank_enjoyer', 'ama_codes', 'grogmeister'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HOUR = 3_600_000;

export function createMockTransport(): Transport {
  const q = new URLSearchParams(location.search);
  const day = Math.max(0, DAYS.indexOf(q.get('day') ?? 'wed'));
  const state = q.get('state');
  const seed = q.get('seed');
  const speed = Number(q.get('speed') ?? 9000);

  const pick = (n: number) => Math.floor(Math.random() * n);
  const difficulty = { ...difficultyFor(day, null), goal: Number(q.get('goal') ?? 3) };
  const first = openTumbler(difficulty, 0, pick);
  const codes = [first.code];
  let candidates: CandidateSet = first.candidates;
  const guesses: GuessRecord[] = [];
  const me: Viewer = {
    name: 'you_there',
    snoovatarUrl: null,
    guessesUsed: 0,
    guessesMax: GUESSES_PER_DAY,
    streak: q.has('new') ? { current: 0, best: 0 } : { current: 6, best: 9 },
    commented: false,
  };
  let lock: LockPublicState = {
    postId: 't3_mock',
    number: 47,
    difficulty,
    tumbler: 0,
    clues: first.clues,
    status: 'open',
    openedAt: Date.now() - 41 * 60_000,
    closesAt: Date.now() + 7 * HOUR + 12 * 60_000,
    crackedAt: null,
    total: candidates.count,
    remaining: candidates.count,
    guessCount: 0,
    cracker: null,
    keyClue: null,
    revealed: [],
  };
  let handlers: RealtimeHandlers | null = null;
  const send = (msg: RealtimeMessage) => handlers?.onMessage(structuredClone(msg));

  function play(player: Player, guess: Code): GuessRecord {
    const before = lock;
    const { lock: next, record, opened } = applyGuess(lock, codes[lock.tumbler]!, candidates, guess, player, Date.now(), (i) => openTumbler(difficulty, i, pick));
    guesses.push(record);
    lock = next;
    send({ type: 'guess_added', record });
    if (opened) {
      codes.push(opened.code);
      candidates = opened.candidates;
      send({
        type: 'tumbler_cracked',
        tumbler: before.tumbler,
        player,
        code: next.revealed[before.tumbler]!,
        next: { clues: next.clues, total: next.total },
        crackedAt: before.crackedAt === null ? next.crackedAt : null,
      });
    }
    return record;
  }

  function close() {
    lock = { ...lock, status: lock.crackedAt !== null ? 'cracked' : 'held', revealed: codes.slice(), closesAt: Date.now() - 1000 };
    send({ type: 'lock_closed', status: lock.status as 'cracked' | 'held', codes: lock.revealed });
  }

  const known = (guess: Code) =>
    guesses.some((g) => g.tumbler === lock.tumbler && sameCode(g.guess, guess)) || lock.clues.some((c) => sameCode(c.guess, guess));
  const crewMember = (): Player => ({ name: CREW[pick(CREW.length)]!, snoovatarUrl: null });

  function crewGuess(smart = 0.8) {
    if (lock.status !== 'open') return;
    for (let attempt = 0; attempt < 20; attempt++) {
      const guess = Math.random() < smart ? candidates.nth(pick(candidates.count))! : Array.from({ length: difficulty.slots }, () => pick(difficulty.symbols));
      // Left alone, the fake crew never opens a lock by itself; that is for whoever is testing.
      if (sameCode(guess, codes[lock.tumbler]!) && !q.has('autocrack')) continue;
      if (!known(guess)) return void play(crewMember(), guess);
    }
  }
  const crewCrack = () => void play(crewMember(), codes[lock.tumbler]!);

  // Seed the board.
  const locksToOpen = state === 'cracked' || state === 'opened' ? difficulty.goal + 1 : seed === 'fresh' ? 0 : seed === 'late' ? difficulty.goal - 1 : state === 'held' ? 1 : 0;
  for (let i = 0; i < locksToOpen; i++) {
    crewGuess();
    crewCrack();
  }
  if (seed !== 'fresh') for (let i = 0; i < (seed === 'late' ? 2 : 1); i++) crewGuess(0.9);
  guesses.forEach((g, i) => (g.at = lock.openedAt + (i + 1) * 130_000));
  if (lock.crackedAt !== null) lock.crackedAt = lock.openedAt + 25 * 60_000;
  if (state === 'out') {
    for (let i = 0; i < 3; i++) {
      const g = candidates.nth(pick(candidates.count))!;
      if (!known(g) && !sameCode(g, codes[lock.tumbler]!)) play({ name: me.name, snoovatarUrl: null }, g);
    }
    me.guessesUsed = GUESSES_PER_DAY;
  }
  if (state === 'held' || state === 'cracked') close();
  console.info('[mock] code', JSON.stringify(codes.at(-1)));
  Object.assign(window, {
    mock: {
      get code() {
        return codes.at(-1);
      },
      play: (guess: Code) => play({ name: 'yaa_plays', snoovatarUrl: null }, guess),
      crew: crewGuess,
      crack: crewCrack,
      close,
    },
  });

  return {
    async init() {
      await wait(350);
      if (state === 'error') throw new Error('mock error');
      const { slots, symbols } = sizeForWeekday(day + 1);
      return structuredClone({
        lock,
        guesses,
        viewer: state === 'loggedout' ? null : me,
        serverNow: Date.now(),
        next: lock.status === 'open' ? { opensAt: lock.closesAt, slots, symbols } : null,
        channel: 'mock',
        crew: { record: 6, previous: { number: 46, depth: 4 } },
        subreddit: 'OneLockGame',
        newer: lock.status === 'open' ? null : 't3_newer',
      });
    },
    async comment() {
      await wait(500);
      if (q.has('actionsfail')) return false;
      return (me.commented = true);
    },
    async join() {
      await wait(400);
      return !q.has('actionsfail');
    },
    async guess(tumbler, guess): Promise<GuessResponse> {
      await wait(400);
      const refuse = (code: Extract<GuessResponse, { ok: false }>['code'], message: string): GuessResponse => ({ ok: false, code, message });
      if (lock.status !== 'open') return refuse('LOCK_CLOSED', "Time's up. This chest is closed.");
      if (tumbler !== lock.tumbler) return refuse('TUMBLER_MOVED', 'Someone just opened that lock. A new one is waiting.');
      if (me.guessesUsed >= me.guessesMax) return refuse('NO_GUESSES_LEFT', 'You are out of guesses today.');
      if (known(guess)) return refuse('DUPLICATE', 'That code is already on the board.');
      if (me.guessesUsed++ === 0) me.streak.current++;
      const record = play({ name: me.name, snoovatarUrl: null }, guess);
      return structuredClone({ ok: true, record, lock, viewer: me });
    },
    connect(_channel, h) {
      handlers = h;
      h.onConnect();
      const timer = speed > 0 ? setInterval(() => crewGuess(), speed) : 0;
      return () => {
        clearInterval(timer);
        handlers = null;
      };
    },
  };
}
