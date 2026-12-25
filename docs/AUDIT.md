# Audit

This is the log of the audit that began on 24 December 2026. It lists every bug that was found, what the customer saw, and how it was fixed. It is also the place to look to carry on after a break.

- **Level 1:** a wrong or unsafe order, a wrong price, a broken limit or allergy, or someone else's data.
- **Level 2:** a wrong, missing or confusing answer.
- **Level 3:** something that only looks wrong.

## Where things stand

| Part | State |
| --- | --- |
| "When nothing fits" and label questions in code | Done |
| One general search, with Genie as a reader of requests | Done. Follow-ups are tested as a rule in [follow-ups.test.ts](../test/follow-ups.test.ts) |
| Requests by field, in the place of part D | 327 written. Checks 1 and 2 pass and are part of the normal tests. Check 3 asks the real model with [live-requests.ts](../scripts/live-requests.ts), once Groq is ready |
| A. Answers against the menu | Done. 34,350 answers compared: 19,402 wrong before, 0 now |
| B. The tools, the way the judges use them | Done. Fifteen tasks in [tasks.test.ts](../test/tasks.test.ts), and 118 ways to ask for a dish in [phrases.test.ts](../test/phrases.test.ts) |
| C. The screens, as a customer | Done. Sixteen journeys at all four sizes, and every picture looked at |
| E. What is remembered | Done. Sixteen steps at all four sizes: nothing gets into the account without a yes |
| F. Every sentence | Done. Every sentence in the code, every answer to the 327 requests with and without the model, and about 290 wishes and questions that no menu can answer |

"Before" is the version of 24 December, before the audit (`2fd37a7`).

The log below has 184 bugs: 10 of level 1, 151 of level 2 and 23 of level 3. All of them are fixed. The last full pass, over `b984d5c`, found nothing new. After it, a test of every follow-up after every kind of search found four more (78, 79 and two smaller ones). The full pass after those fixes found nothing new.

### What is left

- **The real model.** Every check here used a stand-in for it. `node scripts/live-requests.ts groq` asks the real one. About 220 of the 327 requests need it, so at 100 a day it takes about three days. The script stops at the day's limit and goes on the next time. To pass, 295 of 327 must be right, and nothing may be unsafe.
- **The live site.** Nobody opened it during the audit. `GENIE_MODE=rules` in its settings would keep the model switched off.
- **Missing labels.** `npm run migrate` allows a dish without a list of allergens. The official data has no such dish, so it works without this step.
- **Pictures.** Several kinds of dishes share one picture.

## What the menu knows

These are all the fields in the database. A search can use every one of them, in both directions.

- **Dish:** name, veg, egg or non-veg mark, Jain mark, spice from 0 to 5, allergens on the label, price, cooking time, rating. The size is part of the name: Regular, Large, Combo or Special.
- **Kitchen:** name, city, cuisine, place, rating, opening hours, whether it takes orders at all, price band from 1 to 3.
- **Worked out from these:** the distance, and the minutes until the food arrives.

Nothing else is known. When someone asks for protein, calories, onions or portions in grams, Genie says that the menu doesn't say. Questions about Twiggy itself, such as paying, an address or a discount, have fixed answers in [service.ts](../src/genie/service.ts).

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

Without the model, 105 of the 327 are still answered, because buttons, exact commands and dish names never needed it. For the rest Genie says that it can't chat right now, and guesses nothing.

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

### 40. "Which one should I cancel?", when it was too late for both (level 2)
- **Did:** typed "cancel my order" with two orders that the kitchens were already cooking.
- **Saw:** "You have 2 orders on the way: … Which one should I cancel?" After choosing one, that it was too late.
- **Should see:** at once, that neither can be cancelled any more.
- **Fix:** Genie looks first at which orders can still be cancelled ([orders.ts](../src/genie/orders.ts)). With one left it says which one is too late, and asks about the other.

### 41. "Place order" on the bill of a kitchen that had closed (level 2)
- **Did:** pressed "Place order" after the kitchen had closed.
- **Saw:** the right words, "Sweet Corner 85 is closed right now. It opens at 10:00 am.", but below them still "Place order", which failed every time.
- **Should see:** a button that says what it does.
- **Fix:** a refused bill now has "Check again" and "Nothing was ordered." ([BillPaper.tsx](../web/src/table/parts/BillPaper.tsx)). Placing starts again with a new review.

### 42. On a phone, one of two orders had no button (level 2)
- **Did:** typed "cancel my order" on a phone, with two orders.
- **Saw:** a button for one order. The other one was outside the page.
- **Should see:** a button for each.
- **Fix:** the buttons go on to the next line ([twiggy.css](../web/src/table/twiggy.css)).

