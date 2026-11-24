// Dev-only stand-in for the server: a half-cracked lock and a crew of fake players who
// keep guessing. Never bundled in production (see loadTransport).
//
//   ?day=fri          difficulty of that weekday (default wed)
//   ?seed=fresh       empty board   ?seed=late  almost cracked
//   ?state=cracked|held|out|loggedout|error
//   ?speed=3000       ms between crew guesses (0 = silent crew)
//   ?new              a first-time player (shows onboarding)
import { CandidateSet } from '../../shared/candidates.ts';
import { difficultyForWeekday, GUESSES_PER_DAY, possibleCodes } from '../../shared/difficulty.ts';
import { evaluateGuess, sameCode } from '../../shared/evaluate.ts';
import { eliminationRatio, reactionTier } from '../../shared/reactions.ts';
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

  const difficulty = difficultyForWeekday(day);
  const total = possibleCodes(difficulty);
  const codes = Array.from({ length: difficulty.tumblers }, () =>
    Array.from({ length: difficulty.slots }, () => Math.floor(Math.random() * difficulty.symbols)),
  );
  let candidates = new CandidateSet(difficulty);
  const guesses: GuessRecord[] = [];
  const me: Viewer = { name: 'you_there', snoovatarUrl: null, guessesUsed: 0, guessesMax: GUESSES_PER_DAY, streak: q.has('new') ? { current: 0, best: 0 } : { current: 6, best: 9 } };
  const lock: LockPublicState = {
    postId: 't3_mock',
    number: 47,
    difficulty,
    tumbler: 0,
    status: 'open',
    openedAt: Date.now() - 41 * 60_000,
    closesAt: Date.now() + 7 * HOUR + 12 * 60_000,
    crackedAt: null,
    total,
    remaining: total,
    guessCount: 0,
    cracker: null,
    keyClue: null,
    revealed: [],
  };
  let handlers: RealtimeHandlers | null = null;
  const send = (msg: RealtimeMessage) => handlers?.onMessage(structuredClone(msg));

  function play(player: Player, guess: Code): GuessRecord {
    const code = codes[lock.tumbler]!;
    const before = candidates.count;
    const wasted = !candidates.has(guess);
    const feedback = evaluateGuess(code, guess);
    candidates.filter(guess, feedback);
    const after = candidates.count;
    const cracked = feedback.exact === difficulty.slots;
    const ratio = eliminationRatio(before, after);
    const best = lock.keyClue ? eliminationRatio(lock.keyClue.before, lock.keyClue.after) : 0;
    const isKeyClue = !cracked && !wasted && ratio > best;
    const record: GuessRecord = {
      id: guesses.length + 1,
      tumbler: lock.tumbler,
      guess,
      feedback,
      player,
      at: Date.now(),
      remainingBefore: before,
      remainingAfter: after,
      tier: reactionTier({ before, after, wasted, isKeyClue, cracked }),
      wasted,
      isKeyClue,
    };
    guesses.push(record);
    lock.guessCount = record.id;
    lock.remaining = after;
    if (isKeyClue) lock.keyClue = { guessId: record.id, player, before, after };
    send({ type: 'guess_added', record });
    if (cracked) {
      lock.revealed.push(code);
      if (lock.tumbler + 1 < difficulty.tumblers) {
        const opened = lock.tumbler++;
        candidates = new CandidateSet(difficulty);
        lock.remaining = total;
        send({ type: 'tumbler_cracked', tumbler: opened, player, code });
      } else {
        lock.status = 'cracked';
        lock.crackedAt = Date.now();
        lock.cracker = player;
        send({ type: 'chest_cracked', cracker: player, keyClue: lock.keyClue, totalGuesses: lock.guessCount, crackedAt: lock.crackedAt, codes: lock.revealed });
      }
    }
    return record;
  }

  const tried = (guess: Code) => guesses.some((g) => g.tumbler === lock.tumbler && sameCode(g.guess, guess));

  function crewGuess(smart = 0.8) {
    if (lock.status !== 'open') return;
    const player = { name: CREW[Math.floor(Math.random() * CREW.length)]!, snoovatarUrl: null };
    for (let attempt = 0; attempt < 20; attempt++) {
      const guess =
        Math.random() < smart
          ? candidates.nth(Math.floor(Math.random() * candidates.count))!
          : Array.from({ length: difficulty.slots }, () => Math.floor(Math.random() * difficulty.symbols));
      // The fake crew never opens the last tumbler by itself; that is for whoever is testing.
      if (sameCode(guess, codes[lock.tumbler]!) && !(state === 'cracked' || q.has('autocrack'))) continue;
      if (!tried(guess)) return void play(player, guess);
    }
  }

  // Seed the board.
  const target = seed === 'fresh' ? total : seed === 'late' ? 6 : total ** 0.62;
  for (let i = 0; i < 30 && candidates.count > target; i++) crewGuess(0.7);
  guesses.forEach((g, i) => (g.at = lock.openedAt + (i + 1) * 130_000));
  if (state === 'cracked') while (lock.status === 'open') play({ name: 'yaa_plays', snoovatarUrl: null }, codes[lock.tumbler]!);
  if (state === 'held') {
    lock.status = 'held';
    lock.revealed = codes;
    lock.closesAt = Date.now() - 1000;
  }
  if (state === 'out') me.guessesUsed = GUESSES_PER_DAY;
  console.info('[mock] codes', JSON.stringify(codes));
  Object.assign(window, {
    mock: {
      codes,
      play: (guess: Code) => play({ name: 'yaa_plays', snoovatarUrl: null }, guess),
      crew: crewGuess,
      hold() {
        lock.status = 'held';
        lock.revealed = codes;
        send({ type: 'lock_held', codes });
      },
    },
  });

  return {
    async init() {
      await wait(350);
      if (state === 'error') throw new Error('mock error');
      const tomorrow = difficultyForWeekday(day + 1);
      return structuredClone({
        lock,
        guesses,
        viewer: state === 'loggedout' ? null : me,
        serverNow: Date.now(),
        next: { opensAt: lock.status === 'held' ? Date.now() + 5 * HOUR : lock.closesAt, difficulty: tomorrow },
        channel: 'mock',
      });
    },
    async guess(tumbler, guess): Promise<GuessResponse> {
      await wait(400);
      const refuse = (code: Extract<GuessResponse, { ok: false }>['code'], message: string): GuessResponse => ({ ok: false, code, message });
      if (lock.status !== 'open') return refuse('LOCK_CLOSED', 'This lock is already closed.');
      if (tumbler !== lock.tumbler) return refuse('TUMBLER_MOVED', 'Someone just opened that tumbler.');
      if (me.guessesUsed >= me.guessesMax) return refuse('NO_GUESSES_LEFT', 'You are out of guesses today.');
      if (tried(guess)) return refuse('DUPLICATE', 'Someone already tried that code.');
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
