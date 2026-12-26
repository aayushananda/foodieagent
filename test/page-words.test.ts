import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as names from '../src/names.ts';
import * as wants from '../src/wants.ts';
import * as wording from '../src/wording.ts';
import { spelledOut } from '../src/table/shapes.ts';
import { onThePage } from '../web/vite.config.ts';

// The page carries fewer words than the server (web/vite.config.ts). Whatever the server sends, both have to read it the same way,
// or a dish would be under a lid that the server has taken off.

/** The files as the page gets them, in a folder of their own. */
async function thePage(done: (clean: () => Promise<void>) => void) {
  const folder = await mkdtemp(join(tmpdir(), 'twiggy-page-'));
  done(() => rm(folder, { recursive: true }));
  for (const file of ['names.ts', 'wants.ts', 'wording.ts', 'why.ts']) {
    let code = await readFile('src/' + file, 'utf8');
    for (const [from, to] of onThePage[`/src/${file}`] ?? []) {
      assert.match(code, from, file);
      code = code.replace(from, to);
    }
    await writeFile(join(folder, file), code.replace(/from '\.\/(units|contract)\.ts'/g, `from '${resolve('src')}/$1.ts'`));
  }
  const load = (file: string) => import(join(folder, file));
  return { names: await load('names.ts') as typeof names, wants: await load('wants.ts') as typeof wants, wording: await load('wording.ts') as typeof wording };
}

test('the page reads every word that the server sends the way the server does', async t => {
  const page = await thePage(clean => t.after(clean));
  const [, ...rows] = (await readFile('data/twiggy_genie_v1/dishes.csv', 'utf8')).trim().split('\n');
  const known = [...names.onTheMenu];
  // Every word that people have typed in the tests, with its odd spellings, alone and in twos.
  const typed = [...new Set((await Promise.all(['test/ways.txt', 'test/wordings.txt', 'scripts/requests.ts', 'src/names.ts', 'src/wants.ts'].map(file => readFile(file, 'utf8')))).join(' ').toLowerCase().match(/[a-z][a-z'-]+/g))];
  const phrases = [...typed, ...typed.map((word, i) => `${word} ${typed[(i * 7 + 3) % typed.length]}`), ...known, ...known.flatMap(name => [`spicy ${name}`, `large ${name}`, `veg ${name}`, `${name} (combo)`]),
    'pani poori', 'gol gappe', 'kung pav chicken', 'butter paneer', 'chow mein', 'sweet corn', 'hot dog', 'Dosa Point 12', 'non-veg thali'];
  const dish = known.map((name, i) => ({ dish_name: name.replace(/\b\w/g, c => c.toUpperCase()) + ['', ' (Large)', ' (Combo)'][i % 3], restaurant_name: 'Dosa Point ' + i,
    cuisine: ['North Indian', 'South Indian', 'Desserts', 'Seafood', 'Chinese'][i % 5]!, veg_type: (['veg', 'egg', 'nonveg'] as const)[i % 3]!, jain_friendly: i % 2 === 0, allergens: [['dairy'], [], ['gluten', 'peanut']][i % 3]!, spice_level: i % 6 }));
  assert.ok(rows.length > 2000 && typed.length > 1000);
  let looked = 0;
  for (const phrase of phrases) for (const asked of [{ with: [phrase] }, { without: [phrase] }, { with_any: [phrase, 'paneer'] }]) {
    const topic = spelledOut(wants.settled(asked) as Parameters<typeof spelledOut>[0]);
    const [here, there] = [wants, page.wants].map(({ settled, wanted }) => { const fits = wanted(settled(topic)); return dish.filter(fits).map(d => d.dish_name); });
    assert.deepEqual(there, here, phrase);
    assert.deepEqual(page.wording.wishOf(topic, null), wording.wishOf(topic, null), phrase);
    // What the server has made of it means the same as what they said.
    assert.deepEqual(here, dish.filter(wants.wanted(wants.settled(asked))).map(d => d.dish_name), phrase);
    looked++;
  }
  assert.ok(looked > 5000);
});

test('the names on the menu are in their usual spelling already', async () => {
  const [head, ...rows] = (await readFile('data/twiggy_genie_v1/dishes.csv', 'utf8')).trim().split('\n');
  const at = head!.split(',').findIndex(column => /name/.test(column));
  const plain = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const name of new Set(rows.map(row => row.split(',')[at]!))) assert.equal(names.plainWords(name), plain(name));
});
