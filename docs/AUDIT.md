# Audit

This is the log of the audit that began on 24 December 2026. It lists every bug that was found, what the customer saw, and how it was fixed. It is also the place to look to carry on after a break.

- **Level 1:** a wrong or unsafe order, a wrong price, a broken limit or allergy, or someone else's data.
- **Level 2:** a wrong, missing or confusing answer.
- **Level 3:** something that only looks wrong.

## Where things stand

| Part | State |
| --- | --- |
| "When nothing fits" and label questions in code | Done |
| One general search, and Genie as a reader of requests | Next |
| 300 requests by field | After that. They take the place of part D |
| A. Answers against the menu | To do |
| B. The tools, the way the judges use them | To do |
| C. The screens, as a customer | To do |
| E. What is remembered | To do |
| F. Every sentence | To do |

## Bugs

### 1. "Something sweet" showed rice (level 2)
- **Did:** asked for something sweet while avoiding dairy and peanut.
- **Saw:** six closed dishes that aren't sweet, and "Matching meals list an excluded allergen (dairy, peanut). A different option that fits your limits is Jeera Rice".
- **Should see:** closed sweets with "Has dairy" on the lid, the reason in one sentence, and "Change what I avoid".
- **Cause:** a dish that isn't sweet counted as a smaller miss than a sweet with dairy. The server filled empty places on the table with anything that was near.
- **Fix:** the table only ever holds what they asked for. One piece of code ([why.ts](../src/why.ts)) finds the reason and the smallest change that helps. The search, the table, Genie and the browser all use it.

### 2. "Show me biryani" showed chole bhature (level 2)
- **Did:** asked for biryani in a city where nobody sells it.
- **Saw:** "No matching dish for that name or cuisine", above open lids with chole bhature, pani puri and noodles.
- **Should see:** "No open kitchen in Pune has biryani right now. Would you like Jeera Rice instead?"
- **Cause:** the same as in 1.
- **Fix:** the same as in 1. The suggestion is a question, and never takes a place on the table.

### 3. A question about a label got no answer (level 2)
- **Did:** asked Genie, with its real model, to "Read the label for the first".
- **Saw:** nothing about the label. The model wanted to add the dish, and the server refused.
- **Should see:** what the label lists.
- **Cause:** the model decided what kind of message it was.
- **Fix:** code recognizes questions about labels, allergens, ingredients, diet, price and time, and answers them from the menu in both modes. When it isn't clear which dish they mean, Genie asks.

### 4. A question could put a dish on the bill (level 1)
- **Did:** asked what a dish costs, or what its label says.
- **Saw:** the dish on the bill.
- **Should see:** the answer, and a bill that hasn't changed.
- **Cause:** the words "the first one" were enough to choose a dish.
- **Fix:** a question is recognized before anything else, and never changes the bill.

### 5. Short answers weren't understood (level 2)
- **Did:** said "add it" after asking about one dish, "the fifth one", "eggs are fine", "from any kitchen", "any price is fine", "my budget is 300", "start over" or "I like the first one".
- **Saw:** "Which dish should I look for?", an answer about something else, or old limits that stayed.
- **Should see:** what the words say.
- **Cause:** Genie only knew three dishes, and forgot which one the last question was about.
- **Fix:** Genie hears all dishes on the table in screen order and the one whose page is open. It remembers the last dish they talked about. Code settles words like these in both modes.

### 6. Something nobody sells said that nothing is open (level 2)
- **Did:** asked for sushi.
- **Saw:** "No open kitchen has anything right now."
- **Should see:** "No open kitchen in Pune has sushi right now."
- **Cause:** the search dropped the word it didn't know, and then described a search without it.
- **Fix:** the word stays part of the reason. A word is only a kitchen's name when no dish goes by it.

### 7. "What if I doubled it?" got no price (level 2)
- **Did:** asked "If I doubled it, how much?" or "What would three cost?".
- **Saw:** "Which dish should I look for?"
- **Should see:** the price for that many, and a bill that hasn't changed.
- **Cause:** only "How much are three?" was known.
- **Fix:** Genie works out the new total, says when it is over the limit, and adds that nothing has changed.

### 8. Genie contradicted itself after a slow review (level 2)
- **Did:** changed the order while the server was slow.
- **Saw:** "Your order has changed" and "I haven't changed anything" in one message.
- **Should see:** what really happened.
- **Fix:** a failed review after an edit says that the order has changed and how to see the total.

### 9. "Has the palak arrived?" described another order (level 2)
- **Cause:** Genie always took the newest order.
- **Fix:** a dish or a kitchen in the question picks the order. When nothing does and there are two, Genie asks.

### 10. "Something mild" suggested any dish (level 2)
- **Fix:** when nothing mild fits, the suggestion is the mildest dish that does.

### 11. "More dishes" went round in circles (level 2)
- **Did:** pressed "More dishes" until the end.
- **Saw:** the first dishes again, as if they were new ones.
- **Should see:** every dish once, and then a way back to the first six.
- **Cause:** the list began again without a word, and the server counted places in a list that had changed in the meantime.
- **Fix:** the browser sends the dishes that they have seen. After the last ones the link says "Back to the first six".

### 12. "Under 300" let a dish at ₹300 in (level 2)
- **Did:** asked for something under 300, and later for something up to 300.
- **Saw:** the same dishes and the word "under" for both.
- **Should see:** a dish at exactly ₹300 only for "up to 300".
- **Fix:** the heading, Genie, the lids and the search now all make that difference.

### 13. Limits from the chat were invisible on the card (level 2)
- **Did:** told Genie about dairy, then opened "My limits".
- **Saw:** no sign of it, although the lids said "Has dairy".
- **Should see:** ticks only for what is saved, and a list of what counts for now, each with a way to remove it.
- **Fix:** the card has a part called "Only for now, not saved".

### 14. The old name of a card (level 3)
- **Saw:** Genie talked about "Preferences".
- **Fix:** Genie says "My limits", which is what the button says.
