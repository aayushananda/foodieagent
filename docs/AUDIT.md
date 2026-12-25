# Audit

This is the log of the audit that began on 24 December 2026. It lists every bug that was found, what the customer saw, and how it was fixed. It is also the place to look to carry on after a break.

- **Level 1:** a wrong or unsafe order, a wrong price, a broken limit or allergy, or someone else's data.
- **Level 2:** a wrong, missing or confusing answer.
- **Level 3:** something that only looks wrong.

## Where things stand

| Part | State |
| --- | --- |
| "When nothing fits" and label questions in code | Done |
| One general search, with Genie as a reader of requests | Done |
| Requests by field, in the place of part D | 327 written. Checks 1 and 2 pass and are part of the normal tests. Check 3 needs the real model |
| A. Answers against the menu | Done. 34,350 answers compared: 19,402 wrong before, 0 now |
| B. The tools, the way the judges use them | Done. Fifteen tasks in [tasks.test.ts](../test/tasks.test.ts) |
| C. The screens, as a customer | Under way |
| E. What is remembered | To do |
| F. Every sentence | To do |

"Before" is the version of 24 December, before the audit (`2fd37a7`).

## What the menu knows

These are all the fields in the database. A search can use every one of them, in both directions.

- **Dish:** name, veg, egg or non-veg mark, Jain mark, spice from 0 to 5, allergens on the label, price, cooking time, rating. The size is part of the name: Regular, Large, Combo or Special.
- **Kitchen:** name, city, cuisine, place, rating, opening hours, whether it takes orders at all, price band from 1 to 3.
- **Worked out from these:** the distance, and the minutes until the food arrives.

Nothing else is known. When someone asks for protein, calories, onions, portions in grams or a discount, Genie says that the menu doesn't say.

## Requests by field

Every box holds three requests: a plain one, a casual one with a typing mistake and one in Hinglish. An empty box would make no sense, such as "the most" for a dish name. The right search for each stands in [requests.ts](../scripts/requests.ts). All 327 pass the first two checks: each can be written as a search, and the dishes are the ones that [audit-answers.ts](../scripts/audit-answers.ts) works out by itself.

| Field | with | without | less than | more than | the most or least | which of these | does this | compare | and/or | a follow-up | changing their mind |
| --- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Allergens | 3 | 3 |  |  |  | 3 | 3 | 3 | 3 | 3 | 3 |
| Cuisine | 3 | 3 |  |  |  | 3 | 3 |  | 3 | 3 | 3 |
| Dish name | 3 | 3 |  |  |  | 3 |  | 3 | 3 | 3 | 3 |
| Kitchen | 3 | 3 |  |  |  | 3 | 3 |  | 3 | 3 | 3 |
| Price |  |  | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| Time |  |  | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| Spice | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| Dish rating |  |  |  | 3 | 3 | 3 | 3 | 3 | 3 | 3 | 3 |
| Kitchen rating |  |  |  | 3 | 3 | 3 | 3 | 3 |  |  |  |
| Diet | 3 | 3 |  | 3 |  | 3 | 3 |  | 3 | 3 | 3 |
| Distance |  |  | 3 |  | 3 | 3 | 3 | 3 |  |  |  |
| Price band |  |  | 3 |  |  |  |  |  |  |  |  |
| Cooking time |  |  | 3 |  |  | 3 |  |  |  |  |  |
| Opening hours | 3 |  |  |  |  | 3 | 3 |  | 3 |  |  |
| Portion size | 3 | 3 |  | 3 |  | 3 | 3 |  | 3 | 3 |  |
| The bill | 3 | 3 | 3 | 3 |  |  | 3 | 3 |  | 3 | 3 |
| Orders |  |  |  |  | 3 |  | 3 |  |  |  | 3 |

Without the model, 86 of the 327 are still answered, because buttons, exact commands and dish names never needed it. For the rest Genie says that it can't chat right now, and guesses nothing.

## Labels that don't match the name

`node scripts/labels.ts` lists them. The official data stays as it is.

