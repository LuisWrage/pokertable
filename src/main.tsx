import '@fontsource-variable/dm-sans';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import { MotionConfig } from 'framer-motion';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App';
import { progress } from './croupier/introProgress';
import { firstPicture } from './utils/firstPicture';
import { installVisualViewportVars } from './utils/visualViewportVars';

installVisualViewportVars();
// Decides on the first visit whether somebody is new here, before a name is typed in the lobby.
progress.get();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* "Bewegung reduzieren": framer-motion drops what moves and keeps what fades, everywhere. */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>
);
void firstPicture();