### 43. The old food under the new name (level 2)
- **Did:** looked for something else on a slow connection.
- **Saw:** the new names with the old pictures above them, until the new ones had loaded.
- **Should see:** an empty tin until the right picture is there.
- **Cause:** a tin kept its picture element and only changed its address. A browser shows the old picture until the new one has arrived.
- **Fix:** a new dish gets a new picture element ([Dabba.tsx](../web/src/table/parts/Dabba.tsx)).

### 44. "Add a limit" started everything over (level 2)
- **Did:** looked for sushi on a small laptop, and pressed "Add a limit".
- **Saw:** the opening. What they had looked for was gone.
- **Should see:** the limits.
- **Cause:** the leaf of the logo reaches down to that line when the heading is short, and it belonged to the button "Twiggy, start again".
- **Fix:** only the word can be pressed, not the leaf.

### 45. "Egg or no egg?" left out egg (level 2)
- **Did:** opened Egg Fried Rice and asked "egg or no egg?"
- **Saw:** "Here's what fits." Every dish with egg was closed from then on.
- **Should see:** "Egg Fried Rice has egg on its label."
- **Cause:** "no egg" counted as a wish, wherever it stood.
- **Fix:** a question with both answers in it is a question ([heard.ts](../src/genie/heard.ts), [read.ts](../src/genie/read.ts)). "Egg hai ya nahi?" and "veg or non veg?" work in the same way.

### 46. Two questions, one answer (level 2)
- **Did:** asked "is the first one spicy and does it have dairy?"
- **Saw:** "Gulab Jamun has dairy on its label." Nothing about the spice.
- **Should see:** both answers.
- **Cause:** a question could only have one subject. The rest was dropped without a word.
- **Fix:** a question now holds everything they asked, and every part gets its sentence ([look.ts](../src/genie/look.ts)). This also works for "which of these are veg and have no dairy?" and "does my order have nuts, and when does it come?"

### 47. "Yes, Fruit Custard is vegetarian" (level 1)
- **Did:** asked "is it vegan?" about a dish with dairy.
- **Saw:** "Yes, Fruit Custard is vegetarian."
- **Should see:** "No, Fruit Custard has dairy on its label."
- **Cause:** the menu has no mark for vegan, and the question was answered with the mark that comes nearest.
- **Fix:** vegan means vegetarian with no dairy and no egg on the label. Genie says exactly that, and never more than the label does.

### 48. "Add it" added another dish than the one Genie had named (level 1)
- **Did:** asked "which of these is the cheapest non veg one?" Genie said Butter Chicken. They typed "add it".
- **Saw:** Fruit Custard on the bill. It was the cheapest dish of all.
- **Should see:** Butter Chicken on the bill.
- **Cause:** the answer and "it" were worked out in two places, and only one of them knew about "non veg".
- **Fix:** the answer itself says which dish it named, and "it" is always that one.

### 49. The tiffin stood on "Cancel order" (level 2)
- **Did:** placed an order on a small phone, 360 by 640.
- **Saw:** the tiffin over "See the bill" and "Cancel order", and later over "Order again".
- **Should see:** links that can be read and pressed.
- **Fix:** on short phones the tiffin stands a little lower ([layout.ts](../web/src/table/lib/layout.ts)).

### 50. The page went on offering a dish from a kitchen that had closed (level 2)
- **Did:** pressed "Place order", read "Sweet Corner 85 is closed right now. It opens at 10:00 am.", and went back to the dish.
- **Saw:** "Add ₹272", as if nothing had happened. "Show everything" said "All six fit. Rava Upma gets to you first, in 17 minutes."
- **Should see:** that the kitchen is closed, on every page.
- **Cause:** the page remembers searches for a minute and menus for five, and the answer to one request didn't touch what it remembered from others.
- **Fix:** when the server says that a kitchen is closed, the page forgets what it had fetched before, tells the dish's page, and lays the table again ([actions.ts](../web/src/twiggy/actions.ts), `noteFor`).

### 51. "Your saved cap of ₹2,14,74,836.47" (level 2)
- **Did:** opened an account without a cap, and later typed "the price doesn't matter any more".
- **Saw:** "Okay, any price up to your saved cap of ₹2,14,74,836.47."
- **Should see:** the dishes, at any price.
- **Cause:** an account on the web has to have a budget, so "no cap" is stored as the highest amount there is. The page knew that, and Genie didn't.
- **Fix:** the highest amount counts as no cap wherever an account is read ([profile.ts](../src/profile.ts)).

### 52. "I haven't done that yet", right after doing it (level 2)
- **Did:** typed "actually, make it street food".
- **Saw:** street food, and "You also said “make it street food”. I haven't done that yet."
- **Should see:** street food.
- **Cause:** "make it" was only known from "make it two", which changes the bill.
- **Fix:** without a number, "make it" belongs to the wish ([finding.ts](../src/genie/finding.ts)).

