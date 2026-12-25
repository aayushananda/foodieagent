/** Why a dish or an order can't go through, for the programs that use the tools: which limit is in the way, and by how much. */
import { allergen, type Dish, type Restaurant } from './catalog.ts';
import type { Cart, Constraints } from './contract.ts';
import { nextOpening, policy, timeOf } from './policy.ts';
import { normalizeAllergens, type Principal } from './profile.ts';
import { join, short } from './why.ts';

const money = (inr: number) => '₹' + inr.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const spoken = (label: string) => label.replaceAll('_', ' ');

type Tried = { cart: Cart; user: Principal; constraints: Constraints; kitchen: Restaurant | undefined; dishes: Dish[]; now: Date };

/** One sentence for every limit in the way. */
export function whyRefused({ cart, user, constraints, kitchen, dishes, now }: Tried): string {
  const rules = policy(user, constraints);
  const jain = user.diet === 'jain' || constraints.jain_only;
  const veg = user.diet === 'veg' || constraints.veg_only;
  const named = (issue: string) => dishes.filter(d => rules.dish(d).includes(issue));
  const says = (issue: string): string => {
    const names = join(named(issue).map(d => short(d.name)));
    const many = named(issue).length > 1;
    switch (issue) {
      case 'OUTSIDE_DELIVERY_CITY': return `${kitchen!.name} is in ${kitchen!.city} and doesn't deliver to ${user.city}.`;
      case 'RESTAURANT_CLOSED': {
        const opens = nextOpening([kitchen!], now);
        return `${kitchen!.name} is closed right now` + (opens ? `. It opens at ${timeOf(opens)}.` : ' and takes no orders.');
      }
      case 'MISSING_ALLERGEN_EVIDENCE': {
        const strange = normalizeAllergens([...user.allergens, ...constraints.exclude_allergens ?? []]).filter(label => !allergen.safeParse(label).success);
        return strange.length ? `The labels say nothing about ${join(strange.map(spoken), 'or')}, so nobody can tell which dishes are free of it.`
          : `Nobody has filled in the allergens of ${names}, and you avoid some.`;
      }
      case 'ALLERGEN_CONFLICT': {
        const has = [...new Set(named(issue).flatMap(d => rules.conflicts(d)))].map(spoken);
        return `${names} ${many ? 'have' : 'has'} ${join(has)} on the label, and you avoid ${has.length > 1 ? 'that' : 'it'}.`;
      }
      case 'DIET_CONFLICT': return `${names} ${jain ? `${many ? "aren't" : "isn't"} Jain` : veg ? `${many ? "aren't" : "isn't"} vegetarian` : `${many ? 'have' : 'has'} meat or fish`}, and that's not how you eat.`;
      case 'BUDGET_EXCEEDED': return constraints.under_inr !== undefined && rules.cap === Math.round(constraints.under_inr * 100) - 1
        ? `That comes to ${money(cart.total_inr)}, and it has to be under ${money(constraints.under_inr)}.`
        : `That comes to ${money(cart.total_inr)}, and the limit is ${money(rules.cap / 100)}.`;
      case 'ETA_EXCEEDED': return `That takes ${cart.eta_minutes} minutes, and the limit is ${constraints.max_eta_minutes}.`;
      default: return '';
    }
  };
  return cart.issues.map(says).filter(Boolean).join(' ');
}
