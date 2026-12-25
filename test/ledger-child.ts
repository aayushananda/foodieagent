// Temporary cwd with its own ledger. Nothing is sent anywhere.
import assert from 'node:assert/strict';
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { attempts, reserve } from '../src/genie/allowance.ts';

const ledger = '.local/pilot.jsonl';
const day = '2026-01-01';
const pair = () => { const id = randomUUID(); return [{ id, route: 'groq', reserved: 1, day, at: 1, estimate: 900 }, { id, route: 'groq', reserved: 0, status: 200, used: 400, input: 1500, output: 100 }]; };
const lines = (rows: object[]) => rows.map(row => JSON.stringify(row) + '\n').join('');

assert.deepEqual(attempts(), []);
reserve('groq', 1000)(200, { used: 10 });
const old = Array.from({ length: 3000 }, pair).flat();
writeFileSync(ledger, lines(old));
const first = attempts();
assert.equal(first.length, 6000);
// A new request reads only what is new. Every line that was there before is still the same object.
reserve('groq', 1000)(200, { used: 10 });
const second = attempts();
assert.equal(second.length, 6002);
assert.ok(first.every((row, i) => row === second[i]), 'the old lines were read again');
// What another process has written in the meantime counts as well.
appendFileSync(ledger, lines(pair()));
assert.equal(attempts().length, 6004);
// A line that isn't finished stops every request until it is. Nothing is guessed.
const [half] = lines([old[0]!]).split(',"at"');
appendFileSync(ledger, half!);
for (const _ of [1, 2]) assert.throws(attempts);
appendFileSync(ledger, ',"at":1}\n');
assert.equal(attempts().length, 6005);
// Another ledger in its place is read from the start, whatever its size.
writeFileSync(ledger, lines(Array.from({ length: 4000 }, pair).flat()));
assert.equal(attempts().length, 8000);
writeFileSync(ledger, lines(pair()));
assert.equal(attempts().length, 2);
rmSync(ledger);
assert.deepEqual(attempts(), []);
console.log('fine');
