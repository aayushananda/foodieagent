/**
 * Everything the screens need, and nothing else.
 *
 * <TwiggyTable app={...} /> takes one object of this shape. `demo/useDemo.ts` fills it with sample data.
 * To go live, write one hook that fills it from the real server. The screens themselves shouldn't change.
 */
import type { Range, Topic } from '../../../src/wants.ts';
import type { Picture } from './data/pictures.ts';

export type Scene = 'opening' | 'results' | 'dish' | 'bill' | 'tracking';
export type CityId = 'blr' | 'bom' | 'del' | 'hyd' | 'maa' | 'pnq';
export type Taste = 'spicy' | 'sweet';
export type Diet = 'any' | 'eggetarian' | 'vegetarian' | 'jain';

export type LimitsKey = keyof Limits;

/** `null`, 'any' and [] mean "no limit". */
export interface Limits {
  price: number | null;
  minutes: number | null;
  taste: Taste | null;
  diet: Diet;
  avoid: string[];
  /** The price is for this many of a dish. Only the lids and the words under them count like this and like the next three. */
  portions?: number;
  /** What one more dish may cost and how long it may take, when they said so with food on the bill already. */
  one?: Pick<Limits, 'price' | 'minutes'>;
  /** What stays on the bill. A dish from the same kitchen goes next to it, and then all of it together has to keep to the price. */
  bill?: Pick<Bill, 'lines' | 'total'>;
  spice?: Range;
}

export interface Dish {
  id: string;
  name: string;
  kitchen: string;
  price: number;
  minutes: number;
  rating: number | null;
  /** Which picture stands for this kind of dish. Use pictureFor(name, category). */
  picture: Picture;
  mark: 'veg' | 'egg' | 'nonveg';
  taste: Taste[];
  jain: boolean;
  /** Exactly what the label lists. An empty list means "nothing listed", never "safe". */
  allergens: string[];
}

/** One tap that does what Genie just suggested. */
export interface Offer {
  label: string;
  run: () => void;
  /** It opens the "My limits" card, which only the screens can do. */
  opens?: 'limits';
}

export interface Step {
  icon: 'look' | 'check' | 'bag' | 'hold' | 'fail';
  title: string;
  /** Plain words. Name the MCP tool first, such as "search_restaurants: Bengaluru, up to ₹300". */
  detail: string;
}

export interface Turn {
  id: string;
  /**
   * What was open when they asked: the dish's id on a dish page, 'bill' or 'tracking' there, and '' anywhere else.
   * The Ask Genie slip only shows an answer that belongs to what is open, so nobody reads one dish's allergens on another.
   */
  about: string;
  /** Exactly what they typed or tapped. Leave it empty when the server doesn't know, and never make something up. */
  you: string;
  genie: string;
  steps: Step[];
  /** What can be answered to a question of Genie's, or what is left to do, such as "With dairy" and "Without dairy". */
  asks?: string[];
}

export interface Line {
  dish: Dish;
  qty: number;
}

export interface Bill {
  number: string;
  kitchen: string;
  lines: Line[];
  total: number;
  /** A clock time, such as "5:04 pm". */
  arrives: string;
  /**
   * checking    the server is working out the total (preview_order), so the button waits
   * open        the server's total is on the bill, and it can be placed
   * placing     the server is working on it
   * second-yes  the server wants one more yes (orders over ₹2,000)
   * stale       the price check has run out and must be done again
   * refused     the server has said no to this order, and a note says why
   * placed      the server has confirmed it; the stamp comes down, then the screens call go('tracking')
   *             Set `order` at the same moment, and leave these lines alone until then.
   */
  state: 'checking' | 'open' | 'placing' | 'second-yes' | 'stale' | 'refused' | 'placed';
}

export interface Order {
  id: string;
  /** Short and readable, such as "BLR 0417". Never a raw ID. */
  code: string;
  number: string;
  /** Where it goes. They may have moved to another city since. */
  city?: CityId;
  kitchen: string;
  lines: Line[];
  total: number;
  /** 0 placed, 1 accepted, 2 cooking, 3 on the way, 4 delivered */
  stage: 0 | 1 | 2 | 3 | 4;
  arrives: string;
  placedOn: Date;
  canCancel: boolean;
}

export interface Note {
  text: string;
  tone: 'info' | 'problem';
  action?: Offer;
  /** Closes it, when "OK" could sound like a yes to the button next to it. */
  no?: string;
}

