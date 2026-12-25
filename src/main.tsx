import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { pageIsOf } from './analytics';
import { drawnInAddress } from './editor/drawn/address';
import { i18nReady } from './i18n';
import { watchActivity } from './online';
import './styles/app.css';
import './styles/device.css';
import './styles/holiday.css';
import './device';

// the interface language's texts load first, so the app never flashes in English
await i18nReady;

// (the count of people using the app now: see online.ts)
watchActivity();

// The two kinds of maps are two pages: a world's map, and a drawn one, told by the address. Each
// loads only what is its own.
const drawn = drawnInAddress();
const root = createRoot(document.getElementById('root')!);
if (drawn) {
  pageIsOf('drawn');
  const { default: DrawnApp } = await import('./ui/drawn/DrawnApp');
  root.render(<DrawnApp id={drawn} />);
} else {
  const { default: App } = await import('./App');
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
