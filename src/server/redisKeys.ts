// Redis here is already scoped to one subreddit's installation of the app.
// (Devvit has no list or set commands, so collections are hashes.)
export const keys = {
  /** Public state of a lock, as JSON. Every guess rewrites it, so it is also what guesses WATCH. */
  state: (postId: string) => `lock:${postId}:state`,
  /** tumbler -> secret code. Never leaves the server until that tumbler is open. */
  codes: (postId: string) => `lock:${postId}:codes`,
  /** Codes still possible for one tumbler, as a base64 bitset. Missing means all of them. */
  candidates: (postId: string, tumbler: number) => `lock:${postId}:candidates:${tumbler}`,
  /** guess id -> record JSON. */
  guesses: (postId: string) => `lock:${postId}:guesses`,
  /** "tumbler:code" -> nonce of the guess that tried it. Blocks duplicates. */
  tried: (postId: string) => `lock:${postId}:tried`,
  /** userId -> guesses used. */
  used: (postId: string) => `lock:${postId}:used`,
  /** userId -> 1 once they have posted today's result as a comment. */
  commented: (postId: string) => `lock:${postId}:commented`,
  streak: (userId: string) => `user:${userId}:streak`,
  currentLock: 'sub:current',
  lockCount: 'sub:lockCount',
  /** CrewHistory as JSON. */
  crew: 'sub:crew',
  /** Once-only markers. */
  flags: 'sub:flags',
} as const;
