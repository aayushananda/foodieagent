import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './fonts/fonts.css';
import './table/twiggy.css';
import { Mishap } from './Mishap.tsx';
import { preload } from './table/lib/images.ts';
import { TwiggyTable } from './table/TwiggyTable.tsx';
import { useTwiggy } from './useTwiggy.ts';

function Twiggy() {
  return <TwiggyTable app={useTwiggy()} />;
}

// index.html fetches this picture before anything else. Two cities have no paneer dish to use it, and the browser would complain.
preload(['paneer-l']);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Mishap>
      <Twiggy />
    </Mishap>
  </StrictMode>,
);
