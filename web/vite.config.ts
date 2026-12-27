import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';

/** Leaves a small copy of each script, style and page next to the original, so the server never spends time on it. */
const smaller: Plugin = {
  name: 'twiggy-smaller',
  apply: 'build',
  async writeBundle({ dir }, files) {
    for (const name of Object.keys(files).filter((f) => /\.(js|css|html)$/.test(f))) {
      const path = join(dir!, name);
      const bytes = await readFile(path);
      // which settings pack a file best depends on the file, so the smallest of a few is kept
      const packed = [0, 1, 2, 3].flatMap((postfix) => [18, 20].map((block) =>
        brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_NPOSTFIX]: postfix, [constants.BROTLI_PARAM_NDIRECT]: 4 << postfix, [constants.BROTLI_PARAM_LGBLOCK]: block } })));
      await writeFile(`${path}.br`, packed.reduce((best, one) => (one.length < best.length ? one : best)));
      await writeFile(`${path}.gz`, gzipSync(bytes, { level: 9 }));
    }
  },
};

/** The screens speak English. What Genie says in Hinglish comes from the server, so those sentences don't have to be downloaded. */
const english: Plugin = {
  name: 'twiggy-english',
  apply: 'build',
  enforce: 'pre',
  transform: (code, id) => (/\/src\/(?:why|wording)\.ts$/.test(id) ? code.replace(/\bhi \?(?=\s)/g, 'false ?').replace(/\bif \(hi\)/g, 'if (false)') : null),
};

/**
 * The server sends what they are looking for word by word and in the usual spelling (`spelledOut` in src/table/shapes.ts). So the page doesn't
 * need the lists of other spellings, and never has to take "spicy veg biryani" apart. test/page-words.test.ts checks that both say the same.
 */
export const onThePage: Record<string, [from: RegExp, to: string][]> = {
  '/src/names.ts': [[/const spellings: [^=]+= \{.+?\n\};/s, ''], [/const phrases: [^=]+= \[\n.+?\n\];/s, ''],
    [/let words = (.+?;)\n.+ of phrases\).+\n.+ spellings\[word\].+/, 'return $1'],
    [/export const onTheMenu = .+?\.split\(','\)\);/s, '']],
  '/src/wants.ts': [[/goesBy, onTheMenu, plainWords/, 'goesBy, plainWords'], [/function apart\(phrase: string\): string\[\] \{.+?\n\}/s, 'const apart = (phrase: string) => [phrase];'], [/(const idle = new Set)\(.+?\.split\(','\)\);/s, '$1<string>();'],
    [/const same = new Map\(.+?\n\}\).+?;/s, ''], [/oneWord = .+?;/, 'oneWord = (said: string) => said;']],
};
/** Nobody reads React's long sentence about an error, and its number is enough to look it up. */
const reactErrors: [from: RegExp, to: string][] = [[/function formatProdErrorMessage\(code\) \{.+?\n\}/s, 'function formatProdErrorMessage(code) { return "React error " + code; }']];
const fewer = { ...onThePage, '/react-dom-client.production.js': reactErrors, '/react-dom.production.js': reactErrors };
const words: Plugin = {
  name: 'twiggy-words',
  apply: 'build',
  enforce: 'pre',
  transform(code, id) {
    const parts = Object.entries(fewer).find(([file]) => id.endsWith(file))?.[1];
    return parts?.reduce((text, [from, to]) => {
      if (!from.test(text)) this.error('This file has changed, and the page would carry words that it never needs.');
      return text.replace(from, to);
    }, code);
  },
};

export default defineConfig({
  // Nothing is written into the page as data, because the server only allows files of its own.
  // There is only one script, so the helper that loads others early would never do anything.
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [english, words, smaller],
});
