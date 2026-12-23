import '@fontsource-variable/dm-sans';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App';
import { progress } from './croupier/progress';
import { installPictureGuard } from './utils/pictureGuard';
import { installVisualViewportVars } from './utils/visualViewportVars';

installVisualViewportVars();
installPictureGuard();
// Decides on the first visit whether somebody is new here, before a name is typed in the lobby.
progress.get();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
