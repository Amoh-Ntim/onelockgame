import { connectRealtime, disconnectRealtime } from '@devvit/web/client';
import type { GuessRequest, GuessResponse, InitResponse, RealtimeMessage } from '../../shared/types.ts';
import type { Transport } from './transport.ts';

export const devvitTransport: Transport = {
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
