// One person who talks to Genie on a real site. Every message, its answer and the bill are printed. The bill and the orders are read over
// /mcp, and the dishes come from the organisers' menu, so nothing here believes Genie's own words.
import { readPack } from './official/menu.mjs';
import { open } from './official/page.mjs';
import { person } from './official/site.mjs';

export const site = process.env.QA_SITE ?? 'https://twiggy-tn1p.onrender.com';
export const pack = readPack();
export const bad = [];
export const hold = (what, ok) => { if (!ok) { bad.push(what); console.log(`     WRONG: ${what}`); } };
/** How often the model was asked, by everybody together. */
export const used = { requests: 0 };

/** Somebody new with this profile. The name, the email and the address are made up. */
export async function somebody(profile) {
  const who = await person(site, profile);
  let page = await open(site, who.cookie);
  return {
    async say(words) {
      const { seen, model, ms, answered, answer } = await page.ask(words);
      used.requests += model;
      const data = await who.read();
      const lines = data.bill.lines.map(line => ({ ...pack.dish.get(line.dish_id), quantity: line.quantity }));
      const table = seen.dishes.filter(d => !d.lid).map(d => pack.dish.get(d.dish_id));
      console.log(`\n“${words}”\n  -> ${answer?.says ?? 'no answer'}${seen.asks.length ? ` [${seen.asks.join('] [')}]` : ''} (${(ms / 1000).toFixed(1)} s)`);
      if (seen.dishes.length) console.log(`     ${seen.dishes.map(d => `${d.lid ? `(${d.lid}) ` : ''}${d.name} ₹${d.price} ${d.minutes} min`).join(', ')}`);
      if (lines.length) console.log(`     bill: ${lines.map(l => `${l.quantity} ${l.name}`).join(', ')}, ₹${data.bill.total_inr}`);
      hold('it did not answer', answered);
      return { ...data, lines, table, asks: seen.asks, says: answer?.says ?? '' };
    },
    /** Loads the page again, as the same person. */
    async reload() { page.close(); page = await open(site, who.cookie); console.log('\n(the page is loaded again)'); },
    async leave() { page.close(); await who.leave(); },
  };
}
export function finish() {
  console.log(`\n${bad.length ? `${bad.length} wrong: ${bad.join('; ')}` : 'Everything is right.'} ${used.requests} requests to the model.`);
  process.exit(bad.length ? 1 : 0);
}
