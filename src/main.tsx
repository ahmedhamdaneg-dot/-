import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import {installGlobalErrorListeners} from './utils/errorLogger.ts';
import {installNativeBridges} from './platform/native.ts';
import './index.css';

installGlobalErrorListeners();
installNativeBridges();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