export interface Field {
  name: string;
  label: string;
  type: 'text' | 'email' | 'password' | 'tel';
  autoComplete: string;
}

export interface Account {
  mode: 'in' | 'up';
  fields: Field[];
  busy: boolean;
  error: string | null;
  submit: (values: Record<string, string>) => void;
  switchMode: () => void;
  /** Goes up each time the server signed them out in the middle of something. The card then opens by itself. */
  needed?: number;
  /** They closed the card. What they wanted doesn't have to happen any more. */
  dismiss?: () => void;
}

export interface TwiggyApp {
  scene: Scene;
  /** go('opening') starts afresh. go('results') with nothing asked yet shows everything. */
  go: (to: Scene) => void;

  /** null while signed out. The opening still works; anything else asks the visitor to sign in first. */
  person: { name: string; place: string; address: string } | null;
  account: Account;
  saveAddress: (address: string) => void;
  signOut: () => void;

  city: CityId;
  /** Goes back to the opening, in the new city's colour and language. */
  chooseCity: (city: CityId) => void;

  /**
   * `busy` is the step Genie is on, in plain words. `looking` is true while a search or a menu is loading, and every lid stays
   * shut until it is false. A question that only gets words back never sets it. `asks` are the answers to a question of Genie's
   * own, such as "With dairy" and "Without dairy". `turns` has the newest first.
   */
  genie: { busy: string | null; looking: boolean; says: string; offer: Offer | null; asks: Offer[]; turns: Turn[] };
  ask: (text: string) => void;
  /** A quick guess at the limits in half-typed text. Only moves lids on the opening. Never used to order. */
  guess: (text: string) => Partial<Limits>;

  /**
   * At most six, in the order they should stand. Put the ones that fit first, then the nearest misses.
   * On the opening only the first two are used: a spicy main and a sweet, to match the example that types itself.
   * When a change brings different dishes, set `genie.busy` and `genie.looking` first, then set the new dishes and clear both together.
   * The screens keep the lids on until the swap can't be seen.
   * When Genie answers in words only, leave the dishes as they are. With none on the table, the words stand there instead.
   */
  dishes: Dish[];
  /** The one kitchen these dishes come from, or null for every kitchen. An order can only hold one kitchen, so its menu must be easy to reach. */
  kitchen: string | null;
  /** Opens a kitchen's whole menu on the results page (get_menu), or goes back to every kitchen with null. */
  openKitchen: (name: string | null) => void;
  /** What they asked for that is no limit, such as "biryani", "with dairy" or "cheapest first". Every dish on the table is that, or it isn't there. */
  wish: Topic;
  /** Looks again for something else. Their limits stay. */
  look: (wish: Topic) => void;
  /** Swaps in the next six, or null when there are no more. */
  more: (() => void) | null;
  /** Goes back to the first six. Null until there are no more. */
  restart: (() => void) | null;

  /** What counts for the lids on top of the limits. */
  next: Partial<Limits>;
  /** This ask only. The screens always apply it together with `mine`, and the stricter one wins. */
  limits: Limits;
  /** Called on every step of a drag. Update at once, then ask the server 300 ms after the last call. */
  setLimit: (change: Partial<Limits>) => void;
  /** Standing limits from the "My limits" card, saved to the account. */
  mine: Limits;
  saveMine: (limits: Limits) => void;
  /** Loosens one limit after an explicit tap, including the standing one when that is what's in the way. */
  loosen: (kind: 'price' | 'minutes', to: number | null) => void;
  /** Allergen names exactly as the catalogue spells them. */
  allergens: string[];

  dish: Dish | null;
  openDish: (id: string) => void;
  nextDish: () => void;

  bill: Bill;
  add: (dish: Dish, qty: number) => void;
  setQty: (dishId: string, qty: number) => void;
  /** The kitchen already on the bill, when the open dish comes from a different one. */
  clash: string | null;
  /** What to say when the open dish's kitchen is closed right now, so that nothing can be added. */
  shut: string | null;
  /** Up to three dishes from the same kitchen that also fit. */
  goesWith: Dish[];
  place: () => void;
  recheck: () => void;

  /** Every live order, newest first. */
  orders: Order[];
  order: Order | null;
  openOrder: (id: string) => void;
  /** Set when they told Genie to cancel this order. Its page then asks whether they are sure. */
  sure: { order: string } | null;
  cancel: (id: string) => void;

  /** Errors and slow starts. Shown as a small paper note on any screen. */
  note: Note | null;
  closeNote: () => void;
}
