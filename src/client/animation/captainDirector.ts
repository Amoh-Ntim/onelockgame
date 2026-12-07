// The one place where game events become acting: captain, parrot, chest, speech, effects.
import { type Mood, moodFor, tensionFor } from '../../shared/reactions.ts';
import type { GuessRecord, LockPublicState, ReactionTier } from '../../shared/types.ts';
import type { ChestState } from '../components/Chest.tsx';
import type { ParrotPose } from '../components/Parrot.tsx';
import type { GameEvent } from '../hooks/gameStore.ts';
import { coach } from '../practice/practiceEngine.ts';
import { evidenceFor } from '../../shared/rules.ts';
import { type CaptainActor, type Focus, type ReactionName, type Resting, TOSS_RELEASE } from './captainActor.ts';
import type { StageEffects } from './effects.ts';
import { wait } from './spring.ts';

export type Show = {
  line: string;
  squawk: string | null;
  parrot: ParrotPose;
  chest: ChestState;
  /** A streak medal is hanging on stage. */
  medal: boolean;
  /** Name on the winner's flag, once it unfurls. */
  flag: string | null;
  tension: number;
  /** Goes true when the day's closing act is over. */
  finished: boolean;
  /** Goes true when he has said goodbye to a player who is out of guesses. */
  farewell: boolean;
};

type Act = { priority: number; run: () => Promise<void> };

const REACTION: Record<Exclude<ReactionTier, 'crack'>, ReactionName> = {
  wasted: 'laugh',
  weak: 'wag',
  decent: 'nod',
  strong: 'gulp',
  keyClue: 'spit',
};

const PARROT: Record<Exclude<ReactionTier, 'crack'>, ParrotPose> = {
  wasted: 'cackle',
  weak: 'side-eye',
  decent: 'perched',
  strong: 'startled',
  keyClue: 'falling',
};

const GREETING: Record<Mood, string[]> = {
  smug: ["Three guesses each. I only need you all to be wrong.", 'That parrot tells you lies. Mostly.'],
  alert: ['You lot have been busy. Show me what you have.', "Hmm. Someone's been taking notes."],
  nervous: ["Is it warm out here? It's warm out here.", "You're getting close. I don't care for it."],
  sweating: ['Nothing to see here! Move along!', "Whoever's counting codes, kindly stop."],
  panicking: ['No, no, no. Not the chest.', "Don't touch anything. Please."],
};

const MINE: Record<Exclude<ReactionTier, 'crack'>, string[]> = {
  wasted: ['Ha! That code was dead before you touched it.', 'Oh, that is precious. The board already ruled it out.'],
  weak: ['Arr, not even close.', 'You tickled the lock. It liked it.'],
  decent: ['Hmm. Not bad, for a landlubber.', "Aye, that narrows it. I'll allow it."],
  strong: ['Easy now! That one cut deep.', 'Who told you to be good at this?'],
  keyClue: ['Pfffft! Best clue of the day, and it had to be you!', 'My drink! My lock! What have you done?'],
};

const THEIRS: Record<Exclude<ReactionTier, 'crack'>, string[]> = {
  wasted: ["Ha! {name} tried a code that can't work.", '{name}, the clues are right there. Read them.'],
  weak: ['{name} barely scratched the brass.', 'A fine swing from {name}. At nothing.'],
  decent: ['{name} has a head on their shoulders.', 'Hmm. Keep an eye on {name}.'],
  strong: ['Somebody stop {name}.', "{name}, that's quite enough of that."],
  keyClue: ['Pfffft! {name}, where did that come from?', '{name} just cost me my drink and half my sleep.'],
};

const IDLE: Record<Mood, string[]> = {
  smug: ['Take your time. The gold is in no hurry.', 'I polished that lock myself, you know.'],
  alert: ['Thinking, are we? Dangerous habit.'],
  nervous: ['You went quiet. I dislike quiet.'],
  sweating: ["Perhaps a nap? You look tired. Let's all nap."],
  panicking: ['Still time to talk about this like gentlefolk!'],
};

export class CaptainDirector {
  private show: Show;
  private listeners = new Set<() => void>();
  private captain: CaptainActor | null = null;
  private effects: StageEffects | null = null;
  private stage: HTMLElement | null = null;
  private queue: Act[] = [];
  private running = false;
  private stopped = false;
  private resting: Resting = 'mood';
  private lastLine = '';
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private squawkTimer: ReturnType<typeof setTimeout> | undefined;
  private parrotTimer: ReturnType<typeof setTimeout> | undefined;
  private history: GuessRecord[] = [];
  private lock: LockPublicState | null = null;
  /** The next reaction to the player's own guess explains the answer instead of teasing. */
  private coachNext = false;
  /** Mid-lesson. Other people's guesses and idle chatter must not talk over it. */
  private teaching = false;
  private readonly practice: boolean;

