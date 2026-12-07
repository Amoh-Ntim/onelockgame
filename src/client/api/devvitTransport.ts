import { connectRealtime, disconnectRealtime } from '@devvit/web/client';
import type { ActionResponse, GuessRequest, GuessResponse, InitResponse, RealtimeMessage } from '../../shared/types.ts';
import type { Transport } from './transport.ts';

async function act(path: string): Promise<boolean> {
  try {
    const res = await fetch(path, { method: 'POST' });
    return ((await res.json()) as ActionResponse).ok === true;
  } catch {
    return false;
  }
}

export const devvitTransport: Transport = {
  comment: () => act('/api/comment'),
  join: () => act('/api/join'),

  async init() {
    const res = await fetch('/api/init');
    if (!res.ok) throw new Error(`init failed (${res.status})`);
    return (await res.json()) as InitResponse;
  },

  async guess(tumbler, guess) {
    const body: GuessRequest = { tumbler, guess };
    try {
      const res = await fetch('/api/guess', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      // The server answers refusals with a GuessResponse body too, whatever the status.
      const data = (await res.json()) as GuessResponse;
      if (typeof data?.ok === 'boolean') return data;
    } catch {
      // fall through
    }
    return { ok: false, code: 'SERVER', message: "The lock didn't answer. Check your connection and try again." };
  },

  connect(channel, { onMessage, onConnect, onDisconnect }) {
    connectRealtime<RealtimeMessage>({ channel, onMessage, onConnect, onDisconnect });
    return () => disconnectRealtime(channel);
  },
};
