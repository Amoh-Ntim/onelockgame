import { useSyncExternalStore } from 'react';

const query = () => window.matchMedia('(prefers-reduced-motion: reduce)');

export const prefersReducedMotion = () => query().matches;

export function useReducedMotion(): boolean {
  return useSyncExternalStore((cb) => {
    const q = query();
    q.addEventListener('change', cb);
    return () => q.removeEventListener('change', cb);
  }, prefersReducedMotion);
}
