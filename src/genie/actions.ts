import { normalizeAllergens } from '../profile.ts';
import { allergiesIn } from './heard.ts';
import type { State, Write } from './store.ts';

/** An allergy that no label here knows. Nothing can be ordered until they take it back. Its name is never kept. */
export const unverified = 'unverified_exclusion';

// Derive permission from the customer's original words and the server's last question. A planner can request a review, but it
// cannot supply an approval or clear an exclusion.
/** `raw` is what they typed, and only that can be a yes. `text` is the same with its typing mistakes put right. */
export function actionPolicy(raw: string, previous: State, says = raw) {
  const original = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  const text = original.replace(/[.!]+$/, '');
  const found = allergiesIn(says);
  const { declared } = found;
  const additions = [...found.avoid, ...(found.unknown ? [unverified] : [])];
  const labels = normalizeAllergens([...found.mentioned, ...found.avoid]);
  const clear = text === 'reset chat exclusions';
  const avoid = clear ? [] : normalizeAllergens([...(previous.filters?.exclude_allergens ?? []), ...additions]);

  const pending = previous.pending;
  // Only an unqualified affirmation or one naming the pending action can approve it.
  const yes = /^(?:yes|yes please|haan|han|ji haan|haan ji)$/.test(text);
  const place = /^(?:yes,? (?:please )?place (?:it|that order|the order)|haan,? (?:order )?(?:place |confirm )?kar do)$/.test(text);
  const reconfirm = text === 'confirm' && pending?.kind === 'extra';
  const cancel = /^(?:yes,? cancel (?:it|the order)|(?:haan|han),? (?:order )?cancel (?:kar do|kardo|karo))$/.test(text);
  const search = /^yes,? search$/.test(text);
  const save = /^(?:yes,? )?(?:save|save it|save (?:it |this )?to (?:my )?profile|profile mein save kar do)$/.test(text);
  let approved: Write | undefined;
  let saveLabels: string[] | undefined;
  if (pending?.kind === 'save' && (save || yes)) {
    saveLabels = pending.labels;
  } else if (pending && 'quote' in pending && (yes || place || reconfirm)) {
    approved = approval(pending);
  } else if (pending?.kind === 'cancel' && (yes || cancel)) {
    approved = { name: 'cancel_order', args: { order_id: pending.order } };
  }
  return { avoid, labels, declared, clear, approved, saveLabels, changed: !!additions.length,
    affirmative: yes || place || reconfirm || cancel || search, cheaper: pending?.kind === 'cheaper' && (yes || search) };
}

// A suggested placement is only the first key. The actual message must also
// express unqualified consent. No question, new term or modification may pass.
export function consents(raw: string) {
  const t = raw.trim().toLowerCase();
  if (/[?？\d₹]|\b(?:if|unless|but|except|only|after|before|until|provided|would|should|can|could|when|where|what|how|why|will|does|is|no|not|never|stop|wait|maybe|cancel|change|add|edit|remove|swap|replace|make|instead|double|more|less|without|under|within|don['’]t|nahi|nahin|mat|agar|lekin|par|kya|kab|kaise|kitna|ruk|badal)\b/.test(t)) return false;
  if (/\b(?:do|have) (?:i|you|we|they)\b/.test(t)) return false;
  const words = t.replace(/[,.!]/g, ' ').split(/\s+/).filter(Boolean);
  return words.some(w => /^(?:yes|approve|approved|confirm|haan|han|bilkul)$/.test(w)) &&
    words.every(w => /^(?:yes|approve|approved|confirm|haan|han|bilkul|i|please|do|go|ahead|you|have|my|the|this|it|that|order|exact|reviewed|as|shown|now|place|proceed|with|ji|kar|karo|do|ab|wala|hai|thanks)$/.test(w));
}
export function approval(pending: Extract<NonNullable<State['pending']>, { quote: unknown }>): Write {
  const { quote, challenge } = pending;
  return { name: 'place_order', args: { confirmation_id: quote.confirmation_id,
    ...(challenge && { challenge_id: challenge, acknowledged_total_inr: quote.total_inr }) } };
}
