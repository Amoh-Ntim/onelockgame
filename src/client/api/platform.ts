// The few things the client asks Reddit itself to do. In `npm run dev` there is no
// Reddit around, so each one falls back to a plain browser equivalent.
import { navigateTo, requestExpandedMode, showLoginPrompt, showShareSheet } from '@devvit/web/client';

const DEV = import.meta.env.DEV;

export function openGame(event: MouseEvent) {
  if (DEV) location.href = `./game.html${location.search}`;
  else requestExpandedMode(event, 'game');
}

export function promptLogin() {
  if (DEV) location.search = '';
  else showLoginPrompt();
}

export function openPost(postId: string) {
  if (!DEV) navigateTo(`https://www.reddit.com/comments/${postId.replace(/^t3_/, '')}`);
}

export function openSubreddit(name: string) {
  if (!DEV) navigateTo(`https://www.reddit.com/r/${name}`);
}

/** Resolves to what happened, so the button can say so. */
export async function share(text: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (!DEV) {
      await showShareSheet({ title: "Captain's Chest", text });
      return 'shared';
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** localStorage can be blocked inside a webview; forgetting is fine, crashing is not. */
export const memory = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(`one-lock:${key}`);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(`one-lock:${key}`, value);
    } catch {
      // ignore
    }
  },
};
