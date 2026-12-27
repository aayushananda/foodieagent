// Looks through every file that this branch adds or changes for things that must not be public: the organisers' wording, keys,
// tokens, emails, and the name of whoever works here. It names the file and the kind of thing, never the thing itself.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { readPack } from './menu.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const plain = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const run = 4;
/** Every four words in a row of a request, or the whole request if it is shorter. "What would you like" could be anybody's. */
const wording = new Set(readPack().tasks.flatMap(({ text }) => {
  const words = plain(text).split(' ');
  return words.length <= run ? (words.length > 2 ? [words.join(' ')] : []) : words.slice(run - 1).map((_, i) => words.slice(i, i + run).join(' '));
}));
// The customer's own correction, which is what anybody would say, and the example that the organisers have published in their brief.
wording.delete('make it two');
for (const example of ["order something spicy under 300 that arrives in 30 minutes, no peanuts, I'm vegetarian", "something spicy under 300 in 30 minutes, no peanuts, I'm vegetarian"]) {
  const words = plain(example).split(' ');
  for (let i = 0; i + run <= words.length; i++) wording.delete(words.slice(i, i + run).join(' '));
}

const me = [git('config', 'user.name'), git('config', 'user.email').split('@')[0], userInfo().username].map(plain).filter(name => name.length > 3);
const shapes = {
  'a key': /\b(?:gsk_[A-Za-z0-9]{16,}|AIza[\w-]{30,}|sk-[A-Za-z0-9_-]{20,}|rnd_[A-Za-z0-9]{16,}|npg_[A-Za-z0-9]{8,})/,
  'a token': /Bearer (?!<)[\w-]{40,}|twiggy_session=[\w-]{20,}|"token":\s*"[\w-]{40,}"/,
  'a database address': /postgres(?:ql)?:\/\/\S+@/,
  'an email': /[\w.+-]+@(?!example\.(?:com|test)|anthropic\.com)[\w-]+\.[a-z]{2,}/i,
};
export function leaksIn(text) {
  const words = ` ${plain(text)} `;
  return [
    ...([...wording].some(part => words.includes(` ${part} `)) ? ["the organisers' wording"] : []),
    ...(me.some(name => words.includes(name)) ? ['a name'] : []),
    ...Object.entries(shapes).filter(([, shape]) => shape.test(text)).map(([kind]) => kind),
  ];
}

const files = [...new Set([
  ...git('diff', '--name-only', process.argv[2] ?? git('merge-base', 'origin/main', 'HEAD')).split('\n'), ...git('ls-files', '--others', '--exclude-standard').split('\n'),
])].filter(file => file && existsSync(file) && !/\.(?:jpg|gif|png|webp)$/.test(file));
// The check has to find a planted one of each kind first.
const planted = [readPack().tasks[1].text, git('config', 'user.name'), 'gsk_' + 'a'.repeat(20), 'Bearer ' + 'b'.repeat(43), 'postgres://' + 'a:b@c', 'someone' + '@mail.com'];
if (planted.some(text => !leaksIn(text).length)) throw new Error('The check itself is broken.');
const found = files.flatMap(file => leaksIn(readFileSync(file, 'utf8')).map(kind => `${file}: ${kind}`));
console.log(found.length ? found.join('\n') : `Nothing private in ${files.length} files.`);
process.exitCode = found.length ? 1 : 0;
