import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';
// v327 — arxivdagi index.css (Tailwind + dizayn tokenlari) — keyin yuklanadi,
// GramApp dizayni o'z tokenlari bilan ishlaydi.
import './styles/gram.css';

const container = document.getElementById('root');
if (!container) throw new Error('#root elementi topilmadi');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