### 53. "Is 4 the number of portions?" (level 2)
- **Did:** asked for "something rated 4.5 or higher".
- **Saw:** the right dishes, and that question.
- **Should see:** the right dishes.
- **Cause:** 4.5 was read as a 4 and a 5.
- **Fix:** a number with a decimal point never counts portions ([change.ts](../src/genie/change.ts)).

The dishes were right in all of these, so the tests of the 327 requests had passed. They now also fail when Genie asks about something, or puts something aside, that was in the request.

### 54. "More dishes" lay under "Ask" on phones (level 2)
- **Did:** asked for the best rated mild dish under ₹400, within 45 minutes, without dairy, gluten or peanut, on a phone.
- **Saw:** Genie's words took three lines and pushed the links down, under the button. A press on "Steps" asked instead. The dishes were as small as a coin.
- **Should see:** links that can be pressed, and food that can be recognised.
- **Fix:** three lines get their own room, and a wish of four lines is set a little smaller ([layout.ts](../web/src/table/lib/layout.ts)).

### 55. A question about a kitchen was answered about a dish (level 2)
- **Did:** looked at butter chicken, and asked "how long is Dosa Junction 7 open?"
- **Saw:** "No, Butter Chicken isn't from dosa junction 7. It comes from Dosa Co 25. It takes about 24 minutes to reach you."
- **Should see:** "Dosa Junction 7 is open now, until 11:00 pm."
- **Cause:** a kitchen's name only ever counted as a condition for dishes. Questions about hours, distance and ratings were tied to the dish they had looked at last.
- **Fix:** a question that names a kitchen and no dish is about that kitchen ([read.ts](../src/genie/read.ts), `aboutKitchen`). One that names both is answered from that kitchen's own menu, and a name that nobody has is said to be unknown ([look.ts](../src/genie/look.ts)).

### 56. Back took the table away instead of the card (level 2)
- **Did:** opened "My limits" or the conversation over the table on a phone, and pressed the browser's Back button to close it.
- **Saw:** the opening. The table was gone. On a laptop the card sometimes stayed open.
- **Should see:** the table, without the card.
- **Cause:** the browser's history only knew the screens, and not what lies on them.
- **Fix:** an open card has its own place in the history, and Back closes it first ([useBack.ts](../web/src/table/lib/useBack.ts)). `npm run browser` checks it.

### 57. The last dishes jumped in front of the new ones (level 2)
- **Did:** had six gulab jamuns with closed lids on the table, and asked for "something sweet over 100 and up to 200".
- **Saw:** "Here's what fits. Which one would you like? Is 200 the most you want to pay?" over the same six closed lids. The sweets that fit came after them, on the next table.
- **Should see:** the sweets that fit.
- **Cause:** when Genie asks something, the dishes stay where they are. That was also done when the same answer had just brought new ones, so the old ones were put in front.
- **Fix:** a question only keeps the old dishes when there are no new ones ([controller.ts](../src/genie/controller.ts), `wonder`). A dish that breaks a limit can also no longer stand before one that fits, whoever puts it there ([lay.ts](../src/table/lay.ts)).

### 58. "The cheapest kitchen that's open now is Masala Kitchen 17" (level 2)
- **Did:** asked "which is cheaper, Masala Kitchen 17 or Spice Express 89?"
- **Saw:** a sentence about the whole city, and a wrong one. Several other kitchens are cheaper.
- **Should see:** "Masala Kitchen 17 is cheaper, in price band 2. Spice Express 89 is in price band 3."
- **Cause:** the best of the kitchens they had named got the words for the best of all kitchens.
- **Fix:** two or three kitchens that somebody names are held against each other, with the facts of both ([look.ts](../src/genie/look.ts), `aboutKitchens`).

### 59. "4 or more" was read as "spicy" (level 2)
- **Did:** asked in Hinglish which of the dishes are "4 ya zyada teekhi".
- **Saw:** Butter Chicken among them, with a spice level of 3. "Which come from a kitchen in price band 1?" listed the prices, and "which are not from Chaat Point 23?" got "None of these is from Chaat Point 23 and not from Chaat Point 23."
- **Should see:** what was asked for, and nothing else.
- **Cause:** the code answered these questions by itself, and left out the part that it couldn't read.
- **Fix:** a question with a number that the code has no place for goes to the model ([read.ts](../src/genie/read.ts), `hasSpareNumber`). Without the model, only the plain facts are told. A price band is no price, and a kitchen that they rule out isn't one that they want.

