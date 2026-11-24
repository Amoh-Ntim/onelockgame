// In-memory stand-in for Devvit's Redis. Unlike the official mock it really enforces WATCH, and it
// can fail in each way the real one might: by throwing, by answering with nothing, or by saving and
// then losing the reply.
import type { Db, Tx } from '../src/server/core/db.ts';

export type Clash = 'throw' | 'empty';

export class FakeRedis {
  strings = new Map<string, string>();
  hashes = new Map<string, Map<string, string>>();
  versions = new Map<string, number>();
  clashes = 0;
  /** The next exec() saves, then throws as if the connection dropped. */
  loseNextReply = false;
  /** The next exec() throws without saving anything. */
  failNext = 0;
  readonly clash: Clash;

  constructor(clash: Clash = 'throw') {
    this.clash = clash;
  }

  /** Every command takes a moment, so concurrent callers interleave. */
  private tick = () => new Promise<void>((r) => setImmediate(r));
  private touch = (k: string) => this.versions.set(k, (this.versions.get(k) ?? 0) + 1);

  private put = {
    set: (k: string, v: string) => {
      this.strings.set(k, v);
      this.touch(k);
      return 'OK';
    },
    hSet: (k: string, f: Record<string, string>) => {
      const h = this.hashes.get(k) ?? new Map<string, string>();
      this.hashes.set(k, h);
      let added = 0;
      for (const [n, v] of Object.entries(f)) {
        if (!h.has(n)) added++;
        h.set(n, v);
      }
      this.touch(k);
      return added;
    },
  };

  get db(): Db {
    const self = this;
    const db = {
      async get(k: string) {
        await self.tick();
        return self.strings.get(k);
      },
      async set(k: string, v: string) {
        await self.tick();
        return self.put.set(k, v);
      },
      async mGet(ks: string[]) {
        await self.tick();
        return ks.map((k) => self.strings.get(k) ?? null);
      },
      async incrBy(k: string, n: number) {
        await self.tick();
        const v = Number(self.strings.get(k) ?? 0) + n;
        self.put.set(k, String(v));
        return v;
      },
      async hGet(k: string, f: string) {
        await self.tick();
        return self.hashes.get(k)?.get(f);
      },
      async hGetAll(k: string) {
        await self.tick();
        return Object.fromEntries(self.hashes.get(k) ?? []);
      },
      async hSet(k: string, f: Record<string, string>) {
        await self.tick();
        return self.put.hSet(k, f);
      },
      async hSetNX(k: string, f: string, v: string) {
        await self.tick();
        if (self.hashes.get(k)?.has(f)) return 0;
        self.put.hSet(k, { [f]: v });
        return 1;
      },
      async hDel(k: string, fs: string[]) {
        await self.tick();
        fs.forEach((f) => self.hashes.get(k)?.delete(f));
        return fs.length;
      },
      async watch(...ks: string[]) {
        await self.tick();
        const seen = ks.map((k) => [k, self.versions.get(k) ?? 0] as const);
        const queued: (() => unknown)[] = [];
        const tx = {
          async multi() {},
          async unwatch() {
            return tx;
          },
          async set(k: string, v: string) {
            queued.push(() => self.put.set(k, v));
            return tx;
          },
          async hSet(k: string, f: Record<string, string>) {
            queued.push(() => self.put.hSet(k, f));
            return tx;
          },
          async exec() {
            await self.tick();
            if (self.failNext > 0) {
              self.failNext--;
              throw new Error('connection refused');
            }
            if (seen.some(([k, v]) => (self.versions.get(k) ?? 0) !== v)) {
              self.clashes++;
              if (self.clash === 'throw') throw new Error('redis: transaction failed');
              return [];
            }
            const out = queued.map((q) => q());
            if (self.loseNextReply) {
              self.loseNextReply = false;
              throw new Error('reply lost');
            }
            return out;
          },
        };
        return tx as unknown as Tx;
      },
    };
    return db as unknown as Db;
  }
}
