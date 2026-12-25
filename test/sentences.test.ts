import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';

// Every sentence that the screens, Genie and the tools can show stands somewhere in these files.
const files = globSync(['src/**/*.ts', 'web/src/**/*.{ts,tsx}', 'web/index.html']);
/** The strings of a file that have a space in them, and the words between its tags. Comments don't count. */
function sentencesOf(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  const strings = code.match(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g) ?? [];
  const between = [...code.matchAll(/>([^<>{}=;]+)</g)].map(m => m[1]!);
  return [...strings, ...between].map(text => text.replace(/\s+/g, ' ')).filter(text => /[a-z]\S* \S*[a-z]/i.test(text));
}
const banned = [/matching meals?/i, /excluded allergens?/i, /\b(?:in)?eligib\w+/i, /\bverif(?:y|ied|ication)\b/i, /displayed meals?/i, /what would you like me to do/i];

test('nothing that a customer or their assistant can read uses the words nobody understands', () => {
  const all = files.flatMap(file => sentencesOf(readFileSync(file, 'utf8')).map(text => ({ file, text })));
  // The words that everybody sees are among them, so this looks in the right places.
  for (const known of ["Here's what fits. Which one would you like?", 'Every kitchen in ${city} is closed right now.', 'Nothing is bought until you place it.', 'To be followed on every order.', "I haven't changed your order."]) {
    assert.ok(all.some(({ text }) => text.includes(known)), known);
  }
  // Two are for whoever runs the server: the organizer's data has changed, and a request got past the sign-in.
  const internal = /^'(?: differs from organizer v1\.|Missing verified identity\.)/;
  assert.deepEqual(all.filter(({ text }) => !internal.test(text) && banned.some(word => word.test(text))), []);
});