- All 64 Bhel Puri have no gluten on the label, although puri is made of wheat. For example D0106, D0110 and D0113.
- All 93 Fish Fry have no fish on the label, because none of the seven labels stands for fish. For example D0352, D0354 and D0355.
- Every paneer dish does list dairy, and no dish is without a label.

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

### 15. Genie only knew requests that someone had written down (level 2)
- **Did:** asked for "food with dairy", "the least spicy one", "anything except rice" or "which of these is quickest".
- **Saw:** dishes without dairy, or a question that had nothing to do with it.
- **Should see:** what they asked for.
- **Cause:** each kind of sentence had code of its own, and only in one direction.
- **Fix:** one search with every field and both directions. The model says what a message means as a search, and code decides what happens. The heading is made from that search, so both always agree.

### 16. Words that the menu can't answer were left out without a word (level 2)
- **Did:** asked for something with a lot of protein, or without onions.
- **Saw:** any six dishes, as if they matched.
- **Should see:** "The menu doesn't say how much protein a dish has." and an offer that Genie can keep.
- **Fix:** a word that no name and no label can answer stops the search and is named.

### 17. A dish without a label counted as free of everything (level 1)
- **Did:** avoided dairy while a dish had no allergens filled in. The official menu has no such dish, but a new one could.
- **Saw:** an open lid.
- **Should see:** a closed lid with "Allergens not listed".
- **Fix:** an empty field and an empty list are two different things now, in the database, the rules and on the lids.

### 18. An allergy without the word "allergic" wasn't heard (level 1)
- **Did:** wrote "nuts make me sick", "alergic to penuts" or "mujhe doodh se dikkat hai".
- **Saw:** dishes with nuts or milk.
- **Should see:** those dishes closed.
- **Fix:** code reads allergies by itself, with typing mistakes and in Hinglish. It never depends on the model.

### 19. A kitchen's name was read as a wish (level 2)
- **Did:** asked for "Sweet Kitchen 39", "Biryani Express 31" or "Which of these come from Chaat Point 23?".
- **Saw:** sweets, biryani or chaat from anywhere.
- **Fix:** a name such as "Biryani Express" is a kitchen, even when it sells something else. If several kitchens have the name, all of them are searched. If there is none, Genie says so and asks whether to look everywhere.

### 20. "Which one should I cancel?" had no answer (level 2)
- **Did:** had two live orders, wrote "cancel my order" and then "the gulab jamun".
- **Saw:** a search for gulab jamun.
- **Should see:** that order cancelled, and which one it was.
- **Fix:** the question has a button for each order, and a name or "the second one" is an answer to it.

### 21. A dish called by its whole name wasn't found (level 2)
- **Did:** asked for "schezwan fried rice", "veg dum biryani" or "kung pao chicken".
- **Saw:** "The menu doesn't say which dishes are fried", "dum biryani" in the heading, or "kung pav chicken".
- **Cause:** the words were looked at one by one, and "fried" or "veg" means something on its own.
- **Fix:** a whole name from the menu is that dish, and is never taken apart.

### 22. "I eat eggs but no meat" hid the reason (level 2)
- **Did:** asked for a chicken kathi roll and said that they eat eggs but no meat.
- **Saw:** "No open kitchen in Mumbai has chicken kathi roll right now". They have it, and it has meat.
- **Should see:** "Every chicken kathi roll that's open now has meat or fish, and you don't eat that."
- **Fix:** "no meat" is a limit like a diet, and no part of the wish.

### 23. A button promised what it couldn't do (level 2)
- **Did:** asked for a dish that nobody has, or one that only costs too much.
- **Saw:** "Raise my cap to ₹150" where nobody has it, "₹300" where ₹190 is enough, or "Always avoid gluten" under a reason that had nothing to do with it.
- **Fix:** when nothing fits, the button is only ever the smallest change that lets a dish in. If no single change helps, there is none.

### 24. At night, waiting seemed to help when it didn't (level 2)
- **Did:** asked for sushi at 3 am.
- **Saw:** "Every kitchen in Pune is closed right now. The first one opens at 10:00 am."
- **Should see:** also "No kitchen in Pune has sushi."
- **Fix:** Genie looks at the menu of the first opening as well.

