import { timeOf } from '../policy.ts';
import type { Cart } from '../contract.ts';
import { plainWords, kindOf } from '../names.ts';
import { ifKnown, join, short } from '../why.ts';
import { placesIn } from './read.ts';
import type { Result } from './store.ts';

const rupees = (amount: number) => '₹' + Number(amount.toFixed(2)).toLocaleString('en-IN');

// Return only display fields. No operation keys, cart handles, line UUIDs, private terms or grant state.
export function visible(cart: Cart) {
  return {
    restaurant: cart.restaurant_name, total: cart.total_inr, eta: cart.eta_minutes,
    revision: cart.revision, issues: cart.issues, lines: cart.lines.map(line => ({
      name: line.dish_name, quantity: line.quantity, price: line.price_inr, total: line.total_inr,
    })),
  };
}
export function publicOrder(order: Result<'track_order'>) {
  return { ...visible(order), id: order.order_id, status: order.status, placed: order.placed_at, canCancel: order.can_cancel };
}
export type Receipt = ReturnType<typeof publicOrder>;
export const active = (order: Pick<Receipt, 'status'>) => !['CANCELLED', 'DELIVERED'].includes(order.status);

const now: Record<Receipt['status'], [english: string, hinglish: string]> = {
  PLACED: ['is with the kitchen', 'kitchen ko mil gaya hai'], ACCEPTED: ['is accepted by the kitchen', 'kitchen ne accept kar liya hai'],
  PREPARING: ['is being cooked', 'ban raha hai'], OUT_FOR_DELIVERY: ['is on its way', 'raaste mein hai'],
  DELIVERED: ['has been delivered', 'deliver ho gaya hai'], CANCELLED: ['was cancelled', 'cancel ho gaya hai'],
};
const dishes = (order: Pick<Receipt, 'lines'>, hi: boolean) => join(order.lines.map(line => (line.quantity > 1 ? line.quantity + ' ' : '') + short(line.name)), hi ? 'aur' : 'and');
/** "Rasmalai from Spice Kitchen 79" */
export const called = (order: Receipt, hi: boolean) => (hi ? `${order.restaurant} ka ${dishes(order, hi)}` : `${dishes(order, hi)} from ${order.restaurant}`);

/** "Rasmalai from Spice Kitchen 79 is being cooked. It should arrive around 8:25 pm." */
export function statusOf(order: Receipt, hi = false) {
  const arrives = ifKnown(order.eta, n => timeOf(new Date(Date.parse(order.placed) + n * 60_000)));
  const many = !hi && order.lines.reduce((sum, line) => sum + line.quantity, 0) > 1;
  const said = many ? now[order.status][0].replace(/^is /, 'are ').replace(/^has /, 'have ').replace(/^was /, 'were ') : now[order.status][hi ? 1 : 0];
  return `${called(order, hi)} ${said}.` + (!active(order) || !arrives ? '' : hi ? ` ${arrives} tak pahunchega.` : ` ${many ? 'They' : 'It'} should arrive around ${arrives}.`);
}

/** The orders that these words are about, or null when nothing singles one out. */
export function about(orders: Receipt[], text: string): Receipt[] | null {
  const words = ' ' + plainWords(text) + ' ';
  const spots = placesIn(text.replace(/\border\b/g, 'one'), orders.length).flatMap(spot => orders[spot - 1] ?? []);
  if (spots.length) return spots;
  const dish = (order: Receipt) => order.lines.some(line => words.includes(' ' + plainWords(kindOf(line.name)) + ' '));
  const kitchen = (order: Receipt) => words.includes(' ' + plainWords(order.restaurant ?? '§') + ' ');
  const whole = orders.filter(order => dish(order) || kitchen(order) || words.includes(order.id));
  // "The dosa from Dosa Point 12" is one order, even when there is another dosa on its way.
  const both = whole.filter(order => dish(order) && kitchen(order));
  if (whole.length) return both.length ? both : whole;
  const partly = orders.filter(order => order.lines.some(line => plainWords(kindOf(line.name)).split(' ').some(word => word.length > 2 && words.includes(' ' + word + ' '))));
  return partly.length ? partly : null;
}

