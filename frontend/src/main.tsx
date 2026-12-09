import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {useLocation} from './lib/router';
import {pageFor} from './routes';
import './style.css';

function App() {
  const {path, visit} = useLocation();
  const Page = pageFor(path);
  return <Page key={visit}/>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>);
