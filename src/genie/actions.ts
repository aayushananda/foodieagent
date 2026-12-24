import { normalizeAllergens } from '../profile.ts';
import type { State, Write } from './store.ts';

const aliases = ['peanuts?', 'groundnuts?', 'tree[ _-]?nuts?', 'nuts?', 'dairy', 'milk', 'gluten', 'soy(?:a)?', 'eggs?', 'shellfish'];
const knownLabel = new RegExp('^(?:' + aliases.join('|') + ')\\b');
// Never forward an unrecognized word to the model or retain it in chat history.
export const unverified = 'unverified_exclusion';
function exclusions(text: string) {
  const found: string[] = [];
  const groups = text.matchAll(/\b(?:allergic to|allergy to|allergies to|without|avoid|exclude|free of|no)\s+([^.!?;]+)/g);
  for (const group of groups) {
    const labels = group[1]!.split(/\s*(?:,|&|\band\b)\s*/);
    for (const part of labels) {
      const label = part.replace(/^(?:no|without|avoid|exclude) /, '');
      if (!label || /^(?:thank you|thanks|not yet|does |is |are |what |can |kya |meat|spice|more|under|within|up to|in |less |make |add |find |show |for |i |please|spicy|veg|jain|\d)/.test(label)) continue;
      const match = label.match(knownLabel);
      found.push(match ? match[0].replace('treenut', 'tree_nut') : unverified);
    }
  }
  for (const match of text.matchAll(/\b(tree[ _-]?nuts?|[a-z_]+)[ -](?:free|allergy|intolerance)\b/g)) {
    if (['an','a','my','new','mujhe','meri','se','ki','hai','have','got','am','i','m','with','the','is'].includes(match[1]!)) continue;
    found.push(knownLabel.test(match[1]!) ? match[1]!.replace('treenut','tree_nut') : unverified);
  }
  return found;
}

// Derive permission from the user's original event and the server's last question.
// A planner can request a review, but it cannot supply an approval or clear an exclusion.
export function actionPolicy(raw: string, previous: State) {
  const original = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  const text = original.replace(/[.!]+$/, '').replace(/\b(?:doodh|dudh)\b/g, 'milk')
    .replace(/\b(?:moongphali|moongfali)\b/g, 'peanut').replace(/\b(?:anda|ande)\b/g, 'egg');
  const labels = normalizeAllergens([...text.matchAll(new RegExp('\\b(' + aliases.join('|') + ')\\b', 'g'))]
    .map(m => m[0].replace('treenut','tree_nut')));
  const declared = /\b(?:allergic|allerg(?:y|ies)|intolerant|intolerance)\b/.test(text) &&
    !/\b(?:not allergic|no longer allergic|no allergies|no allergy|allergy nahi)\b/.test(text);
  // Resolve "allergic to it" only when the same event names a known label.
  const restrictions = text.replace(/\b(?:not|no longer) allergic to\b/g, '')
    .replace(/\b(?:allergy nahi|no allergies|no allergy)\b/g, '');
  const additions = exclusions(labels.length ? restrictions.replace(/\ballergic to (?:it|that|those|them)\b/g, 'allergic') : restrictions);
  if (declared) additions.push(...(labels.length ? labels : [unverified]));
  const clear = text === 'reset chat exclusions';
  const avoid = clear ? [] : normalizeAllergens([...(previous.filters?.exclude_allergens ?? []), ...additions]);
  const asks = /[?？]|\b(?:does|is there|has|have|kya|hai|hota|contains?|includes?|ingredients?|allergens?|safe)\b/.test(text);
  const command = /\b(?:swap|add|replace|find|search|show|suggest|recommend|dikhao)\b/.test(text);
  const ingredients = /\b(?:labels?|ingredients?|allergens?|contains?|includes)\b/.test(text);
  const labelQuestion = (!command || ingredients) && (declared || ingredients || (asks && (labels.length > 0 || ingredients || /\bsafe\b/.test(text))));

  const pending = previous.pending;
  // Only an unqualified affirmation or one naming the pending action can approve it.
  const yes = /^(?:yes|yes please|haan|han|ji haan|haan ji)$/.test(text);
  const place = /^(?:yes,? (?:please )?place (?:it|that order|the order)|haan,? (?:order )?(?:place |confirm )?kar do)$/.test(text);
  const reconfirm = text === 'confirm' && pending?.kind === 'extra';
  const cancel = /^yes,? cancel (?:it|the order)$/.test(text);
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
  return { avoid, labels, declared, clear, labelQuestion, approved, saveLabels, changed: !!additions.length,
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
