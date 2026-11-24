import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { Hono } from 'hono';
import { postFirstLock, postNewLock } from '../core/posts.ts';

export const internal = new Hono();

internal.post('/menu/new-lock', async (c) => {
  try {
    const post = await postNewLock();
    return c.json<UiResponse>({ navigateTo: post.url, showToast: { text: 'A new chest is locked.', appearance: 'success' } });
  } catch (err) {
    console.error('could not create a lock', err);
    return c.json<UiResponse>({ showToast: "Couldn't create a lock. Check the app logs." });
  }
});

internal.post('/triggers/app-install', async (c) => {
  try {
    await postFirstLock();
  } catch (err) {
    console.error('could not create the first lock', err);
    return c.json<TriggerResponse>({}, 500);
  }
  return c.json<TriggerResponse>({});
});
