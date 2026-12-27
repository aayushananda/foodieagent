// The web page without a browser. It runs the page's own code, so Genie gets exactly what the page would send for the same words.
// What the answers are worth is decided elsewhere, with nothing from the app.
import { setTimeout as sleep } from 'node:timers/promises';
import { createTwiggy } from '../../web/src/twiggy/actions.ts';
import { billOf, dishesOf, force, phaseOf } from '../../web/src/twiggy/state.ts';
import { whyNot } from '../../web/src/table/lib/limits.ts';

const net = globalThis.fetch;
/** The one visitor who is here now. Tasks run one after another. */
let visitor;

globalThis.fetch = async (path, init = {}) => {
  if (typeof path !== 'string' || !path.startsWith('/')) return net(path, init);
  const { site, cookie } = visitor;
  const from = performance.now();
  const res = await net(site + path, { ...init, headers: { ...init.headers, Origin: site, Cookie: cookie } });
  if (path !== '/api/table/ask' || !res.ok) return res;
  const [page, copy] = res.body.tee();
  visitor.ask = listen(copy, JSON.parse(init.body), from);
  return new Response(page, { status: res.status, headers: res.headers });
};

/** Every event of one answer, with its time. A step without a tool is a request to the model. */
async function listen(stream, sent, from) {
  const heard = { sent, steps: [], model: 0, tools: [], answer: null, problem: null, ms: null };
  let rest = '';
  try {
    for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
      const blocks = (rest + chunk).split('\n\n');
      rest = blocks.pop();
      for (const block of blocks) {
        const [, name, data] = /^event: (.*)\ndata: (.*)$/.exec(block) ?? [];
        if (!name) continue;
        const value = JSON.parse(data);
        const ms = Math.round(performance.now() - from);
        if (name === 'step') {
          heard.steps.push({ ms, ...value });
          if (value.tool) heard.tools.push(value.tool);
          else heard.model++;
        } else Object.assign(heard, name === 'answer' ? { answer: value, ms } : { problem: value.code, ms });
      }
    }
  } catch { /* The page closed the stream, or it broke. What was heard until then counts. */ }
  return heard;
}

/** What somebody would see now: Genie's words, its buttons, the dishes with their lids, and the bill. */
function look(state) {
  const { scene, topic, turns, note, found } = state;
  const limits = { ...force(state), portions: topic.quantity };
  const bill = billOf(state, phaseOf(state));
  return {
    scene, says: turns[0]?.genie ?? '', asks: turns[0]?.asks ?? [], note: note?.text ?? null, closed: !!found?.closed,
    dishes: scene === 'results' ? dishesOf(state).map(d => ({
      dish_id: d.id, name: d.name, kitchen: d.kitchen, price: d.price, minutes: d.minutes, lid: whyNot(d, limits)?.short ?? null,
    })) : [],
    bill: bill.lines.length ? { state: bill.state, total: bill.total, lines: bill.lines.map(l => ({ dish_id: l.dish.id, name: l.dish.name, quantity: l.qty })) } : null,
  };
}

/** Opens the page as somebody who is signed in. */
export async function open(site, cookie) {
  visitor = { site, cookie };
  const twiggy = createTwiggy();
  const close = twiggy.start();
  async function until(ready, ms) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (ready(twiggy.read())) return true;
    return false;
  }
  if (!await until(s => s.me, 60_000)) throw new Error('The page did not open.');
  return {
    close,
    /** Types the words and waits until the page is done with them. */
    async ask(words) {
      const [before] = twiggy.read().turns;
      visitor.ask = null;
      twiggy.does.ask(words);
      const done = await until(s => !s.busy, 90_000);
      const heard = await visitor.ask ?? { sent: null, steps: [], model: 0, tools: [], answer: null, problem: 'nothing was sent', ms: null };
      // The page asks the server for the total as soon as there is a bill.
      await until(s => s.scene !== 'bill' || !s.basket.lines.length || phaseOf(s) !== 'checking', 8000);
      const state = twiggy.read();
      // An order that is placed or cancelled ends the talk, and the page then clears its words. The answer has come all the same.
      const over = !!heard.answer?.steps.some(step => step.ok && /place|cancel/.test(step.tool));
      // A swap to another kitchen puts away what was said about the old bill, so the talk may be as long as before.
      return { ...heard, answered: done && (over || (state.turns.length > 0 && state.turns[0] !== before)), seen: look(state) };
    },
  };
}
