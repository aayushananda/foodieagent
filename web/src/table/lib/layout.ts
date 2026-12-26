/**
 * Where everything sits, for any window size. Nothing here touches the page: it turns a size and a screen into positions,
 * and CSS transitions do the moving. A dabba is 300 x 300 on the inside; `d` is how wide its steel should look.
 */
import type { Scene } from '../types.ts';
import { isPhone } from './stage.ts';
import { clamp, shortName } from './words.ts';

/**
 * hero, side   the two on the opening          held    the newest dish, beside the bill
 * grid         a result                        under   the other dishes on the bill, behind the paper
 * close        the dish page                   with    a suggestion beside the bill
 * packed       in the tiffin, or beside it once it has arrived
 * away         off the edge
 */
export type Place = 'hero' | 'side' | 'grid' | 'close' | 'held' | 'under' | 'with' | 'packed' | 'away';
export interface Role {
  at: Place;
  n: number;
}
export interface Spot {
  x: number;
  y: number;
  d: number;
  turn: number;
  z: number;
  label: { x: number; y: number } | null;
}
export interface Paper {
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  /** Degrees it lies at. */
  turn: number;
  out: boolean;
}

export interface LayoutInput {
  w: number;
  h: number;
  scene: Scene;
  /** The sentence on the results page in pieces that can't be broken, to know how many lines it takes. */
  words: string[];
  addLink: boolean;
  /** What stands on the choices under the sentence. None when a budget or a time is being dragged. */
  chips: string[];
  /** For each dish on the table: is its lid on, and does its name need two lines? */
  shut: boolean[];
  long: boolean[];
  /** Lines in the big name on the dish page, and whether the order is from another kitchen, which adds a line of text. */
  title: number;
  /** Letters in the longest of those lines. */
  longest: number;
  clash: boolean;
  /** Extra lines of text on the dish page, when a label or a kitchen's name is long. */
  extra: number;
  /** Genie's answer on the results page. */
  reply: string;
  /** How far the order has got, 0 to 4. */
  stage: number;
  /** The words that say so. */
  news: string;
  billLines: number;
  /** Its allergens need a line of their own. */
  billTwo: boolean;
  billOut: boolean;
  /** Does a dish beside the bill have a name of two lines? */
  longWith: boolean;
  /**
   * `list` says that things to remove stand right above the buttons. `high` keeps it at the top of a phone, so the keyboard
   * can't cover the line people write on.
   */
  card: { height: number; out: boolean; list?: boolean; high?: boolean };
}

const TURN = [-9, 6, 12, -5, 8, -12];
export const BILL = { w: 420, h: 552, row: 29 };
export const CARD = { w: 440, h: 620 };
/** Past four dishes the paper gets longer. A long list of allergens gets a line of its own, because all of it must be readable. */
export const ownLine = (allergens: string[], capped: boolean) => allergens.join(', ').length > (capped ? 24 : 42);
export const billHeight = (lines: number, two: boolean) => BILL.h + Math.max(0, lines - 4) * BILL.row + (two ? 26 : 0);

/** How many rows these words take when each one stays in one piece. The width of a letter was measured with the real typeface. */
export function rowsOf(words: string[], size: number, room: number, edge = 0, gap = size * 0.25): number {
  let rows = 1;
  let used = 0;
  for (const word of words) {
    const wide = word.length * size * 0.49 + edge;
    if (used && used + wide > room) {
      rows++;
      used = 0;
    }
    rows += Math.max(1, Math.ceil(wide / room)) - 1;
    used += wide + gap;
  }
  return rows;
}

/** What stands under a tin. A name has two lines there. When it needs three, the portion goes, because the dish's own page has it too. */
export function nameUnder(name: string, width: number) {
  const whole = shortName(name);
  return rowsOf(whole.split(' '), 16, width - 2) > 2 ? whole.replace(/ \([^)]*\)$/, '') : whole;
}

