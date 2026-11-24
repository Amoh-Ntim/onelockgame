import type { RedisClient } from '@devvit/web/server';

/** The Redis commands the game uses. Narrow, so tests can stand in for it. */
export type Db = Pick<RedisClient, 'get' | 'set' | 'mGet' | 'incrBy' | 'hGet' | 'hGetAll' | 'hSet' | 'hSetNX' | 'hDel' | 'watch'>;
export type Tx = Awaited<ReturnType<Db['watch']>>;
