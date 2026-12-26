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
      // larger blocks pack this one script a little tighter
      await writeFile(`${path}.br`, brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_LGBLOCK]: 20 } }));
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

export default defineConfig({
  // Nothing is written into the page as data, because the server only allows files of its own.
  // There is only one script, so the helper that loads others early would never do anything.
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [english, smaller],
});
