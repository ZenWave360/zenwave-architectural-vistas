// The bridge bootstrap must stay the first import: it registers the message listener before anything else runs.
import '@zenwave360/vistas-stategraph-page/bootstrap';
import '@zenwave360/vistas-stategraph-page/page.css';
import { createRoot } from 'react-dom/client';
import { StateGraphPage } from '@zenwave360/vistas-stategraph-page';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element "#root" was not found.');
}

createRoot(rootElement).render(<StateGraphPage />);
