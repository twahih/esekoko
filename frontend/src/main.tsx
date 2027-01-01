import { createRoot } from 'react-dom/client';
import '@fontsource/schibsted-grotesk/500.css';
import '@fontsource/schibsted-grotesk/700.css';
import '@fontsource/schibsted-grotesk/800.css';
import App from './App.tsx';
import { FeedbackProvider } from './components/feedback';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <FeedbackProvider>
    <App />
  </FeedbackProvider>
);