  constructor(opts: { practice: boolean }) {
    this.practice = opts.practice;
    this.show = { line: 'Ahoy there! Mind the paintwork.', squawk: null, parrot: 'perched', chest: 'closed', medal: false, flag: null, tension: 0, finished: false, farewell: false };
  }

  getShow = () => this.show;

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };

  private set(patch: Partial<Show>) {
    this.show = { ...this.show, ...patch };
    this.listeners.forEach((l) => l());
  }

  // ---- wiring ---------------------------------------------------------------

  bindCaptain(captain: CaptainActor | null) {
    this.captain = captain;
    if (!captain) return;
    captain.setTension(this.show.tension, true);
    captain.setResting(this.resting);
  }

  bindStage(stage: HTMLElement | null, effects: StageEffects | null) {
    this.stage = stage;
    this.effects = effects;
  }

  start() {
    this.stopped = false;
    this.armIdle();
  }

  stop() {
    this.stopped = true;
    this.queue = [];
    clearTimeout(this.idleTimer);
    clearTimeout(this.squawkTimer);
    clearTimeout(this.parrotTimer);
  }

  /** Sets the scene for a lock we have just arrived at, with no performance. */
  open(lock: LockPublicState, guesses: GuessRecord[], opts: { outOfGuesses: boolean }) {
    this.lock = lock;
    this.history = [...guesses];
    this.queue = [];
    this.teaching = false;
    this.coachNext = false;
    const tension = lock.status === 'open' ? tensionFor(lock.remaining, lock.total) : lock.status === 'cracked' ? 1 : 0;
    const open = lock.crackedAt !== null;
    this.set({ tension, chest: 'closed', medal: false, flag: null, finished: lock.status !== 'open', farewell: false, parrot: 'perched', squawk: null });
    this.captain?.setTension(tension, true);
    this.rest('mood');
    if (open) this.set({ chest: 'opened' });
    if (lock.status === 'cracked') {
      this.set({ flag: lock.cracker?.name ?? null });
      this.rest('beaten');
      this.say(`Cleaned out, ${lock.tumbler} locks deep. I have had better days.`);
    } else if (lock.status === 'held') {
      this.rest('gloating');
      this.say('Still locked! Better luck next time, my dears.');
    } else if (this.practice) {
      this.say('A practice lock, just us two. Guess as often as you like.');
    } else if (opts.outOfGuesses) {
      this.say("You're out of guesses, but do stay and watch me suffer.");
    } else if (open) {
      this.say('So you opened it. You will never find the bottom.');
    } else {
      this.say(this.pick(GREETING[moodFor(tension)]));
    }
  }

  // ---- inputs ---------------------------------------------------------------

  focus(target: Focus) {
    this.captain?.setFocus(target);
    this.armIdle();
  }

  handle(e: GameEvent) {
    this.armIdle();
    if (e.type !== 'guess') this.lock = e.lock;
    if (this.teaching) {
      // open() catches up on these when the lesson is over. The player's own guess ends it.
      if (e.type === 'tumbler' || (e.type === 'guess' && !e.mine)) {
        if (e.type === 'guess') this.history.push(e.record);
        return;
      }
      this.teaching = false;
    }
    switch (e.type) {
      case 'guess':
        this.history.push(e.record);
        // A guess that opens something is acted out by the event that follows it.
        if (e.record.tier === 'crack') return this.setTension(1);
        return this.enqueue(e.mine ? 3 : e.record.tier === 'keyClue' ? 2 : 1, () => this.playGuess(e));
      case 'tumbler':
        return this.enqueue(5, () => this.playTumbler(e.mine ? 'You' : (e.player?.name ?? 'Someone'), e.lock));
      case 'cracked':
        this.dropEverything();
        return this.enqueue(9, () => this.playCracked(e.lock));
      case 'closed':
        this.dropEverything();
        return this.enqueue(9, () => this.playClosed(e.lock));
    }
  }

  /** Says a hint in passing. It stays up until the player moves on. */
  guide(line: string, reaction?: ReactionName) {
    this.teaching = true;
    this.coachNext = true;
    this.say(line);
    if (reaction) void this.react(reaction);
  }

  /** Onboarding: say a line and act it, now, dropping whatever came before. */
  teach(line: string, reaction: ReactionName) {
    this.queue = [];
    this.teaching = true;
    this.say(line);
    void this.react(reaction);
  }

  outOfGuesses() {
    this.enqueue(4, async () => {
      this.say('That was your last guess. Come back tomorrow, matey!');
      await this.react('bye');
      this.set({ farewell: true });
    });
  }

  streak(days: number) {
    this.enqueue(4, async () => {
      this.parrot('medal-flight', 2700);
      this.say(`${days} days in a row! Even I salute that.`);
      const box = this.stage?.getBoundingClientRect();
      const salute = this.react('salute');
      // He lets go of the medal as he swings back to the perch.
      await wait(1500);
      this.set({ medal: true });
      if (box) this.effects?.sparkle(box.left + box.width * 0.6, box.top + box.height * 0.42, 14);
      await salute;
      await wait(1300);
      this.set({ medal: false });
    });
  }

  // ---- acts -----------------------------------------------------------------

  private async playGuess({ record, mine, remaining, total }: Extract<GameEvent, { type: 'guess' }>) {
    const tier = record.tier as Exclude<ReactionTier, 'crack'>;
    this.captain?.setFocus(mine ? 'counter' : 'board');
    this.squawk(record);
    // The parrot gets his line in first.
    await wait(mine ? 850 : 650);
    if (this.stopped) return;
    this.setTension(tensionFor(remaining, total));
    if (tier !== 'decent') this.parrot(PARROT[tier], tier === 'keyClue' ? 2500 : 1600);
    if (tier === 'keyClue') this.effects?.shake(this.stage, 5);
    if (tier === 'strong' || tier === 'keyClue') this.flashChest();
    const explain = this.practice || (mine && this.coachNext);
    if (mine) this.coachNext = false;
    const line =
      explain && this.lock
        ? coach(record, evidenceFor(this.lock, this.history, record.tumbler, record.id))
        : this.pick((mine ? MINE : THEIRS)[tier]).replace('{name}', record.player.name);
    this.say(line);
    await this.react(REACTION[tier]);
    this.captain?.setFocus('player');
  }

  private async playTumbler(name: string, lock: LockPublicState) {
    const deep = lock.crackedAt !== null;
    const box = this.chestBox();
    if (deep) {
      // The chest stands open already: a spill of coins instead of a slam.
      if (box) this.effects?.coins(box.x, box.y, 16, 0.75);
    } else {
      this.set({ chest: 'slam' });
      if (box) this.effects?.sparkle(box.x, box.y, 18);
    }
    this.parrot('startled', 1600);
    const left = lock.difficulty.goal - lock.tumbler;
    this.say(
      deep
        ? `${name} opened another! ${lock.tumbler} deep. How far down does this thing go?`
        : `${name} opened a lock! ${left === 1 ? 'Only one left' : `Still ${left} to go`}, though.`,
    );
    const gasp = this.react('gasp');
    // The lid hits the box.
    await wait(760);
    this.effects?.shake(this.stage, deep ? 4 : 7);
    await gasp;
    if (this.show.chest === 'slam') this.set({ chest: 'closed' });
    if (lock.clues.length) this.say('And there goes the parrot again, telling you everything.');
    this.setTension(tensionFor(lock.remaining, lock.total));
  }

  private async playCracked(lock: LockPublicState) {
    const name = lock.cracker?.name ?? 'Somebody';
    const solo = this.practice;
    this.setTension(1);
    this.captain?.setFocus('chest');
    this.say('No. No! Not the last pin!');
    this.parrot('startled', 1600);
    this.set({ chest: 'charge' });
    await wait(700);
    if (this.stopped) return;
    const defeat = this.react('defeat');
    this.set({ chest: 'open' });
    // The lid is up on the third drawing.
    await wait(740);
    this.effects?.shake(this.stage, 9);
    const box = this.chestBox();
    if (box) this.effects?.coins(box.x, box.y, 52);
    this.parrot('startled', 1600);
    await wait(260);
    this.set({ chest: 'opened', flag: solo ? 'You cracked it' : name });
    this.say('My treasure. My beautiful treasure.');
    await defeat;
    if (this.stopped) return;
    this.rest('beaten');
    this.say(solo ? 'Hat off to you. You are ready for the real one.' : `Hat off to you, ${name}. Well played.`);
    await this.react('tip');
    if (this.stopped) return;
    this.say(solo ? 'Here, for your trouble.' : 'Take it, the whole crew of you!');
    const toss = this.react('toss');
    await wait(TOSS_RELEASE);
    const stage = this.stage?.getBoundingClientRect();
    if (stage) this.effects?.toss(stage.left + stage.width * 0.48, stage.top + stage.height * 0.35);
    await toss;
    if (solo) return this.set({ finished: true });
    // The gold is out, but the day goes on.
    this.set({ flag: null });
    this.rest('mood');
    this.parrot('squawk', 1600);
    this.say("Keep it! There's a false bottom, and you'll never get past that.");
    this.setTension(tensionFor(lock.remaining, lock.total));
    await this.react('wag');
  }

  private async playClosed(lock: LockPublicState) {
    if (lock.status === 'cracked') {
      this.rest('beaten');
      this.say(`Time! You got ${lock.tumbler} locks deep. My compliments, the lot of you.`);
      await this.react('tip');
    } else {
      this.setTension(0);
      this.rest('gloating');
      this.parrot('squawk', 2600);
      this.say('Time! Still locked! Still rich!');
      await this.react('jig');
      this.say('Better luck next time, my dears.');
    }
    this.set({ finished: true });
  }

  // ---- helpers --------------------------------------------------------------

  private dropEverything() {
    this.queue = [];
    this.captain?.interrupt();
    this.set({ squawk: null });
  }

  private enqueue(priority: number, run: Act['run']) {
    this.queue.push({ priority, run });
    // In a busy thread, skip the least interesting reactions instead of falling behind.
    while (this.queue.length > 3) {
      let drop = 0;
      this.queue.forEach((a, i) => {
        if (a.priority < this.queue[drop]!.priority) drop = i;
      });
      if (this.queue[drop]!.priority >= 4) break;
      this.queue.splice(drop, 1);
    }
    void this.pump();
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length && !this.stopped) await this.queue.shift()!.run();
    } finally {
      this.running = false;
      this.armIdle();
    }
  }

  private react(name: ReactionName): Promise<void> {
    // He stops animating while off screen; the show must not wait for him forever.
    return this.captain ? Promise.race([this.captain.react(name), wait(4500)]) : wait(1200);
  }

  private rest(resting: Resting) {
    this.resting = resting;
    this.captain?.setResting(resting);
  }

  private setTension(tension: number) {
    this.set({ tension });
    this.captain?.setTension(tension);
  }

  private say(line: string) {
    this.lastLine = line;
    this.set({ line });
  }

  private pick(options: string[]): string {
    const fresh = options.filter((o) => o !== this.lastLine);
    return fresh[Math.floor(Math.random() * fresh.length)] ?? options[0]!;
  }

  private squawk({ feedback: { exact, close } }: GuessRecord) {
    const parts = [exact && `${exact} exact`, close && `${close} close`].filter(Boolean);
    this.parrot('squawk', 1300);
    this.set({ squawk: parts.length ? `${parts.join(', ')}!` : 'Nothing!' });
    clearTimeout(this.squawkTimer);
    this.squawkTimer = setTimeout(() => this.set({ squawk: null }), 1500);
  }

  private parrot(pose: ParrotPose, ms: number) {
    this.set({ parrot: pose });
    clearTimeout(this.parrotTimer);
    this.parrotTimer = setTimeout(() => this.set({ parrot: this.show.tension > 0.75 ? 'side-eye' : 'perched' }), ms);
  }

  private flashChest() {
    if (this.show.chest !== 'closed') return;
    this.set({ chest: 'charge' });
    setTimeout(() => {
      if (this.show.chest === 'charge' && !this.show.flag) this.set({ chest: 'closed' });
    }, 900);
  }

  private chestBox() {
    const r = this.stage?.querySelector('.chest')?.getBoundingClientRect();
    return r && { x: r.left + r.width / 2, y: r.top + r.height * 0.45 };
  }

  private armIdle() {
    clearTimeout(this.idleTimer);
    if (this.stopped) return;
    this.idleTimer = setTimeout(() => void this.idle(), 11_000 + Math.random() * 6_000);
  }

  private async idle() {
    if (this.stopped || this.running || this.teaching || this.resting !== 'mood') return;
    const mood = moodFor(this.show.tension);
    this.captain?.setFocus('player');
    this.parrot('preening', 2200);
    if (!this.practice && !this.running && Math.random() < 0.6) this.say(this.pick(IDLE[mood]));
    this.armIdle();
  }
}