### 60. "No, Butter Chicken isn't an onion dish." (level 1)
- **Did:** asked "does the first one have onion?" The same went for garlic, coriander and every other ingredient that no label lists.
- **Saw:** a "no", as if somebody had looked it up. "How much protein does it have?" got the price.
- **Should see:** "The menu doesn't say whether Butter Chicken has onion. Labels here don't list every ingredient."
- **Cause:** a word that is no allergen and no name of a dish was compared with the name, and it wasn't in there.
- **Fix:** there is one list of the things that people ask about and no menu here says ([silent.ts](../src/silent.ts)). A question about one of them is answered in code, with and without the model, and never with a "no".

### 61. Common phrases found nothing (level 2)
- **Did:** searched for "north indian food", "spicy food", "paneer dishes", "gluten free", "sea food" or "spicy food under 300", the way an assistant writes it into the search tool.
- **Saw:** "No open kitchen in Pune has North Indian food right now." There were 75 dishes.
- **Should see:** the same dishes as for "north indian", "spicy", "paneer", "without gluten", "seafood", and "spicy" with a price under ₹300.
- **Cause:** the search only knew single words, and took everything else for the name of a dish.
- **Fix:** a phrase is taken apart first, and every piece goes where it belongs: a word, something to leave out, a number or an order ([phrases.ts](../src/phrases.ts)). What nobody understands stays as it was said, and the answer says so.

### 62. "No open kitchen in Pune has romantic right now" (level 2)
- **Did:** asked for "something romantic". About 80 of 130 moods, occasions, tastes and cuisines went the same way.
- **Saw:** "No open kitchen in Pune has romantic right now. Would you like Idli Sambar instead?"
- **Should see:** "The menu doesn't say which dishes are romantic. Shall I show you the best rated dishes?" For Italian food, "No kitchen in Pune has Italian food."
- **Cause:** every word that wasn't on a short list counted as a dish that is sold out.
- **Fix:** only food counts as food. Everything else gets the sentence for what the menu doesn't say, or for a word that no menu mentions.

### 63. "Is it pure veg?" got the opening hours (level 2)
- **Did:** asked "does Masala Kitchen 17 have paneer?", "is it pure veg?" and "which kitchens have Italian food?"
- **Saw:** "Masala Kitchen 17 is open now, until 11:00 pm." and "19 kitchens in Pune are open now."
- **Should see:** "Yes, Masala Kitchen 17 has Kadai Paneer and Paneer Butter Masala.", "No, not everything at Masala Kitchen 17 is vegetarian." and "No kitchen in Pune has Italian food."
- **Cause:** a question about a kitchen only knew the kitchen's own facts, and never looked at its menu.
- **Fix:** it reads the menu of that kitchen ([look.ts](../src/genie/look.ts), `aboutMenu`). A question about all kitchens with a wish for food in it is a search.

### 64. Seventeen portions from Masala Kitchen 17 (level 1)
- **Did:** said "swap it for something mild from Masala Kitchen 17", and then "the second one" and "yes".
- **Saw:** "17 Jeera Rice is on your order. Your order is ₹5,797", and that from another kitchen than the one they had named.
- **Should see:** one portion, from Masala Kitchen 17.
- **Cause:** every number in a message that isn't a price or a time counted as portions. A swap also never looked at the kitchen.
- **Fix:** numbers in the name of a kitchen, hours, addresses, ratings and spice levels are no portions ([change.ts](../src/genie/change.ts), `countsIn`). A swap goes through the same checks as a search. Nothing was ever ordered without a yes to the total.

### 65. A swap with two dishes on the order took nothing away (level 1)
- **Did:** had two dishes on the order, and said "swap the butter chicken for something mild". Then picked one.
- **Saw:** three dishes on the order. With two portions of one dish, a swap left only one portion.
- **Should see:** the new dish in the place of the butter chicken, as many portions as before.
- **Cause:** while they were choosing, Genie forgot which dish had to go, and how many there were.
- **Fix:** Genie remembers the line until they have picked ([store.ts](../src/genie/store.ts), `clarify`).

### 66. "₹286, which is ₹0.01 over your limit" (level 2)
- **Did:** had butter chicken for ₹286 on the order, said "swap it for something cheaper", looked around, and then "place my order".
- **Saw:** "That would make ₹286, which is ₹0.01 over your limit, so I haven't changed your order."
- **Should see:** the total, and the question whether to order.
- **Cause:** "cheaper" became a limit of "under ₹286" for the whole order. "Quicker" did the same with the minutes.
- **Fix:** the cheapest come first, and there is no limit. When nothing is cheaper than what they have, Genie says so.

### 67. "Add something under 250" could never be added (level 2)
- **Did:** had a dish for ₹286 on the order, and asked for something else under ₹250.
- **Saw:** "That would make ₹514, which is ₹265 over your limit." On the page, the bill said that it was over their cap.
- **Should see:** the dish on the order.
- **Cause:** every price counted for the whole order.
- **Fix:** with food on the order already, a price is for the dish they are looking for. A budget is still for everything, and so is a price they set by hand ([intent.ts](../src/genie/intent.ts), `ofOrder`).