export function layout(i: LayoutInput) {
  const { w, h, scene } = i;
  const phone = isPhone(i);
  const short = phone && h < 780;
  // a common 800px tall phone leaves about 660px under the browser's bars
  const small = phone && h < 700;

  // the bill
  const by = phone ? (short ? 128 : 150) : 58;
  const bh = billHeight(i.billLines, i.billTwo);
  const bs = phone
    ? Math.min((w - 24) / BILL.w, (h - by - (short ? 12 : 44)) / bh)
    : Math.min(1.2, (h - by - 16) / bh, (w * 0.34) / BILL.w);
  const bw = BILL.w * bs;
  const billHome = { x: phone ? (w - bw) / 2 : w - bw - Math.max(70, w * 0.075), y: by, w: bw, h: bh * bs, scale: bs };
  const billOut = scene === 'bill' || (scene === 'tracking' && i.billOut);
  const bill: Paper = billOut
    ? { ...billHome, turn: phone ? 0 : -1, out: true }
    : { ...billHome, x: phone ? billHome.x : w + 60, y: phone ? h + 60 : by, turn: 6, out: false };

  // opening
  const hi = phone ? { top: 84, size: Math.min(58, w * 0.145) } : { top: Math.max(92, h * 0.19), size: Math.min(118, w * 0.079, h * 0.17) };
  const lead = hi.top + hi.size * 1.12 + (phone ? 6 : 14);
  const ask = lead + (phone ? 60 : 78);
  const opening = {
    hi: hi.top,
    hiSize: hi.size,
    lead,
    ask,
    askWidth: phone ? w - 40 : Math.min(540, w * 0.43),
    links: ask + (phone ? 66 : 74),
  };

  // results
  const full = phone ? (w < 380 ? 20 : 22) : Math.max(24, Math.min(38, w * 0.0264));
  const room = w - (phone ? 40 : 80);
  const link = i.addLink && !phone;
  const chars = i.words.join(' ').length + (link ? 10 : 0);
  // a word that doesn't fit takes a new line, so a long kitchen's name can need one more than the letters alone
  const rowsAt = (size: number) => Math.max(Math.ceil((chars * size * 0.515) / room), rowsOf(link ? [...i.words, 'Add a limit'] : i.words, size, room));
  // four rows at full size leave hardly any room for the food on a phone
  const f = phone && rowsAt(full) > 3 ? 18 : full;
  const rows = rowsAt(f);
  // two rows of choices fit on a phone. Seven allergies only do when they stand closer together
  const loose = rowsOf(i.chips, 17, room, 38, 10);
  const tight = phone && loose > 2;
  const chipRows = tight ? rowsOf(i.chips, 15, room, 20, 6) : loose;
  const say = small ? 56 : phone ? 64 : 80;
  const ruler = say + rows * f * 1.3 + (phone ? (small ? 6 : 12) + (i.addLink ? 36 : 0) : 16);
  const top = ruler + (phone ? (i.chips.length ? 4 + 52 * Math.max(2, chipRows) : small ? 50 : 62) : 12 + 52 * chipRows);
  // On a laptop the answer usually takes one line, and on a phone two. One more needs its room, or the links end up under the button.
  const said = rowsOf(i.reply.split(' '), phone ? 17 : 19.6, phone ? room : w * 0.53);
  const tall = phone ? (said > 2 ? 22 : 0) : said > 1 ? 24 : 0;
  const bottom = h - tall - (phone ? (small ? 161 : 168) : 100);
  const results = {
    say,
    saySize: f,
    ruler,
    tight,
    genie: h - tall - (phone ? 158 : 86),
    genieWidth: phone ? w - 40 : w * 0.53,
    alone: top + (phone ? 14 : 34),
    aloneWidth: phone ? w - 40 : Math.min(820, w * 0.66),
    bar: h - (phone ? 70 : 80),
    barLeft: phone ? 20 : w * 0.6,
  };

  // dish
  const text = (phone ? 258 : 374) + (i.clash ? (phone ? 57 : 35) : 0) + i.extra * 22;
  const dd = phone ? Math.min(w * 0.82, h * 0.41, h - 80 - text - Math.min(43, w * 0.11) * 0.86 * 3) : Math.min(h * 0.77, w * 0.42);
  const lines = Math.max(1, i.title);
  let nameTop = phone ? 80 + dd + 6 : 108;
  const nameWish = phone
    ? lines >= 3
      ? Math.min(43, w * 0.11)
      : Math.min(52, w * 0.135)
    : Math.min((h - text) / (0.86 * lines), w * 0.082, 140);
  // a long word must not run into the food
  const nameRoom = (phone ? w - 40 : w * 0.72 - dd / 2 - 54) / (0.565 * Math.max(1, i.longest));
  const nameSize = Math.min(nameWish, nameRoom);
  if (!phone) nameTop += Math.max(0, (h - text - nameSize * 0.86 * lines) * 0.35);
  const dish = { back: phone ? 56 : 62, name: nameTop, nameSize, more: nameTop + nameSize * 0.86 * lines + (phone ? 12 : 18) };

  // beside the bill
  const third = (billHome.x - 170) / 3;
  const wd = Math.min(third * 0.68, 170);
  const headSize = phone ? 29 : Math.min(60, w * 0.044);
  const headTop = phone ? by - 52 : 88;
  const withY = headTop + headSize + 62 + wd / 2 + 26;
  const beside = {
    head: headTop,
    headSize,
    sub: headTop + headSize + 8,
    add: withY + wd / 2 + (i.longWith ? 88 : 66),
    addLeft: (n: number) => 40 + third * (n + 0.4) - 42,
  };

  // tracking
  const td = phone ? w * 0.3 : Math.min(h * 0.36, 226);
  // with the bill out, the tiffin moves over so it doesn't stand on it
  const tx = phone ? w * 0.345 : Math.min(w * 0.585, bill.out ? bill.x - td * 0.5 - 18 : w);
  const stTop = phone ? 74 : Math.max(96, h * 0.19);
  const stSize = phone ? 50 : Math.min(98, w * 0.066, h * 0.155);
  const tracking = { head: stTop, headSize: stSize, more: stTop + stSize + (phone ? 8 : 20) };
  // A second line of news needs its room on a phone. On a short one, the tiffin must not stand on the links under the times.
  const line = 23 * (rowsOf(i.news.split(' '), 17, w - 40) - 1);
  const ty = phone ? Math.max(h * 0.49, tracking.more + 168 + td / 2) + line : h * 0.405;
  const R = phone ? w * 0.455 : Math.min(h * 0.55, w * 0.29);
  const onTrack = scene === 'tracking';
  const tiffin = onTrack ? { x: tx, y: ty, d: td, R } : { x: w * 0.6, y: -h * 0.7, d: 420, R: 200 };

  // the card: limits, sign in, details
  const ch = i.card.height;
  const cs = Math.min(phone ? (w - 20) / CARD.w : 1.15, (h - (phone ? 20 : 30)) / ch);
  const cx = phone ? (w - CARD.w * cs) / 2 : 44;
  const cardAway: Paper = { x: cx, y: -ch * cs - 80, w: CARD.w * cs, h: ch * cs, scale: cs, turn: -7, out: false };
  const cy = phone && i.card.high ? Math.min(12, (h - ch * cs) / 2) : (h - ch * cs) / 2;
  const card: Paper = i.card.out ? { ...cardAway, y: cy, turn: phone ? 0 : -0.8, out: true } : cardAway;

  // the pencil rests beside whichever paper is out
  const below = h - card.y - card.h;
  const pencil: [number, number] = card.out
    ? phone && i.card.high
      ? [cx + card.w - 36, card.y + card.h * 0.78]
      : [cx + card.w - (phone ? 60 : 4), card.y + card.h * (phone ? (i.card.list ? 0.93 : 0.86) : 0.5)]
    : !bill.out
      ? [w + 90, h * 0.4]
      : phone
        ? [bill.x + bill.w * 0.88, bill.y + bill.h + 6]
        : [bill.x + bill.w - 2, bill.y + bill.h * 0.47];

  // six stand in one row, or in two rows of three on a phone; fewer dishes get more room
  const cols = phone ? (i.shut.length > 4 ? 3 : 2) : clamp(i.shut.length, 4, 6);
  const grid = (n: number): Spot => {
    const shut = !!i.shut[n];
    if (!phone) {
      const p = (w - 66) / cols;
      const free = bottom - top;
      // a name of two lines must not reach Genie's words
      const label = i.long.some(Boolean) ? 92 : 70;
      const d0 = Math.max(92, Math.min(p * 0.73, free - 20 - label, 236));
      const y = top + Math.max(Math.min(20, free - label - d0), (free - 70 - d0) / 2) + d0 / 2;
      const x = 40 + p * (n + 0.4);
      return { x, y, d: shut ? d0 * 0.86 : d0, turn: TURN[n % 6]!, z: 12 - n, label: { x, y: y + d0 / 2 + 24 } };
    }
    const cw = (w - 24) / cols;
    const names = [0, 1].map((r) => (i.long.slice(r * cols, (r + 1) * cols).some(Boolean) ? 66 : 47) - (small ? 3 : 0));
    const free = bottom - top - names[0]! - names[1]!;
    const d = Math.min(cw * 0.74, (free - (small ? 28 : 36)) / 2);
    const gap = Math.max(0, free - 2 * d);
    const row = Math.floor(n / cols);
    const x = 12 + cw * ((n % cols) + 0.5) - 4;
    const y = top + 4 + gap * 0.16 + d / 2 + (row ? d + names[0]! + gap * 0.5 : 0);
    return { x, y, d: shut ? d * 0.88 : d, turn: TURN[n % 6]!, z: 12 - n, label: { x, y: y + d / 2 + 10 } };
  };

  const spot = (r: Role, slot: number): Spot => {
    const at = (x: number, y: number, d: number, turn: number, z: number): Spot => ({ x, y, d, turn, z, label: null });
    const unit = Math.min(h, w * 0.52);
    const big = w * 0.66;
    const small = w * 0.32;
    const end = opening.links + 44;
    const y0 = end + Math.max(34, (h - end - (big + small * 0.9)) / 2);
    switch (r.at) {
      case 'hero':
        return phone ? at(w * 0.41, y0 + big / 2, big, 7, 5) : at(w * 0.682, h * 0.49, unit * 0.62, 7, 5);
      case 'side':
        return phone ? at(w * 0.785, y0 + big * 0.5 + (big + small) * 0.43, small, 10, 4) : at(w * 0.89, h * 0.81, unit * 0.27, 10, 4);
      case 'grid':
        return grid(r.n);
      case 'close':
        // the slip would cover the food on a phone, so the food slides down below it
        if (phone && card.out && i.card.high && below > 130) return at(w * 0.45, h - below * 0.46, Math.min(dd, below * 0.8), 5, 9);
        return at(phone ? w * 0.57 : w * 0.72, phone ? 80 + dd / 2 : h * 0.555, dd, -6, 9);
      case 'held':
        return phone ? at(w - 50, by - 40, 62, -6, 20) : at(billHome.x - 62, by + 118, 124, -6, 20);
      case 'under':
        return at(billHome.x + bw / 2, by + (bh * bs) / 2, 90, 0, 1);
      case 'with': {
        const x = 40 + third * (r.n + 0.4);
        return { ...at(x, withY, wd, TURN[r.n % 6]!, 6 - r.n), label: { x, y: withY + wd / 2 + 16 } };
      }
      case 'packed':
        if (i.stage < 4) return at(tx, ty, td * 0.97, 0, 3);
        return phone
          ? at(w * 0.765, ty + h * 0.035 + r.n * td * 0.9, td * 1.15, -6, 16 + r.n)
          : at(tx + td * 1.55, ty + td * (0.08 + r.n * 0.8), td * 1.16, -6, 16 + r.n);
      default: {
        // off the edge, on the side that suits the screen
        const side = slot % 2 === 0;
        if (scene === 'opening') return at(side ? -0.2 * w : 1.3 * w, (side ? 1.3 : 0.1 + 0.2 * slot) * h, 160, 0, 1);
        if (scene === 'dish' || scene === 'results') return at(w + 420, h * (0.2 + 0.12 * slot), 170, 40, 2);
        return at(-300, h * 0.65, 150, -30, 1);
      }
    }
  };

  return {
    phone,
    small,
    bill,
    card,
    cardAway,
    pencil,
    opening,
    results,
    dish,
    beside,
    tracking,
    tiffin,
    spot,
    // in a narrow window, a long name takes two lines so that it can't touch the next one
    nameWidth: phone ? (w - 24) / cols - 8 : Math.min(190, (w - 66) / cols - 10),
  };
}
export type Layout = ReturnType<typeof layout>;
