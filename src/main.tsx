import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './fonts.ts';
import './styles.css';
import './themes.css';
import { initTheme } from './theme.ts';
import { loadCustomMottos } from './mottos.ts';

initTheme();
void loadCustomMottos();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