### 68. "How will I pay?" got the price of a dish (level 2)
- **Did:** asked how to pay, whether delivery is free, how to change the address, for a refund, or for the food at 8 pm.
- **Saw:** "Chole Bhature (Combo) costs ₹409.", the last search again, or "No menu in Pune mentions “refund”."
- **Should see:** the truth, in one or two sentences. Nobody pays anything, because Twiggy is a demo. The total is only the price of the dishes. The address is in their details. An order can't be planned for later.
- **Cause:** Genie only knew questions about food. Everything else went to the model, which has no facts about Twiggy.
- **Fix:** seventeen questions about Twiggy itself have fixed answers in both languages, and each is true of the code ([service.ts](../src/genie/service.ts)). They cost no request to the model. A wish for food is never taken for one of them.

### 69. "Dal makhani with jeera rice" was looked for as one dish (level 2)
- **Did:** asked for two dishes with "with" between them.
- **Saw:** "No open kitchen in Bengaluru has dal makhani jeera rice right now."
- **Should see:** both, from one kitchen.
- **Cause:** only "and" made a set. No dish can be two dishes at once, and nothing checked that.
- **Fix:** two whole dishes in one search always make a set, whoever wrote the search ([exact.ts](../src/genie/exact.ts), [controller.ts](../src/genie/controller.ts)).

### 70. "Why is it so expensive?" showed the most expensive dishes (level 2)
- **Did:** asked why a dish costs so much, or said "too expensive".
- **Saw:** "Here's what fits, most expensive first."
- **Should see:** that the menu doesn't say why, and an offer of something cheaper.
- **Cause:** the word "expensive" alone was read as an order for the dishes.
- **Fix:** "why" gets an answer and a button, and "too expensive" shows what costs less. When nothing does, Genie says so. The same goes for "why does it take so long?".

### 71. "Why is that one closed?" got the price and the label (level 2)
- **Did:** looked at a dish with its lid closed, and asked why.
- **Saw:** "Paneer Tikka Salad costs ₹270 and takes about 19 minutes. It's vegetarian, and its label has dairy."
- **Should see:** the reason. "You can't have Gulab Jamun now, because it has dairy, which you avoid."
- **Cause:** Genie answered with everything it knew about the dish, and never held it against their limits.
- **Fix:** Genie goes through every limit and names all that are in the way. When nothing is, it says that and offers to add the dish.

### 72. "What else do they have?" forgot who "they" were (level 2)
- **Did:** talked about a dish, and then asked for "their menu", when "they" close, or how far it is.
- **Saw:** "No menu in Hyderabad mentions “their”.", or "Which dish do you mean?"
- **Should see:** that kitchen's menu and its opening hours.
- **Cause:** only a kitchen named in full was understood.
- **Fix:** such words stand for the kitchen whose menu is on the table, the one in Genie's last answer, or the one that makes the dish they talked about. When none is clear, Genie asks which one. "Do they have nuts?" is still about the dishes.

### 73. "Cheap paneer", sorted by price, found nothing (level 2)
- **Did:** searched for "cheap paneer" with the tools and asked for the lowest price first, or asked for something "cheap and best".
- **Saw:** "No open kitchen in Bengaluru has cheap paneer right now." and "No menu in Bengaluru mentions “best”." Genie showed the cheapest dishes and forgot "best".
- **Should see:** paneer, cheapest first. For "cheap and best", the cheapest of the dishes that are rated 4 or higher.
- **Cause:** a search has one order. A second one stayed behind as a word, and then no menu knew it.
- **Fix:** the price sets the order, and the other wish becomes a limit that everybody can see: rated 4 or higher, within 30 minutes, or within 5 km ([phrases.ts](../src/phrases.ts)). An order that was chosen for the whole search stays. Genie does the same, whichever of the two wishes the model heard.

### 74. "Bangalore" was refused in Bengaluru (level 2)
- **Did:** searched with the tools for the city Bangalore, Bombay or Madras, on an account in that same city. Or searched for the words "veg" and the cuisine South Indian.
- **Saw:** "Your account is set to Bengaluru, so only kitchens in Bengaluru can deliver to you." And no vegetarian South Indian food at all.
- **Should see:** the dishes.
- **Cause:** only the official spelling of a city counted. "Veg" was looked for in the names of dishes, and no South Indian dish has it in its name.
- **Fix:** the old names of the cities stand for the new ones ([profile.ts](../src/profile.ts), `resolveCity`). A word such as "veg" or "jain" on its own says how somebody eats ([browse.ts](../src/browse.ts)).

