import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/schibsted-grotesk/400.css';
import '@fontsource/schibsted-grotesk/500.css';
import '@fontsource/schibsted-grotesk/600.css';
import '@fontsource/schibsted-grotesk/700.css';
import '@fontsource/schibsted-grotesk/800.css';
import { ControlApp } from './ControlApp';
import { FeedbackProvider } from '../components/feedback';
import './control.css';

const rootEl = document.getElementById('control-root');
if (!rootEl) {
  throw new Error('Control Centre root element #control-root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <FeedbackProvider>
      <ControlApp />
    </FeedbackProvider>
  </StrictMode>
);
