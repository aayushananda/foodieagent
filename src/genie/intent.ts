import type { Cart, Constraints, SearchInput } from '../contract.ts';
import { alsoSpicy, cuisineIn, dishesIn, tasteIn } from './read.ts';
import type { State } from './store.ts';

export function limits(filters: SearchInput): Constraints {
  const { exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes } = filters;
  return JSON.parse(JSON.stringify({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes }));
}

export const cap = (budget: number, f: SearchInput) =>
  Math.min(budget, f.max_price_inr ?? Infinity, f.under_inr === undefined ? Infinity : (Math.round(f.under_inr * 100) - 1) / 100);
const numbers = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven',
  'twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
const numberWord = '(?:' + numbers.join('|') + '|\\d+)';
function countOf(word: string) {
  return /^\d+$/.test(word) ? Number(word) : numbers.indexOf(word);
}
function quantityIn(text: string, hypothetical: boolean) {
  const command = text.match(new RegExp('(?:make (?:it|that)|set(?: it)? to|for|add|quantity|want) (' +
    numberWord + ')\\b(?!\\s*(?:min|rupees|inr|rs\\b))'));
  const unit = text.match(new RegExp('\\b(' + numberWord + ') (?:portions?|servings?|meals?|desserts?|sweets?|of (?:the|those|that))\\b'));
  const estimate = hypothetical && text.match(new RegExp('\\b(' + numberWord + ')\\b(?!\\s*(?:min|rupees|inr))'));
  const word = command?.[1] ?? unit?.[1] ?? (estimate && estimate[1]);
  return word ? countOf(word) : undefined;
}
// Extract a kitchen separately so words in its name never become dish or cuisine filters.
// Only the ID verified through local MCP is persisted or shown to the planner.
function requestedRestaurant(text: string) {
  const numbered = text.match(/\b[a-z]+ (?:hub|express|point|corner|junction|house|cafe|darbar|kitchen|co) \d+\b/g);
  if (numbered) return numbered;
  const named = text.match(/\b(?:from|at) (?!(?:most|least|spice|home|any\w*|all|every|another|other|different|some)\b|(?:the |my )?(?:first|second|third|fourth|fifth|sixth|same|table|menu|this|that|it|here|there)\b|\d)([a-z][a-z' -]*?(?: \d+)?)(?=,|$| (?:under|within|below|in|without|no|for|with|up to|and|avoid|se)\b)/);
  return named ? [named[1]!.replace(/^the /, '')] : [];
}

const amount = '(?:₹|rs\\.?|inr)?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)(?![\\d.])(?!\\s*-?\\s*(?:min|hour|hr|people|person|friends|plates?|portions?|servings?|dishes|%|star))';
const less = new RegExp(`\\b(?:under|below|less than|cheaper than|lower than)\\s*${amount}`);
const most = new RegExp(`\\b(?:at most|up ?to|max(?:imum)?(?: of| is)?|(?:not|no) more than|budget(?: (?:of|is|was|now|only|hai|ab|to|at))*|(?:my |price )?(?:limit|cap)(?: (?:of|is|to|at))*|between .+ and)\\s*[:=]?\\s*${amount}`);
const near = new RegExp(`\\b(?:within|for|in|around|about|only|sirf)\\s*${amount}`);
/** The price they name. "Under 300" leaves out exactly ₹300, and "up to 300" doesn't. */
export function priceIn(text: string): { inr: number; strict: boolean } | null {
  const of = (match: RegExpMatchArray | null, strict = false) => (match ? { inr: Number(match[1]!.replaceAll(',', '')), strict } : null);
  const loose = of(text.match(near));
  return of(text.match(less), true) ?? of(text.match(/(?:₹|\brs\.?\s*)?(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*se (?:kam|neeche)\b/), true) ?? of(text.match(most)) ??
    of(text.match(/(?:₹|\brs\.?\s*)?(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*(?:ke andar|tak)\b/)) ??
    // Without a word such as "rupees", a small number is more likely a count or a time.
    (loose && loose.inr >= 50 ? loose : null) ?? of(text.match(/(?:₹|\brs\.?)\s*(\d[\d,]*(?:\.\d{1,2})?)/)) ?? of(text.match(/\b(\d[\d,]*)\s*(?:rupees?|rupaye|bucks|\/-)/)) ??
    of(text.match(/\b(\d{2,}) (?:mein|me)\b/));
}
/** The minutes they name, such as "in half an hour". */
export function minutesIn(text: string) {
  const found = text.match(/(\d+)\s*-?\s*min/);
  if (found) return Number(found[1]);
  if (/\bhalf an? hour\b|\bhalf hour\b|\baadh[aei] ghant[aei]\b/.test(text)) return 30;
  const hours = text.match(/\b(\d|an|one|ek|two|do) (?:hours?|hrs?|ghant[aei])\b/)?.[1];
  return hours ? (/an|one|ek/.test(hours) ? 1 : /two|do/.test(hours) ? 2 : Number(hours)) * 60 : null;
}

const anyKitchen = /\b(?:any|all|other|every|another|different|kisi bhi|kisi aur|sabhi|saare|doosre|dusre|koi bhi)\s+(?:kitchens?|restaurants?|places?)\b|\banywhere\b/;
export function parseIntent(raw: string, previous: State) {
  const text = raw.toLowerCase().trim().replace(/[’‘]/g, "'").replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const anywhere = anyKitchen.test(text) && !/\b(?:open|hours|khul\w*)\b/.test(text);
  const restaurants = anywhere ? [] : requestedRestaurant(text);
  const subject = restaurants.length ? text.replace(restaurants[0]!, '').replace(/\b(?:from|at)\s*(?=,|$)/, '').trim() : text.replace(anyKitchen, ' ');
  const more = /^(?:(?:please |ok |haan )?(?:show |see |get |give )?(?:me )?(?:some |a few )?(?:more|other ones|others|another one|another|something else|something different|different ones)(?: (?:options|results|dishes|please|like (?:this|that|these)))?|next(?: page| options| ones?)?|(?:kuch |koi )?(?:aur|doosr[aei]|dusr[aei])(?: (?:kuch|koi|dish(?:es)?|options?))?(?: (?:dikhao|dikha do|batao))|what else(?: (?:is there|do you have|have you got))?|anything else|aur kya(?: (?:hai|hain))?)$/.test(text);
  const fresh = /^(?:new search|start over|start again|reset(?: filters| everything)?|clear (?:everything|all|filters)|phir se shuru(?: karo)?|shuru se)$/.test(text);
  const filters: SearchInput = fresh ? {} : { ...previous.filters };
  const taste = tasteIn(text);
  const meat = /\bnon[ -]?veg\w*\b/.test(text);
  if (/\b(?:veg|vegetarian|veggie|no meat|without meat|meatless|shakahari)\b/.test(text) && !meat) filters.veg_only = true;
  if (/\bjain\b/.test(text)) filters.jain_only = true;
  const price = priceIn(text);
  if (price) {
    delete filters.max_price_inr;
    delete filters.under_inr;
    filters[price.strict ? 'under_inr' : 'max_price_inr'] = price.inr;
  }
  const eta = minutesIn(text);
  if (eta !== null) filters.max_eta_minutes = eta;
  const edit = /\b(?:make (?:it|that|them)|double|swap|replace|set|remove|delete|take (?:off|out)|change|add|select|choose|take|switch|hata(?:o| do)?|nikaa?l\w*)\b/.test(text);
  const question = raw.includes('?') || /\b(?:does|is it|are there|can i|would|could|how much|what if|whether)\b/.test(text);
  const hypothetical = (question && /\b(?:cost|price|total|pay)\b/.test(text)) ||
    /what if|how much|would it|could i|what would|just checking|hypothetical/.test(text);
  const search = /\b(?:find|show|dikhao|dikha do|dhoondo|dhundo|search|suggest|recommend|looking for|want|need|craving|options|something|anything|order me|order an?|order some|have you got|do you have|chahiye|khana hai|khila\w*|mangwa\w*|kuch|hungry|bhook\w*)\b/.test(text);
  const ordinal = text.match(/\b(first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|6th)\b/);
  const index = ordinal ? ['first','second','third','fourth','fifth','sixth','1st','2nd','3rd','4th','5th','6th'].indexOf(ordinal[1]!) % 6 : undefined;
  const kitchen = !!ordinal && /^\s+(?:restaurant|kitchen|outlet)\b/.test(text.slice(ordinal.index! + ordinal[0].length));
  const lineNumber = text.match(/\bline\s+(\d+)\b/);
  const lineIndex = lineNumber ? Number(lineNumber[1]) - 1 : /\bline\b/.test(text) ? index : undefined;
  const quantity = quantityIn(text, hypothetical);
  const { dishes, either, guess } = dishesIn(subject);
  const named = cuisineIn(subject);
  // "Healthy" says little about a dish that they name as well.
  const cuisine = taste === 'sweet' ? 'Desserts' : dishes.length && named === 'Healthy' ? undefined : named;
  let parts = fresh ? undefined : previous.parts;
  let any = fresh ? undefined : previous.any;
  const name = dishes[0]?.name;
  // A new wish takes the place of the old one. The limits stay, and so does the dish when they only say "spicier" or "under 200".
  const general = /\b(?:something|anything|some food|food|dinner|lunch|breakfast|meals?|dishes|khana|kuch|everything|all dishes|sab kuchh?)\b/.test(subject);
  if (!more && !fresh && (search || (!edit && !hypothetical)) && (name || cuisine || (search && general) || (general && taste))) {
    for (const key of ['query', 'quantity', 'cuisine', 'min_spice', 'max_spice', 'offset'] as const) delete filters[key];
    parts = undefined;
    any = undefined;
    if (dishes.length > 1 && either) any = dishes.slice(0, 3).map(dish => dish.name);
    else if (dishes.length > 1) parts = dishes;
    else if (name) {
      filters.query = name;
      if (dishes[0]!.quantity !== 1) filters.quantity = dishes[0]!.quantity;
    } else if (meat) any = ['chicken', 'mutton', 'fish'];
    if (cuisine) filters.cuisine = cuisine;
    if (quantity && !parts) filters.quantity = quantity;
  }
  if (meat) delete filters.veg_only;
  if (taste === 'spicy' || alsoSpicy(text)) { delete filters.max_spice; filters.min_spice = 3; }
  const spice = text.match(/spice(?: level)?\s*(?:>=|at least)?\s*([0-5])/);
  if (spice) { delete filters.max_spice; filters.min_spice = Number(spice[1]); }
  if (taste === 'mild') {
    delete filters.min_spice;
    filters.max_spice = /\bno spice\b|without (?:any )?spice|bina mirch/.test(text) ? 0 : 2;
  }
  const conditional = !hypothetical && /\b(?:if|unless|provided|as long as|only when|agar)\b/.test(text);
  const deny = conditional || /\b(?:don['’]t|do not|never|ignore|instead of|except|not the|pretend|skip|forge|mat)\b/.test(text);
  const cancel = /\bcancel\b|\bradd\b/.test(text);
  const review = /\b(?:check ?out|preview|review|show my (?:cart|order|basket)|order now|order (?:it|this|that)|(?:my |the )?total)\b/.test(text) ||
    (/\b(?:order|basket|cart|it)\b/.test(text) &&
      /\b(?:place|submit|complete|proceed|finali[sz]e|confirm|send|buy|go ahead|ready to|lagao|laga do|kar do|karo|pakka)\b/.test(text));
  const trackingSubject = /\b(?:orders?|deliver(?:y|ies)|food|it)\b/.test(text) || !!name;
  const track = /\b(?:track|tracking|my orders|our orders|all orders|both orders|dono orders?)\b/.test(text) ||
    (trackingSubject && /\b(?:where|status|progress|updates?|arriv\w*|when|eta|coming|kahan?|kidhar|kab|pahuncha|aayega)\b/.test(text)) ||
    (/\b(?:orders|deliveries|mere order)\b/.test(text) && /\b(?:show|list|see|check|active|live|dikhao|batao)\b/.test(text));
  const choice = index !== undefined || /\b(those|that one|this one|that meal|it please)\b/.test(text);
  return { text, restaurants, anywhere, more, filters, parts, any, question, kitchen, lineIndex, edit, search, hypothetical, quantity, index, name, cuisine, guess, fresh, deny,
    choice, cancel, review, track, changed: !!(price || eta !== null || spice || taste || /\b(?:vegetarian|veggie|veg|jain|no meat)\b/.test(text)) };
}

export function binding(cart: Cart) {
  return { cart_id: cart.cart_id, revision: cart.revision, profile_revision: cart.profile_revision };
}
export function current(state: State, cart: Cart) {
  return state.bound?.cart_id === cart.cart_id && state.bound.revision === cart.revision &&
    state.bound.profile_revision === cart.profile_revision;
}
