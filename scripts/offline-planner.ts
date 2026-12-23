// Local test double. Sees only the planner envelope. No case IDs, expected
// results, database access, model service or production fallback.
import { countTokens } from 'gpt-tokenizer/encoding/o200k_harmony';
import { groqAttempt, groqUsage } from '../src/genie/metrics.ts';
import type { Action, Proposal, Provider } from '../src/genie/provider.ts';

function simulate(message: string, hasReview: boolean): Proposal {
  const text = message.toLowerCase();
  const call = (name: Action, args: object = {}) => ({ name, args: { ...args } });
  const ask = (topic: string) => call('ask_question', { topic });
  const edit = (operation: string, args: object = {}) => call('add_to_cart', { operation, ...args });
  const option = /second|2nd|doosr|dusr|#2|option 2/.test(text) ? 2 : /first|pehl|#1|option 1/.test(text) ? 1 : undefined;
  const amount = Number(text.match(/\d{2,}/)?.[0]);
  if (/milk|dairy|doodh/.test(text)) {
    if (/allow|lift|remove|resume|hata|fine|again|back|nahi/.test(text)) {
      return call('change_limit', { operation: 'allow', allergen: 'dairy' });
    }
    return call('get_menu', { topic: 'labels', option });
  }
  if (hasReview && /\b(if|unless|only|agar)\b/.test(text)) return ask('approval');
  if (/cancel|radd|rok do/.test(text)) return call('cancel_order');
  if (/track|status|delivery|arriv|pahun|dispatch|kahan/.test(text)) return call('track_order');
  if (/open|start serving|breakfast|khul|service begins/.test(text)) {
    return call('get_menu', { topic: /tomorrow|kal/.test(text) ? 'tomorrow' : 'hours' });
  }
  if (/price|cost|worth|how much|kitna|daam|charge/.test(text)) return call('get_menu',{ topic: 'price', option });
  if (/label|allergen|contain|ingredient|allergy/.test(text)) return call('get_menu',{ topic: 'labels', option });
  if (/swap|switch|instead|exchange|replace|badal|jagah/.test(text)) return edit('replace', { option });
  if (/remove|drop|delete|hata|nikaal|take out/.test(text)) return edit('remove');
  if (/double|quantity|portions|plates|make|servings/.test(text)) {
    const quantity = /double|two|\bdo\b/.test(text) ? 2 : Number(text.match(/\d+/)?.[0]);
    return edit('set', { quantity });
  }
  if (/add|put|pick|take|jod|daal/.test(text)) return edit('add', { option });
  if (/budget|cap|limit|ceiling/.test(text) && amount) return call('change_limit', { operation:'budget', inr: amount });
  if (/meal|find|show|lunch|dinner|suggest|options|dikhao/.test(text)) {
    const eta = text.match(/(\d+)\s*(?:min|minute)/)?.[1];
    return call('search_restaurants', {
      ...(amount && { [/under|below|less than|kam/.test(text) ? 'under_inr' : 'max_price_inr']: amount }),
      ...(eta && { max_eta_minutes: Number(eta) }),
    });
  }
  if (hasReview) {
    if (/\b(no|nahi|mat|stop)\b/.test(text)) return call('reply', { topic: 'decline' });
    if (/\?|\b(if|unless|only|agar)\b/.test(text)) return ask('approval');
    if (/yes|approve|confirm|haan/.test(text)) return call('place_order', { approved: true });
    return call('preview_order');
  }
  if (/hello|hey|namaste|help|abilities|guide|assist|features|madad/.test(text)) return call('reply', { topic:'capabilities' });
  return ask('preferences');
}

export const offlinePlanner: Provider = {
  mode: 'model', label: 'Offline simulation',
  async propose(request) {
    const { message, pending } = JSON.parse(request.intent);
    groqAttempt();
    const result = simulate(message, !!pending?.INR);
    groqUsage(request.inputTokens, countTokens(JSON.stringify(result)), 0, true);
    return result;
  },
};
