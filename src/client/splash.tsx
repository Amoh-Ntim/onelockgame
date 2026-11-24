import './styles/base.css';
import './styles/splash.css';
import { createRoot } from 'react-dom/client';
import { Preview } from './screens/Preview.tsx';

createRoot(document.getElementById('root')!).render(<Preview />);
