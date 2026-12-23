/**
 * Where the pictures are served from. With Vite, that is web/public/twiggy/1. Browsers keep them for a year, so when a picture
 * changes, put the whole set in a folder with the next number.
 */
export const images = { base: '/twiggy/1/' };
export const img = (name: string) => `${images.base}${name}.webp`;

const asked = new Set<string>();
/** Fetches pictures early, so nothing is blank when a lid comes off or a dish opens. Asks for each one only once. */
export function preload(names: string[]) {
  for (const n of names) {
    if (asked.has(n)) continue;
    asked.add(n);
    new Image().src = img(n);
  }
}