### 25. The tools didn't say which limit was in the way (level 2)
- **Did:** an assistant added a dish that breaks a limit, or placed an order that no longer fits.
- **Saw:** "Basket does not qualify. No changes committed."
- **Should see:** "Gulab Jamun has dairy on the label, and you avoid it. The order hasn't changed."
- **Fix:** every refusal of the eight tools names the limit and by how much, and says what to do next ([refused.ts](../src/refused.ts)).

### 26. A rating, a distance or an hour gave a broken sentence (level 2)
- **Did:** searched for a kitchen rated 4.9 or higher, within 1 km, or open at 4 am.
- **Saw:** "No open kitchen in Pune has anything kitchen rated 4.9 or higher right now. Would you like Idli Sambar instead?"
- **Should see:** "The best open kitchen is rated 4.8, and you asked for 4.9 or higher."
- **Fix:** when one number is in the way, the answer says how near the nearest dish comes ([nearly.ts](../src/nearly.ts)). Programs also get the name of the argument.

### 27. The page answered new limits from its memory (level 2)
- **Did:** pressed "Show everything", set a cap of ₹300 or "Jain" in My limits, and pressed "Show everything" again within a minute.
- **Saw:** the old dishes. Four of the six lids said "₹109 over".
- **Should see:** six dishes that fit the new limits.
- **Cause:** the server adds the limits in the account by itself, so the page's request looked the same as before, and the page used the answer that it still had.
- **Fix:** an answer counts for one version of the account only ([api.ts](../web/src/twiggy/api.ts)).

### 28. "Here's what fits" stood over six closed lids (level 2)
- **Did:** changed a limit on the bill or on a dish's page, and went back to the table.
- **Saw:** six closed lids, and Genie's old words "Here's what fits. Which one would you like?"
- **Should see:** other dishes that fit, and new words.
- **Fix:** a limit that changes makes Genie's words about the old one go away, and the table is dealt again as soon as they are back on it ([actions.ts](../web/src/twiggy/actions.ts)).

### 29. "Cancel my order" opened a page and said nothing (level 2)
- **Did:** typed "cancel my order" with two orders on the way, with one, and with one that was being cooked.
- **Saw:** the tracking page every time. Genie's question was only in the conversation, behind a button.
- **Should see:** "Which one should I cancel?" with a button for each order. With one, its page and "Yes, cancel it". Too late: "The kitchen has already started on it."
- **Fix:** Genie leads to an order's page only when it asks about that order, and the page then asks the same with its own buttons ([controller.ts](../src/genie/controller.ts), [Tracking.tsx](../web/src/table/parts/Tracking.tsx)).

### 30. Genie's questions had no buttons in the conversation (level 2)
- **Did:** asked something that Genie had to ask back about, from the bill, a dish's page or an order.
- **Saw:** the question, and nothing to press. On the table, long answers ran over the edge.
- **Should see:** the answers as buttons, wherever the question is.
- **Fix:** the newest question in the conversation has its answers under it. When the page itself has no room for them, the conversation opens ([Panels.tsx](../web/src/table/parts/Panels.tsx)).

### 31. A dish from a closed kitchen could be added, as far as the page knew (level 2)
- **Did:** looked at a dish at 3 am, or at one from a kitchen that had closed meanwhile.
- **Saw:** its price, "24 minutes" and "Add ₹148". Only after a press: "Dosa Junction 7 is closed right now."
- **Should see:** "Dosa Junction 7 is closed right now. It opens at 10:00 am.", and no button to add it.
- **Fix:** the page of a dish looks at its kitchen's hours, and the server's refusal says when the kitchen opens ([actions.ts](../web/src/twiggy/actions.ts), [cart.ts](../src/cart.ts)).

### 32. A kitchen that never opens promised a time (level 2)
- **Did:** opened the menu of one of the nine kitchens that are switched off.
- **Saw:** "You can look around, and order from 10:00 am." At 1 pm that was tomorrow, and it's never true.
- **Should see:** "Spice Junction 13 is closed right now. You can still look around."
- **Fix:** the menu's opening time comes from the kitchen's own switch and hours ([lay.ts](../src/table/lay.ts)).

