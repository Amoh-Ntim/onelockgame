// The captain. Knows every clip he can act, what he does when left alone in each mood, and
// how to get from one to the other. *When* he reacts is captainDirector's job.
import { type Mood, moodFor } from '../../shared/reactions.ts';
import { ClipPlayer, type Cue, cues, type Pose, type View } from './clipPlayer.ts';
import { CLIPS, type ClipId, loadClip, preloadClips } from './clipSource.ts';

export type Focus = 'player' | 'picker' | 'board' | 'counter' | 'chest';

/** 300 units tall in boots, standing on the anchor. */
export const CAPTAIN_VIEW: View = { w: 424, h: 334, ax: 176, ay: 322 };

/**
 * One-shots. The clips have six drawings each; holds and repeats are what make them land:
 * the belly keeps laughing, the finger wags more than once, the salute is held.
 */
const REACTIONS = {
  laugh: cues('captain.laugh', [[0, 100], [1, 120], [2, 190], [3, 170], [4, 150], [3, 160], [4, 150], [2, 200], [1, 130], [5, 200]]),
  wag: cues('captain.wag', [[0, 110], [1, 140], [2, 150], [3, 150], [4, 130], [2, 150], [3, 150], [4, 170], [5, 220]]),
  nod: cues('captain.nod', [[0, 130], [1, 150], [2, 150], [3, 300], [2, 140], [3, 260], [4, 190], [5, 220]]),
  gulp: cues('captain.gulp', [[0, 90], [1, 280], [2, 200], [3, 360], [4, 300], [5, 620]]),
  spit: cues('captain.spit', [[0, 150], [1, 300], [2, 220], [3, 460], [4, 420], [5, 360]]),
  gasp: cues('captain.gasp', [[0, 80], [1, 190], [2, 150], [3, 480], [4, 320], [5, 900]]),
  defeat: cues('captain.defeat', [[0, 280], [1, 260], [2, 280], [3, 340], [4, 320], [5, 1000]]),
  tip: cues('captain.tip', [[0, 180], [1, 160], [2, 240], [3, 800], [4, 240], [5, 380]]),
  toss: cues('captain.toss', [[0, 260], [1, 300], [2, 100], [3, 230], [4, 230], [5, 420]]),
  jig: cues('captain.jig', [[0, 150], ...Array.from({ length: 3 }, () => [[1, 130], [2, 170], [3, 130], [4, 170]] as const).flat(), [5, 260]]),
  bye: cues('captain.bye', [[0, 120], [1, 150], [2, 190], [3, 210], [2, 170], [3, 210], [2, 190], [1, 160], [5, 160]]),
  salute: cues('captain.salute', [[0, 140], [1, 140], [2, 150], [3, 850], [4, 190], [5, 240]]),
  sigh: cues('captain.sigh', [[0, 160], [1, 200], [2, 260], [3, 460], [4, 300], [5, 260]]),
} satisfies Record<string, Cue[]>;

export type ReactionName = keyof typeof REACTIONS;

/** When the hand lets go of the coins, measured from the start of `toss`. */
export const TOSS_RELEASE = 660;

/** What he does when nothing else is going on. */
export type Resting = 'mood' | 'beaten' | 'gloating';

/** The one drawing that says it all, for people who asked for less motion. */
const STILLS: Record<ReactionName, number> = { laugh: 2, wag: 2, nod: 3, gulp: 2, spit: 3, gasp: 3, defeat: 4, tip: 3, toss: 3, jig: 2, bye: 3, salute: 3, sigh: 3 };
const MOOD_STILL: Record<Mood, number> = { smug: 0, alert: 3, nervous: 2, sweating: 0, panicking: 3 };

const MOOD_CLIP: Record<Mood, ClipId> = {
  smug: 'captain.smug',
  alert: 'captain.alert',
  nervous: 'captain.nervous',
  sweating: 'captain.sweating',
  panicking: 'captain.panicking',
};

const rand = (from: number, to: number) => from + Math.random() * (to - from);

