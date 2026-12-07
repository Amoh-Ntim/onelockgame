import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import { ensureLock, postNewLock } from '../core/posts.ts';

export const internal = new Hono();

internal.post('/menu/new-lock', async (c) => {
  try {
    const post = await postNewLock();
    return c.json<UiResponse>({ navigateTo: post.url, showToast: { text: 'A new chest is locked.', appearance: 'success' } });
  } catch (err) {
    console.error('could not create a lock', err);
    return c.json<UiResponse>({ showToast: "Couldn't create a chest. Check the app logs." });
  }
});

/** A new subreddit should never be empty. */
internal.post('/triggers/app-install', async (c) => {
  try {
    await ensureLock();
  } catch (err) {
    console.error('could not create the first lock', err);
    return c.json<TriggerResponse>({}, 500);
  }
  return c.json<TriggerResponse>({});
});

/** Every ten minutes: the day changes at noon UTC, and a run that fails is made up by the next. */
internal.post('/scheduler/daily', async (c) => {
  try {
    await ensureLock();
  } catch (err) {
    console.error('daily lock failed', err);
    return c.json({ status: 'error' }, 500);
  }
  return c.json({ status: 'ok' });
});
