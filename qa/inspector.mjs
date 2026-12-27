// Orders one meal with MCP Inspector, a real MCP client that knows nothing about Twiggy, and saves a picture of it.
// It clicks through the Inspector's own page, as a judge would. No model is used, and the token is on no picture.
//   node qa/inspector.mjs            the live site
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { commit, site, token } from './mcp.mjs';

const version = '2.21.0';
const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Delhi', budget: 500 };
const free = () => new Promise(done => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });
const { body: { token: secret } } = await token(profile);
const home = mkdtempSync(join(tmpdir(), 'inspector-'));
const [port, sandbox] = [await free(), await free()];
const inspector = spawn('npx', ['-y', '@modelcontextprotocol/inspector@' + version, '--web', '--transport', 'http', '--server-url', site + '/mcp', '--header', 'Authorization: Bearer ' + secret], {
  // A home of its own, so that nothing of the person at this computer is read or kept.
  env: { PATH: process.env.PATH, HOME: home, npm_config_cache: process.env.npm_config_cache ?? join(process.env.HOME, '.npm'), HOST: '127.0.0.1', CLIENT_PORT: String(port), MCP_SANDBOX_PORT: String(sandbox),
    MCP_AUTO_OPEN_ENABLED: 'false', MCP_STORAGE_DIR: join(home, 'store'), MCP_INSPECTOR_SECRET_STORE: 'memory', BROWSER: '/bin/false' },
  detached: true,
});
let log = '';
for (const out of [inspector.stdout, inspector.stderr]) out.on('data', text => { log += text; });
const stop = () => { try { process.kill(-inspector.pid, 'SIGTERM'); } catch { /* gone already */ } };
process.on('exit', () => { stop(); rmSync(home, { recursive: true, force: true }); });
const address = () => /https?:\/\/(?:localhost|127\.0\.0\.1)[^\s]*/.exec(log)?.[0];
for (let i = 0; i < 200 && !address(); i++) await new Promise(done => setTimeout(done, 200));
if (!address()) throw new Error('The Inspector did not start: ' + log.replaceAll(secret, '…').slice(0, 400));

mkdirSync('.local/pictures', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, timezoneId: 'Asia/Kolkata' })).newPage();
page.setDefaultTimeout(20_000);
try {
  await page.goto(address());
  await page.locator('input[role=switch], [role=switch]').first().click({ force: true });
  await page.getByText('Tools', { exact: true }).first().click();
  await page.getByText(/^Tools \(8\)$/).waitFor();
  const calls = [];
  /** Opens a tool, fills in its form, runs it, and reads this part of the answer from the page. */
  const use = async (name, fields, wanted) => {
    await page.getByText(name, { exact: true }).first().click();
    const run = page.getByRole('button', { name: 'Execute Tool' });
    await run.waitFor();
    for (const [label, value] of Object.entries(fields)) await page.getByLabel(new RegExp(`^${label}\\W*$`)).first().fill(value);
    await run.click();
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(200);
      const text = await page.locator('body').innerText();
      const found = wanted.exec(text.slice(text.lastIndexOf('Tool Response')));
      if (found) { calls.push(name); return found[1]; }
    }
    throw new Error(name + ' did not answer as expected');
  };
  const dish = await use('search_restaurants', { query: 'paneer' }, /"dish_id":\s*"(D\d+)"/);
  await use('add_to_cart', { dish_id: dish }, /"line_id":\s*"([^"]+)"/);
  const confirmation = await use('preview_order', {}, /"confirmation_id":\s*"([0-9a-f-]{36})"/);
  const order = await use('place_order', { confirmation_id: confirmation }, /"order_id":\s*"([^"]+)"/);
  // The part of the answer that says it all: the dishes, the total and the status.
  await page.getByText('Result', { exact: true }).last().evaluate(title => title.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(800);
  await page.screenshot({ path: '.local/pictures/inspector.png' });
  const status = await use('track_order', { order_id: order }, /"status":\s*"([A-Z_]+)"/);
  if ((await page.locator('body').innerText()).includes(secret)) throw new Error('The token is on the page');
  console.log(`${calls.join(', ')} with MCP Inspector ${version} on ${await commit()}. The order is ${status}.`);
} finally { await browser.close(); }
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', '.local/pictures/inspector.png', '-vf', 'scale=1600:-2:flags=lanczos', '-q:v', '3', 'docs/assets/inspector.jpg']);
console.log(`docs/assets/inspector.jpg, ${Math.round(statSync('docs/assets/inspector.jpg').size / 1024)} KB`);
process.exit(0);