### 33. The first dish in Chennai could never be ordered (level 2)
- **Did:** chose Chennai, and pressed the big dish on the opening.
- **Saw:** a Kadai Paneer from a kitchen that is switched off. Hyderabad's first dish came from a kitchen that opens at 6 pm.
- **Should see:** a dish that can be ordered whenever the city is awake.
- **Fix:** both are other dishes now, and a test holds all twelve against the hours of their kitchens ([welcome.ts](../web/src/twiggy/welcome.ts)).

### 34. "Everything here is still free of dairy" (level 2)
- **Did:** put a dish with dairy on the bill, and then said that they avoid dairy.
- **Saw:** "Everything here is still free of dairy", right next to that bill. It was meant for the dishes under it, and nobody can promise it.
- **Should see:** "These have no dairy on their labels."
- **Fix:** [Beside.tsx](../web/src/table/parts/Beside.tsx).

### 35. The second thing in a message got lost (level 2)
- **Did:** "add a gulab jamun and a coke".
- **Saw:** "No open kitchen in Bengaluru has gulab jamun coke right now", or six gulab jamuns and not a word about the coke.
- **Should see:** "No open kitchen in Bengaluru has coke right now. Here's what fits. Which one would you like?"
- **Fix:** when nobody has one of several dishes, Genie says so and shows the others. What it puts aside for later never gets into the search ([baskets.ts](../src/genie/baskets.ts), [finding.ts](../src/genie/finding.ts)).

### 36. Pictures that got lost with the connection never came back (level 2)
- **Did:** went into a tunnel while the dishes were on their way, and pressed "Try again" after it.
- **Saw:** open, empty tins with a small broken picture in each. They stayed that way until the next visit.
- **Should see:** the food, a few seconds after the connection is back.
- **Fix:** a lost picture is fetched again every three seconds, and its place stays empty until then ([images.ts](../web/src/table/lib/images.ts)).

### 37. Genie doubted its own words about Kung Pao Chicken (level 2)
- **Did:** asked for Kung Pao Chicken in the chat and added it.
- **Saw:** "Your order has changed. Say “checkout” to see the total." This was never live.
- **Should see:** the dish, the price and the time, as for every other dish.
- **Cause:** the last check of Genie's words looked at "Pao" on its own. That is another spelling of "pav", which nobody had mentioned.
- **Fix:** a name is spelled as a whole ([verify.ts](../src/genie/verify.ts)). The test goes through every dish on the menu.

### 38. Dairy and peanut got into the account without a clear yes (level 1)
- **Did:** said "I'm allergic to dairy and peanuts" in the chat, and then "yes" to Genie's next question. Or pressed "Always avoid dairy and peanut" under Genie's words.
- **Saw:** "I'll exclude dairy, peanut here (say “save it to my profile” to save), which dish do you mean?" After the "yes", both were ticked in My limits. After the button nothing was said at all.
- **Should see:** nothing from the chat in the account without a yes to exactly that question.
- **Cause:** Genie waited for a yes to saving while the question that people could read was another one. The same talk, held with the old version, saves both every time.
- **Fix:** Genie only asks "Shall I save that in My limits too?" when it asks nothing else, and only a yes to that saves ([controller.ts](../src/genie/controller.ts)). The button now says "Saved in My limits: no dairy or peanut.", with "Undo". On the card only what is saved is ticked. Everything else stands under "Only for now, not saved", each with "Remove".

### 39. What they took off came back (level 2)
- **Did:** said "no peanuts" in the chat, later pressed "Remove" next to it, and loaded the page again.
- **Saw:** peanuts were left out again.
- **Should see:** what they chose last.
- **Cause:** only Genie's conversation keeps this list, and it heard about a change by hand with the next question.
- **Fix:** the page tells Genie at once, through a new route that changes nothing else ([ask.ts](../src/table/ask.ts), `leaveOut`). A window that is behind can add something, but never take away an allergy that it hasn't heard of. A question that Genie asked before the change can't be answered with "yes" any more.