### 75. An allergy to lactose or cashews closed the whole menu to the tools (level 2)
- **Did:** left out "lactose", "cashew", "wheat" or "peanuts and tree nuts" with the tools. Genie understands all of these.
- **Saw:** "The labels here don't mention that allergy, so nobody can tell which dishes are safe for you."
- **Should see:** no dish with dairy, tree nuts, gluten, or either kind of nuts, and the rest of the menu.
- **Cause:** the tools had a list of seven other names. Genie reads the dictionary of the whole app.
- **Fix:** one dictionary for both ([profile.ts](../src/profile.ts), `normalizeAllergens`). The label for a whole group covers each part of it. What no label covers, such as fish or sesame, still leaves out every dish. The description of the tool names the seven labels.

### 76. "Non spicy aloo paratha" found everything but that (level 2)
- **Did:** searched with the tools for a dish in the words that people use: "show me aloo paratha", "non spicy aloo paratha", "biryani between 200 and 300", "4 star dosa", "cheap street food", "dosa within an hour".
- **Saw:** 450 dishes for "non spicy aloo paratha", and "No open kitchen in Bengaluru has show aloo paratha right now." for the first one.
- **Should see:** the same as for the exact search for that dish.
- **Cause:** the phrases were tested one at a time, so each new one could fall into a gap.
- **Fix:** 118 ways to ask for a dish were tried with all 46 dishes on the menu, and compared with the exact search for the same. 32 of these ways went wrong. All of them now find the same dishes in the same order ([phrases.ts](../src/phrases.ts)). Genie was given the same ways, with a model that hears them right, and five more went wrong there. Two tests go through all of them ([phrases.test.ts](../test/phrases.test.ts)).

### 77. "Is Dosa Express any good?" was answered with two dosas (level 2)
- **Did:** asked about a kitchen without the number at the end of its name: its rating, its distance, or whether it is vegetarian.
- **Saw:** "Mysore Masala Dosa: depends on the kitchen. Masala Dosa: depends on the kitchen."
- **Should see:** "Dosa Express 2 is rated 3.7 out of 5."
- **Cause:** only a name with its number counted as a kitchen, so "dosa" was read as food.
- **Fix:** the name counts without its number as well ([wants.ts](../src/wants.ts), `kitchensIn`). When a city has two kitchens of one name, the answer has both. When it has none, Genie says so.

### 78. "Only veg" after "paneer under 400" lost the price (level 2)
- **Did:** asked for "paneer under 400", and then for "only veg", "faster" or "nearest first".
- **Saw:** paneer dishes for more than ₹400. The limit was gone from the bar, and nobody had said so.
- **Should see:** the same search with one thing changed.
- **Cause:** "under 400" stands on the bar as ₹399. A model that repeats the 400 from the older message was taken for one that makes up a number, and then the whole limit was dropped.
- **Fix:** when nobody can place the number, the limit from before stays, for prices and for minutes ([check.ts](../src/genie/check.ts), `backed`). 70 follow-ups were tried after each of 17 searches, with a model that hears them right. A test goes through all of them, each after two of the searches ([follow-ups.test.ts](../test/follow-ups.test.ts)).

### 79. "More, but cheaper" after "biryani" showed the cheapest dishes of the whole city (level 2)
- **Did:** asked for biryani, and then for "more, but cheaper".
- **Saw:** the cheapest dishes from every kitchen, and no biryani. The page had forgotten it as well.
- **Should see:** biryani, cheapest first.
- **Cause:** a model has to give back the whole new search. When it gave back only the change, nothing noticed that the rest was missing.
- **Fix:** when a message only changes something, and the plan has lost all of the last search, the rest goes back in ([finding.ts](../src/genie/finding.ts), `onTop`). The same holds when a model says no more than "any price". A message that may ask for something new, such as "something spicy", is left to the model. The follow-ups were tried with a model that gives back only the change, and the second test in [follow-ups.test.ts](../test/follow-ups.test.ts) does the same.

### Smaller ones

