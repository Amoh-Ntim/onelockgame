import { useState } from 'react';
import { useLock } from './hooks/useLock.ts';
import { PracticeStore } from './practice/practiceEngine.ts';
import { GameScreen } from './screens/GameScreen.tsx';

/** Onboarding, the daily game, results and spectating all live in GameScreen; this picks the lock. */
export function App() {
  const daily = useLock();
  const [practice] = useState(() => new PracticeStore());
  const [screen, setScreen] = useState<'daily' | 'practice'>(() =>
    new URLSearchParams(location.search).get('screen') === 'practice' ? 'practice' : 'daily',
  );
  const store = screen === 'daily' ? daily : practice;
  return <GameScreen key={screen} store={store} onSwitch={() => setScreen(screen === 'daily' ? 'practice' : 'daily')} />;
}