export function track(orders: Receipt[], text: string, hi: boolean) {
  if (!orders.length) return hi ? 'Abhi aapka koi order nahi hai.' : "You haven't placed an order yet.";
  const live = orders.filter(active);
  // "Has the biryani arrived?" can be about one that isn't on its way any more.
  return (about(live, text) ?? about(orders, text) ?? (live.length ? live : orders.slice(-1))).map(order => statusOf(order, hi)).join(' ');
}

/** What to say when someone wants to cancel, and the order to cancel after a yes. With two of them, it asks which. */
export function cancelling(orders: Receipt[], text: string, hi: boolean, basket: boolean): { says: string; order?: string; among?: { id: string; label: string }[] } {
  const live = orders.filter(active);
  const chosen = orders.filter(order => text.includes(order.id));
  if (!live.length && !chosen.length) {
    if (basket) return { says: hi ? 'Yeh order abhi place nahi hua, isliye cancel karne ko kuch nahi hai. Dishes hata sakte hain.' : "You haven't placed this order yet, so there's nothing to cancel. You can take dishes off it." };
    return { says: hi ? 'Cancel karne layak koi order nahi hai.' : 'You have no order that can be cancelled.' };
  }
  const asked = chosen.length ? chosen : about(live, text) ?? live;
  // Nobody is asked to choose between orders that are being made already.
  const can = asked.filter(order => order.canCancel), late = asked.filter(order => !order.canCancel);
  if (asked.length > 1 && !can.length) {
    return { says: hi ? `${join(late.map(order => called(order, hi)), 'aur')} ab cancel nahi ho sakte. Kitchens ne banana shuru kar diya hai.`
      : `The kitchens have already started on ${join(late.map(order => called(order, hi)))}, so I can't cancel them any more.` };
  }
  // With one left, they still have to say that this is the one they mean.
  if (asked.length > 1 && can.length === 1) {
    const [order] = can as [Receipt];
    return { among: [{ id: order.id, label: called(order, false) }], says: hi ? `${join(late.map(order => called(order, hi)), 'aur')} ab cancel nahi ho sakta. Kya aap ${called(order, hi)} ki baat kar rahe hain?`
      : `It's too late to cancel ${join(late.map(order => called(order, hi)))}. Do you mean ${called(order, hi)}?` };
  }
  const meant = asked.length > 1 ? can : asked;
  if (meant.length > 1) {
    // Two orders of the same dish from the same kitchen differ in their time.
    const names = meant.map(order => called(order, false));
    const label = (order: Receipt, i: number) => names[i] + (names.filter(name => name === names[i]).length > 1 ? `, ordered at ${timeOf(new Date(order.placed))}` : '');
    const among = meant.map((order, i) => ({ id: order.id, label: label(order, i) }));
    if (/\b(?:both|all|every|dono|sab|saare|sabhi)\b/.test(text)) return { among, says: hi ? 'Ek baar mein ek order cancel kar sakta hoon. Pehle kaunsa?' : 'I can cancel one order at a time. Which one first?' };
    return { among, says: hi ? `Aapke ${meant.length} order ${late.length ? 'abhi cancel ho sakte' : 'chal rahe'} hain: ${join(meant.map(order => called(order, hi)), 'aur')}. Kaunsa cancel karun?`
      : `You have ${meant.length} orders ${late.length ? 'that I can still cancel' : 'on the way'}: ${join(names)}. Which one should I cancel?` };
  }
  const order = meant[0]!;
  if (!order.canCancel) return { says: order.status === 'CANCELLED' || order.status === 'DELIVERED' ? statusOf(order, hi)
    : hi ? `${called(order, hi)} ${now[order.status][1]}, isliye ab cancel nahi ho sakta.` : `The kitchen has already started on ${called(order, hi)}, so I can't cancel it any more.` };
  return { order: order.id, says: hi ? `${called(order, hi)} (${rupees(order.total)}) cancel karun?` : `Shall I cancel ${called(order, hi)} for ${rupees(order.total)}?` };
}