| Did | Saw | Now | Level |
| --- | --- | --- | :-: |
| "Butter chicken for three, under ₹600" | Six open lids, and the words "3 portions of the cheapest butter chicken cost ₹684, and your limit is ₹600" | The lids count the portions as well: "₹84 over" | 2 |
| Said yes to "Shall I look for something cheaper?" with food on the order | The same dishes again, and none of them could be added | Only dishes for what is left of the limit: "You have ₹214 left for it." If there are none, Genie says so | 2 |
| "Make it 3" was too expensive, then yes to "something cheaper" | Three portions of the new dish next to the old one | The new dish takes its place | 2 |
| "Is the second one the cheapest?" when three dishes cost ₹228 | "Yes, Butter Chicken is the cheapest of these, ₹228." | "Yes. Aloo Paratha, Butter Chicken and Jeera Rice are equally the cheapest, ₹228 each." | 2 |
| Asked "really?" or "sure?" after a question about a label | "Yes, I have just checked again. Here's what fits." | The same question answered again, about the same dish | 2 |
| Said "the first one" after "Which one do you mean: Butter Chicken, Butter Chicken (Large) or …?" | The first dish on the table took its own place on the order | The first one that Genie has named | 2 |
| Picked a dish for a swap that was on the order already | "Something went wrong, and I haven't done that." | "Jeera Rice is on your order already. Which other dish would you like?" | 2 |
| "Butter chicken hata kar kuch sasta do" | The butter chicken was gone, and nothing else happened | A swap: the cheapest dishes, and the pick takes its place | 2 |
| "Doosra wala do" | Two portions, because "do" also means two | One portion | 2 |
| Searched for "sweet" with the tools, in a city without sweets | Prawns and fish from Sweet Corner 85 | "No open kitchen in Mumbai has anything sweet right now." | 2 |
| Left out "nuts allergy" with the tools | "The menu doesn't say which dishes have nuts allergy." | Everything without peanuts and tree nuts | 2 |
| Asked for "dosa, idli" with the tools | "No open kitchen in Mumbai has idli dosa right now." | Either of them | 2 |
| Asked for haggis, Jain, under ₹100 and within 45 minutes | "Shall I show you something Jain, under ₹100, within 45 min anyway?", and there was nothing like that | Genie looks before it offers, and says "Nothing else fits your limits either. You can change them above." | 2 |
| Asked for something Thai | It was read as "thali" | "No kitchen in Pune has Thai food." | 2 |
| Asked "which dishes are creamy?" | "The menu doesn't say which dishes have creamy." | "… which dishes are creamy." | 3 |
| Asked for something sugar free | "Did you mean sugar free, without sugar or sugar free with sugar?" | "The menu doesn't say which dishes are sugar free." | 2 |
| "Any kitchen is fine actualy" | "There's no kitchen called Any Kitchen in Pune." | Every kitchen again | 2 |
| "Which of these comes from the best kitchen?" | "The best kitchen is Butter Chicken" | "Butter Chicken is from the best kitchen, Masala Kitchen 17, rated 4.7 out of 5." | 2 |
| "Which of these come from Chaat Point 23?" | "Gulab Jamun, Rasmalai and Rasmalai" | "Gulab Jamun and 2 Rasmalai are from Chaat Point 23." | 3 |
| "Which of these are not rice dishes?" | "Chilli Paneer and Veg Manchurian are no rice. The others aren't." | "Chilli Paneer and Veg Manchurian aren't rice dishes. The others are." | 2 |
| "Is the first one a rice dish?" | "No, Butter Chicken isn't rice. It has meat or fish." | "No, Butter Chicken isn't a rice dish." | 3 |
| "Kya pehla wala combo hai?" and other questions in Hinglish | English pieces in the middle: "a combo portion nahi hai", "under ₹150 nahi hai", "from Chaat Point 23 hain" | Hinglish throughout | 3 |
| "Something mild and vegetarian" without the model | "No kitchen in Pune has a dish called “mild and vegetarian”." | "Genie can't chat right now. Try a dish name, or use the limits above." | 2 |
| Avoided peanut, where no gulab jamun has a list of allergens | "The closest gulab jamun doesn't say which allergens it has." | "Every gulab jamun that's open now has no list of allergens, and you avoid peanut." | 2 |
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
| "How much time will it take?" | "Gulab Jamun costs ₹186." | The minutes | 2 |
| "Is this good for kids?" | The rating | The menu doesn't say, and what it can do instead | 2 |
| "How much is my order?" | "I can only help with food and your orders." | The total and the time | 2 |
| "Is my order veg?" | A search for vegetarian dishes | Yes or no, about the dishes on the bill | 2 |
| "Which of these are Chinese or sweet?" | "None of these is Chinese food and sweet." | The names of those that are either | 2 |
| "Which of these are spicy?" | Six numbers | The names of the spicy ones | 3 |
| Pressed "Always avoid …" | The dishes swapped their places | They stay where they are | 3 |
| Looked beside the bill right after ordering | Words that didn't fit any more | The words from before, until the bill has gone | 3 |
| Opened My limits on a phone, after naming limits in the chat | The pencil lay over the last "Remove" | It lies below | 3 |
| Pressed one of Genie's answers next to the bill | The dish beside the bill turned into another one in plain sight | It slides away, and the new ones come in under their lids | 3 |
| Chose another city with a dish on the bill, on a phone | The note was a column of six short lines | Two lines, and the buttons below | 3 |
| Asked for sushi while every kitchen was closed | Four sentences | Two: "Every kitchen in Pune is closed until 10:00 am, and none of them has sushi. Would you like …?" | 3 |
| Typed only "peanuts?" | "With peanuts" and "Without peanut" | "With peanuts" and "Without peanuts" | 3 |
| Avoided meat, and looked at fish | "Has meat" on the lid | "Meat or fish" | 3 |
| Asked "which of these is the quickest, and what does it cost?" with two equally quick | "… 24 minutes each. It costs ₹272." | What each of them costs. "Add it" then asks which one | 2 |
| Asked "inme se sabse sasti kaunsi hai aur kitni der lagegi?" | A new search | The cheapest on the table, and its minutes | 2 |
| Asked about "dosa co 25" | "… isn't from dosa co 25" | "… isn't from Dosa Co 25" | 3 |
| Asked for something crispy, and then for something under ₹200 | "The menu doesn't say which dishes are crispy", again and again | Said once. The next search does without that word | 2 |
| "Keep it", "their one", "the biggest" | "No menu in Pune mentions “keep”." | Words that are no food are never looked for | 2 |
| "Add one more" right after ordering | "Your order is empty." | The kitchen has that order already, so it can't be changed | 2 |
| "Is the butter chicken spicy?" | A search for spicy butter chicken | How spicy it is, from 1 to 3 of 5 | 2 |
| "These are all the same", "not what I asked for" | The same dishes again | An apology, what Genie looked for, and what they can say next | 2 |
| "Surprise me", "what do you recommend?" | "Which dish should I look for?" | The best rated of what they are looking at | 2 |
| "One more jeera rice" with nothing on the order | "Your order is empty." | Jeera rice, as a first dish | 2 |
| "Yes, but not now" to a review, without the model | "Genie can't chat right now." | Nothing is ordered, and how to see the total again | 2 |
| "Biryani and something sweet" | "No open kitchen in Mumbai has sweet biryani right now." | Two dishes. One kitchen makes only one of them, so they pick one to start with | 2 |
| "Biryani with raita" as a vegetarian | "Nothing else fits your limits either", over six open lids | The menu doesn't say which dishes have raita, and an offer to show biryani anyway | 2 |
| "That's all", "bas", "kitna hua?" | "Which dish should I look for?", or "No menu in Mumbai mentions “hua”." | The order and its total | 2 |
| "Actually no" | The last search again | "Okay, nothing has changed." | 2 |
| Searched for "dal makhani with jeera rice", "dosa/idli" or "chinese and south indian" with the tools | "No open kitchen in Bengaluru has dal makhani jeera rice right now." | Either of them, because no dish is both | 2 |
| "Veg and tasty" with the tools | "No menu in Bengaluru mentions “and”." | Everything vegetarian. Words that say nothing are left out together with their "and" | 2 |
| "Veg and rice", or "veg food with rice", with the tools | 370 dishes that are vegetarian or rice | Vegetarian rice | 2 |
| Cuisine "Desserts" and the words "sweet dish" with the tools | It was read as "Sweet sweets" | "Something sweet" | 3 |
| "Two biryanis", "biryani for 2 people" or "biryani open now" with the tools | "No open kitchen in Mumbai has two biryani right now." | Biryani, with two portions in the price where they said how many | 2 |
| "Masala Dosa from Dosa Express" in one phrase with the tools | "No open kitchen in Mumbai has masala dosa dosa express right now." | Masala dosa from every kitchen of that name | 2 |
| "Chiken biryani" with the tools | "No menu in Mumbai mentions “chiken”." | Typing mistakes are put right, the way Genie does it | 2 |
| Typed "chinese restaurant" or "veg restaurant" | "There's no kitchen called Chinese Restaurant in Mumbai." | Chinese food, or vegetarian food | 2 |
| Typed "vada pav free of dairy" | "Did you mean without vada pav or vada pav?" | Vada pav without dairy | 2 |
| Asked the tools for something "around 300", and Genie for the same | ₹240 to ₹360 from the tools, up to ₹300 from Genie | Up to ₹300 from both | 2 |
| "When do they close?" with nothing on the table, and then "Dosa Express" | The menu of Dosa Express 2 | "Dosa Express 2 is open now, until 11:00 pm." The question waits for the name. "Is it a good place?" asks which kitchen, and not which dish | 2 |
| Said "haan cancel kar do" when Genie asked whether to cancel an order | The same question again, while the minute for cancelling ran out | The order is cancelled, as with "yes, cancel it". It counts for nothing else | 2 |
| "With paneer" after "biryani" | Every paneer dish, and no biryani in sight | Paneer biryani. "With" adds to the last search | 2 |
| "I am vegetarian", "are you sure?" or "more, but cheaper" on a kitchen's own menu | Dishes from every kitchen, or "Which dish should I look for?" | The menu of the same kitchen | 2 |