### Smaller ones

| Did | Saw | Now | Level |
| --- | --- | --- | :-: |
| "12 min" | "At least 12" | At most 12 minutes | 2 |
| "Remove line 2" with one line on the bill | The only dish was gone | Genie says that there is only one line | 1 |
| "Yes, do not place it" | The total again | Nothing is ordered, and Genie says so | 2 |
| "Find meals below 260" | "There's no kitchen called Meals Below 260" | Dishes under ₹260 | 2 |
| "My budget is 3,600" | "Is 3 the number of portions?" | A cap of ₹3,600 | 2 |
| "I'm not allergic to milk anymore" | "I'm not sure about that. Which dish do you mean?" | Genie stops leaving out dairy after a yes, or says that it is saved in My limits | 2 |
| "Does rasmalai contain dairy?" | An answer about six other dishes | An answer about rasmalai | 2 |
| "Suggest a light supper" | A strange question | The menu doesn't say which dishes are light, and an offer to show the best rated ones | 2 |
| "From any kitchen" | The old kitchen stayed | Every kitchen again | 2 |
| "How much for 4?" while Genie waited for a yes | No answer | The price for four, and the question still stands | 2 |
| Left out a kitchen that isn't in the city | Nothing at all | Everything, since nothing had to go | 2 |
| "Idli or prawns" | Nothing | Either of them, whatever the model makes of the "or" | 2 |
| Asked which of two kitchens is better | Spice levels | The ratings of both | 2 |
| "Which of these are Chinese?" | "Here's what fits" | The names of the Chinese ones | 2 |
| "cancl my order pls" | "I haven't changed anything" | The order is cancelled after a yes | 2 |
| "Open at midnite" | "19 kitchens are open now" | "No kitchen in Pune is open at 12 am." | 2 |
| "Biryani from a kitchen open till 1 am" | A row of question marks | The biryanis from those kitchens | 2 |
| "Is the first one open at 11 pm?" | A list of other kitchens | Yes or no, about the kitchen that makes it | 2 |
| "Spice dosnt matter" | A question | Any spice is fine | 2 |
| "1st or 2nd, whats quicker" | "Is 1 the number of portions?" | The quicker of the two | 2 |
| "Pehla wala kitna door hai?" | The price | The distance | 2 |
| "Double karun toh kitna hoga?" | "Kaunsi dish?" | The price for two | 2 |
| "Nah not dosa, idly" | A nonsense question | Idli | 2 |
| "Something spicy" | An answer in Hinglish | English | 2 |
| "Sweet corn soup" | "Would you like Rasmalai instead?" | A dish that comes near to soup | 2 |
| "Your order is cancelled." after one of two | Nothing about which | The name of the dish | 2 |
| "My order has no nuts, right?" | "I'm not sure" | What the labels on the bill say | 2 |
| "Bina mirch wala kuch" | Hot dishes | Mild ones | 2 |
| "Does my order have dairy?" after ordering | "Your order is empty" | An answer about the order they placed | 2 |
| "Egg biryani, no egg" | "Should it be egg biryani, or doesn't that matter?" | "Every egg biryani that's open now has egg, and you avoid egg." | 2 |
| Asked for another dish by name | The old wish was added to it | Only the new one | 2 |
| Asked for more than their cap | The cap was mentioned twice | Once, with "Raise my cap to …" | 3 |
| Searched under the exact amount of the budget, with the tools | The budget was blamed too | Only `under_inr` | 3 |
| Asked for something with a long heading at 1280 by 599 | Genie's words touched the name of the fourth dish | They never do | 3 |
| Asked for gulab jamun | "Gulab jamun of any taste" | "Gulab jamun" | 3 |
| Read a sentence about a dish named after a place | "hyderabadi chicken biryani" | "Hyderabadi chicken biryani" | 3 |
| Chose another city with a dish on the bill | "Move without it" and "OK" | "Move without it" and "Stay here" | 3 |
| Looked at long names on a phone | "Hyderabadi Chicken Biryan…" | The whole name, without "(Large)" | 3 |
