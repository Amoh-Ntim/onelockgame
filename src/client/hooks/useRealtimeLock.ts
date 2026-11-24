import type { RealtimeMessage } from '../../shared/types.ts';
import type { Transport } from '../api/transport.ts';

/** One realtime subscription. Tells reconnects apart so the store can catch up on what it missed. */
export class RealtimeLink {
  private disconnect: () => void;
  private connectedOnce = false;

  constructor(
    transport: Transport,
    channel: string,
    on: { onMessage: (m: RealtimeMessage) => void; onConnect: (again: boolean) => void; onDisconnect: () => void },
  ) {
    this.disconnect = transport.connect(channel, {
      onMessage: on.onMessage,
      onConnect: () => {
        on.onConnect(this.connectedOnce);
        this.connectedOnce = true;
      },
      onDisconnect: on.onDisconnect,
    });
  }

  close() {
    this.disconnect();
  }
}
