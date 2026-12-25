import React from 'react';
import ReactDOM from 'react-dom/client';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import { ErrorBoundary } from '../../src/components/ErrorBoundary';
import { rt } from '../../src/lib/locale';
import App from './App';
import './style.css';

// Set before first paint; useThemeAndFont applies the saved preference once settings load
document.documentElement.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches
  ? 'dark'
  : 'light';

function PanelCrashed() {
  return (
    <div className="h-screen flex flex-col items-start justify-center gap-4 px-6">
      <p>{rt('界面出错了。对话已保存，重新载入即可继续。', 'Something broke. Your chats are saved; reload to continue.')}</p>
      <button type="button" className="ui-btn ui-btn-pri" onClick={() => window.location.reload()}>
        {rt('重新载入', 'Reload')}
      </button>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <ErrorBoundary fallback={<PanelCrashed />}>
          <App />
        </ErrorBoundary>
      </MotionConfig>
    </LazyMotion>
  </React.StrictMode>,
);
