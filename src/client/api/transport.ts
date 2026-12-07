import type { Code, GuessResponse, InitResponse, RealtimeMessage } from '../../shared/types.ts';

export type RealtimeHandlers = {
  onMessage: (msg: RealtimeMessage) => void;
  onConnect: () => void;
  onDisconnect: () => void;
};

/** Everything the client needs from a server. Devvit in production, a simulated one in `npm run dev`. */
export interface Transport {
  init(): Promise<InitResponse>;
  guess(tumbler: number, guess: Code): Promise<GuessResponse>;
  /** Posts the player's result as a comment, in their name. */
  comment(): Promise<boolean>;
  join(): Promise<boolean>;
  connect(channel: string, handlers: RealtimeHandlers): () => void;
}

export async function loadTransport(): Promise<Transport> {
  if (import.meta.env.DEV) return (await import('./mockTransport.ts')).createMockTransport();
  return (await import('./devvitTransport.ts')).devvitTransport;
}