/** A rest, then the mood's own business. Rests get shorter as the code closes in. */
const MOOD_BEAT: Record<Mood, () => Cue[]> = {
  smug: () => cues('captain.smug', [[0, rand(900, 1800)], [1, 420], [2, 130], [1, 380], [3, 240], [4, 620], [5, rand(500, 1100)]]),
  alert: () => cues('captain.alert', [[0, rand(700, 1500)], [1, 170], [2, 340], [3, 360], [2, 300], [3, 380], [4, 180], [5, 260]]),
  nervous: () => cues('captain.nervous', [[0, rand(450, 1000)], [1, 190], [2, 300], [3, 240], [2, 260], [3, 240], [4, 220], [5, 240]]),
  sweating: () => cues('captain.sweating', [[0, rand(500, 1100)], [1, 260], [2, 420], [3, 620], [4, 260], [5, 360]]),
  panicking: () => cues('captain.panicking', [[0, rand(250, 600)], [1, 150], [2, 130], [3, 120], [2, 120], [3, 120], [4, 120], [2, 120], [3, 130], [5, 260]]),
};

/** Things he does now and then instead. Chest ones need the real chest out of the way. */
const ASIDES: Record<Mood, readonly { clip: ClipId; order: Parameters<typeof cues>[1] }[]> = {
  smug: [
    { clip: 'captain.polish-ring', order: [[0, 300], [1, 220], [2, 200], [3, 200], [2, 200], [3, 220], [4, 800], [5, 320]] },
    { clip: 'captain.pat-chest', order: [[0, 320], [1, 200], [2, 180], [3, 260], [2, 170], [4, 260], [2, 170], [3, 300], [5, 340]] },
    { clip: 'captain.yawn', order: [[0, 220], [1, 220], [2, 320], [3, 620], [4, 280], [5, 260]] },
    { clip: 'captain.blink', order: [[0, 700], [1, 90], [2, 110], [3, 90], [4, 500]] },
  ],
  alert: [
    { clip: 'captain.drum-fingers', order: [[0, 300], [1, 150], [2, 160], [3, 150], [4, 160], [1, 150], [2, 160], [3, 150], [4, 160], [5, 420]] },
    { clip: 'captain.focus', order: [[0, 380], [1, 320], [2, 260], [3, 420], [4, 520], [5, 300]] },
    { clip: 'captain.sigh', order: [[0, 180], [1, 200], [2, 260], [3, 460], [4, 300], [5, 260]] },
  ],
  nervous: [{ clip: 'captain.focus', order: [[0, 180], [3, 260], [4, 340], [0, 200], [4, 320], [5, 200]] }],
  sweating: [{ clip: 'captain.hug-chest', order: [[0, 320], [1, 200], [2, 260], [3, 520], [4, 700], [3, 420], [5, 900], [2, 220], [1, 180]] }],
  panicking: [{ clip: 'captain.sit-chest', order: [[0, 320], [1, 240], [2, 300], [3, 520], [4, 900], [3, 420], [4, 700], [2, 240], [1, 200]] }],
};

const GLANCE = cues('captain.focus', [[0, 240], [3, 220], [4, 520], [3, 180], [5, 200]]);

/** Fetch order after his first drawing is up: common reactions first. */
const LATER: ClipId[] = [
  ...(['wag', 'nod', 'gulp', 'laugh', 'spit', 'gasp', 'defeat', 'tip', 'toss', 'bye', 'salute', 'sigh', 'jig', 'count-coins'] as const).map((n) => `captain.${n}` as const),
  ...Object.values(MOOD_CLIP),
];

export class CaptainActor {
  /** Told when he is, or stops being, drawn together with a chest of his own. */
  onComposite: ((on: boolean) => void) | null = null;
  /** Off while the real chest is busy opening. */
  mayUseChest: () => boolean = () => true;

  private readonly player: ClipPlayer;
  private mood: Mood = 'smug';
  private tension = 0;
  private resting: Resting = 'mood';
  private reacting: (() => void) | null = null;
  private turn = 0;
  private beats = 0;
  private lastAside = '';
  private lastGlance = 0;
  private reduced = false;
  private composite = false;
  private popAt = -10;
  private clock = 0;
  private destroyed = false;

  constructor(canvas: HTMLCanvasElement, onReady: () => void, opts: { preload: boolean } = { preload: true }) {
    this.player = new ClipPlayer(canvas, CAPTAIN_VIEW);
    this.player.pose = this.pose;
    this.player.onCue = (cue) => {
      const on = 'chest' in CLIPS[cue.clip];
      if (on === this.composite) return;
      this.composite = on;
      this.onComposite?.(on);
    };
    // Let the first setTension decide which mood to fetch.
    queueMicrotask(async () => {
      await loadClip(MOOD_CLIP[this.mood]);
      if (this.destroyed) return;
      onReady();
      this.idle();
      if (opts.preload) await preloadClips(LATER);
    });
  }

