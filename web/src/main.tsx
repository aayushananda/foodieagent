import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts/fonts.css';
import './table/twiggy.css';
import { TwiggyTable } from './table/TwiggyTable.tsx';
import { useTwiggy } from './useTwiggy.ts';

function Twiggy() {
  return <TwiggyTable app={useTwiggy()} />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Twiggy />
  </StrictMode>,
);
