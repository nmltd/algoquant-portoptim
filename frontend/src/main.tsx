import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {ErrorBoundary} from './components/ErrorBoundary';
import {useLocation} from './lib/router';
import {initTheme} from './lib/theme';
import {pageFor} from './routes';
import './fonts.css';
import './style.css';

function App() {
  const {path, visit} = useLocation();
  const Page = pageFor(path);
  return <ErrorBoundary key={visit}><Page/></ErrorBoundary>;
}

initTheme();
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
