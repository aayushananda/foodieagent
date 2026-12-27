import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request, type IncomingHttpHeaders } from 'node:http';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import express from 'express';
import { localPool } from '../src/db.ts';
import { pages, smallerJson } from '../src/pages.ts';
import { CITIES } from '../web/src/table/data/cities.ts';
import { matchesPicture, pictureFor, TABLE, type Picture } from '../web/src/table/data/pictures.ts';

const script = 'console.log("table");'.repeat(200);
const page = '<!doctype html><title>Twiggy</title>';

test('files with permanent names are kept for a year, the page is checked each time, and text is sent compressed', async t => {
  const dir = await mkdtemp('.local/pages-');
  await mkdir(dir + '/assets');
  await mkdir(dir + '/twiggy/1', { recursive: true });
  await writeFile(dir + '/index.html', page);
  await writeFile(dir + '/index.html.gz', gzipSync(page));
  await writeFile(dir + '/assets/app-1.js', script);
  await writeFile(dir + '/assets/app-1.js.br', brotliCompressSync(script));
  await writeFile(dir + '/assets/app-1.js.gz', gzipSync(script));
  await writeFile(dir + '/twiggy/1/lid.webp', 'picture');
  const app = express();
  app.use(smallerJson);
  app.get('/long', (_req, res) => { res.json({ text: 'dish '.repeat(400) }); });
  app.get('/short', (_req, res) => { res.json({ ok: true }); });
  app.get('/stream', (_req, res) => { res.type('text/event-stream').write('data: 1\n\n'); setTimeout(() => res.end(), 200); });
  app.use(...pages(dir));
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  // A plain request, because fetch would unpack the answer and hide how it was sent.
  const get = (path: string, accept = '') => new Promise<{ status: number; headers: IncomingHttpHeaders; body: Buffer; first: number }>((done, fail) => {
    const start = performance.now();
    request({ hostname: '127.0.0.1', port, path, headers: accept ? { 'Accept-Encoding': accept } : {} }, async res => {
      const parts: Buffer[] = [];
      let first = 0;
      for await (const part of res) { first ||= performance.now() - start; parts.push(part); }
      done({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(parts), first });
    }).on('error', fail).end();
  });

  const year = 'public, max-age=31536000, immutable';
  const picture = await get('/twiggy/1/lid.webp', 'br');
  assert.equal(picture.headers['content-type'], 'image/webp');
  assert.equal(picture.headers['cache-control'], year);
  assert.equal(picture.headers['content-encoding'], undefined);

  for (const path of ['/', '/index.html']) {
    const res = await get(path, 'gzip, deflate, br');
    assert.equal(res.headers['cache-control'], 'no-cache');
    assert.match(res.headers['content-type']!, /^text\/html/);
    assert.match(String(res.headers['content-security-policy']), /^default-src 'self'/);
    assert.equal((res.headers['content-encoding'] ? gunzipSync(res.body) : res.body).toString(), page);
  }
  const best = await get('/assets/app-1.js', 'gzip, deflate, br');
  assert.equal(best.headers['content-encoding'], 'br');
  assert.equal(best.headers['cache-control'], year);
  assert.match(best.headers['content-type']!, /^text\/javascript/);
  assert.match(String(best.headers.vary), /Accept-Encoding/);
  assert.equal(brotliDecompressSync(best.body).toString(), script);
  assert.equal(gunzipSync((await get('/assets/app-1.js', 'gzip')).body).toString(), script);
  const plain = await get('/assets/app-1.js');
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.body.toString(), script);
  for (const path of ['/assets/missing.js', '/../package.json', '/%2e%2e/package.json', '/assets/../../tsconfig.json']) {
    assert.equal((await get(path, 'br')).status, 404);
  }

  const long = await get('/long', 'br');
  assert.equal(long.headers['content-encoding'], 'br');
  assert.ok(long.body.length < 200);
  assert.equal(JSON.parse(brotliDecompressSync(long.body).toString()).text.length, 2000);
  assert.equal((await get('/long')).headers['content-encoding'], undefined);
  assert.equal((await get('/short', 'br')).headers['content-encoding'], undefined);
  const stream = await get('/stream', 'br');
  assert.equal(stream.headers['content-encoding'], undefined);
  assert.ok(stream.first < 150, 'a stream must not wait for its end');
});

test('every dish in the catalogue has a picture, and every picture the table can ask for exists', async () => {
  const files = new Set(await readdir('web/public/twiggy/1'));
  const needed = ['carrier', 'carrier-sh', 'form', 'lid', 'lid-sh', 'paper', 'pencil', 'pencil-sh', 'tier-sh', 'twig', 'twig-sh',
    ...CITIES.map(c => 'place-' + c.id), ...Object.keys(TABLE).flatMap(p => [p + '-s', p + '-l'])];
  assert.deepEqual(needed.filter(name => !files.has(name + '.webp')), []);
  const db = localPool('twiggy_test');
  try {
    const { rows } = await db.query<{ name: string }>('SELECT DISTINCT name FROM dishes');
    assert.equal(rows.length, 230);
    assert.deepEqual(rows.filter(d => !matchesPicture(d.name)), []);
  } finally { await db.end(); }
  const kinds: Record<string, Picture> = { 'Peanut Chikki (Large)': 'jamun', 'Paneer Tikka Salad': 'salad', 'Chole Bhature': 'bread',
    'Kadai Paneer (Regular)': 'paneer', 'Chilli Paneer': 'tikka', 'Paneer Biryani': 'biryani', 'Medu Vada': 'idli' };
  for (const [name, picture] of Object.entries(kinds)) assert.equal(pictureFor(name), picture, name);
});

test('a vada pav and a dabeli have pictures of their own, and no other dish on the menu gets one of those', async () => {
  const names = { 'Vada Pav': 'vadapav', 'Vada Pav (Combo)': 'vadapav', 'Wada Pav': 'vadapav', 'Cheese Vadapav': 'vadapav', 'Dabeli': 'dabeli', 'Dabeli (Special)': 'dabeli',
    'Pav Bhaji': 'curry', 'Pav Bhaji (Large)': 'curry', 'Medu Vada': 'idli', 'Medu Vada (Special)': 'idli', 'Veg Burger': 'burger', 'Grilled Sandwich': 'burger' };
  for (const [name, picture] of Object.entries(names)) assert.equal(pictureFor(name), picture, name);
  assert.deepEqual([TABLE['vadapav' as Picture], TABLE['dabeli' as Picture]], ['#6fe0cb', '#ffc02e']);
  const db = localPool('twiggy_test');
  try {
    const { rows } = await db.query<{ name: string }>('SELECT DISTINCT name FROM dishes');
    const drawn = (picture: string) => rows.map(d => d.name).filter(name => pictureFor(name) === picture);
    for (const [picture, name] of [['vadapav', 'Vada Pav'], ['dabeli', 'Dabeli']] as const) {
      assert.ok(drawn(picture).length, picture);
      assert.deepEqual(drawn(picture).filter(dish => !dish.startsWith(name)), []);
      assert.deepEqual(rows.map(d => d.name).filter(dish => dish.startsWith(name) && pictureFor(dish) !== picture), []);
    }
  } finally { await db.end(); }
});