  setTension(value: number, _instant = false) {
    this.tension = value;
    const next = moodFor(value);
    if (next === this.mood) return;
    this.mood = next;
    // A new mood shows itself before any aside.
    this.beats = 0;
    void loadClip(MOOD_CLIP[next]);
    if (!this.reacting && this.resting === 'mood') this.idle();
  }

  setResting(resting: Resting) {
    if (this.resting === resting) return;
    this.resting = resting;
    if (!this.reacting) this.idle();
  }

  setReducedMotion(reduced: boolean) {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    if (!this.reacting) this.idle();
  }

  /** Something over there is worth a look. Only bothers when he is at ease, and not constantly. */
  setFocus(target: Focus) {
    const calm = this.resting === 'mood' && (this.mood === 'smug' || this.mood === 'alert');
    if (target === 'player' || this.reacting || this.composite || this.reduced || !calm) return;
    if (performance.now() - this.lastGlance < 14_000) return;
    this.lastGlance = performance.now();
    const turn = ++this.turn;
    void this.player.play(GLANCE).then(() => this.turn === turn && this.idle());
  }

  /** Plays a one-shot, then settles back. Resolves when it is over or cut short. */
  react(name: ReactionName): Promise<void> {
    this.interrupt();
    const turn = ++this.turn;
    const list: Cue[] = REACTIONS[name];
    const still = { clip: list[0]!.clip, frame: STILLS[name], ms: list.reduce((n, c) => n + c.ms, 0) };
    this.popAt = this.clock;
    return new Promise((resolve) => {
      this.reacting = resolve;
      void this.player.play(this.reduced ? [still] : list).then(() => {
        if (this.turn !== turn) return;
        this.reacting = null;
        this.idle();
        resolve();
      });
    });
  }

  /** Cuts the current one-shot short, so something more important can start. */
  interrupt() {
    const done = this.reacting;
    this.reacting = null;
    this.turn++;
    if (done) {
      this.idle();
      done();
    }
  }

  destroy() {
    this.destroyed = true;
    this.player.destroy();
    this.reacting?.();
  }

  private idle() {
    if (this.destroyed) return;
    const turn = ++this.turn;
    void this.player.play(this.nextBeat()).then(() => {
      if (this.turn === turn) this.idle();
    });
  }

  private nextBeat(): Cue[] {
    if (this.reduced) {
      if (this.resting === 'beaten') return [{ clip: 'captain.tip', frame: 5, ms: 60_000 }];
      if (this.resting === 'gloating') return [{ clip: 'captain.count-coins', frame: 4, ms: 60_000 }];
      return [{ clip: MOOD_CLIP[this.mood], frame: MOOD_STILL[this.mood], ms: 60_000 }];
    }
    this.beats++;
    if (this.resting === 'beaten') {
      return this.beats % 3 === 0 ? cues('captain.sigh', [[0, 700], [1, 220], [2, 260], [3, 520], [4, 320], [5, 400]]) : cues('captain.tip', [[5, rand(1600, 2600)]]);
    }
    if (this.resting === 'gloating') {
      return this.beats % 4 === 0 ? REACTIONS.jig : cues('captain.count-coins', [[0, 420], [1, 320], [2, 560], [3, 340], [4, 620], [5, 360]]);
    }
    // Two or three rounds of the mood, then an aside.
    if (this.beats % 3 === 0) {
      const options = ASIDES[this.mood].filter((a) => a.clip !== this.lastAside && (!('chest' in CLIPS[a.clip]) || this.mayUseChest()));
      const aside = options[Math.floor(Math.random() * options.length)];
      this.lastAside = aside?.clip ?? '';
      if (aside) return cues(aside.clip, aside.order);
    }
    return MOOD_BEAT[this.mood]();
  }

  /** Breathing, and a small bounce when a reaction lands. The acting itself is in the drawings. */
  private pose = (seconds: number): Pose => {
    this.clock = seconds;
    if (this.reduced || this.composite) return { scaleX: 1, scaleY: 1, lift: 0 };
    const breath = Math.sin(seconds * (1.7 + this.tension * 2.6)) * (0.004 + this.tension * 0.004);
    const t = seconds - this.popAt;
    const pop = t < 0.7 ? -0.045 * Math.exp(-t * 7) * Math.cos(t * 19) : 0;
    const sy = 1 + breath + pop;
    return { scaleX: 1 - (breath + pop) * 0.6, scaleY: sy, lift: 0 };
  };
}
