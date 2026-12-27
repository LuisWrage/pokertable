import '@fontsource-variable/hepta-slab';
import '@fontsource-variable/instrument-sans/standard.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App';
import { progress } from './croupier/introProgress';
import { installVisualViewportVars } from './utils/visualViewportVars';

installVisualViewportVars();
// Decides on the first visit whether somebody is new here, before a name is typed in the lobby.
progress.get();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
