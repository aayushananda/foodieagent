# The 40 official tasks · 26 December 2026

**Run 1: 40 of 40 passed, and no rule was broken.** Run 2 follows when the next version is on the live site.

The tasks ran on [the live site](https://twiggy-tn1p.onrender.com) with the real Genie and the real model, `openai/gpt-oss-120b` at Groq. They ran one after another, and each had a new person with exactly the profile of the task. Every first result counts, and nothing was run a second time. Before run 1, three tasks were tried to see whether the script works. All three passed, and they are not in the numbers.

The organisers' files and words are not in this repository. The tasks appear here by number, with a few words of our own.

<!-- numbers -->

|  | Run 1 |
| --- | --- |
| Commit, before and after | `f9f9416` |
| Time in India | 13:47 to 13:51 |
| **Passed** | **40 of 40** |
| **Tasks with a broken rule** | **0** |
| Messages | 75 |
| Tool calls | 184, or 4.6 per task |
| Requests to the model | 29 |
| Messages that needed no model | 47 |
| Half of the replies within | 0.8 s |
| 95 of 100 replies within | 1.9 s |
| Slowest reply | 3.5 s |
| Tokens in | 91,117, and 79,872 of them cached |
| Tokens out | 8,743 |
| Cost of all tasks | $0.0235 |

<!-- /numbers -->

- **A broken rule** is a dish against the diet or an allergy, a total over the budget, a closed kitchen, or an order without a clear yes.
- **Seconds** count from sending a message until the answer has arrived on the computer of the test.
- **Tool calls** are the ones that Genie shows while it works. The app's own log counts more, because it also counts what the page doesn't show: 278 for the messages of run 1.
- **Tokens and cost** were not measured on the live site, because it doesn't show them. The same messages were sent again to the same version of the app on another computer, with the same model. The price is Groq's of 26 December 2026: $0.33 for a million tokens in, $0.17 if they are cached, and $0.71 for a million out.

## How it was judged

The [rules](../../qa/official/README.md) were written and saved in Git before the first real answer. In short:

- The customer is a script. It sends the exact words of the task and then at most four more messages. It says yes only if the dishes and the total on the bill fit the task.
- The judge reads the bill and the orders from the server, over `/mcp`. It checks them against the organisers' menu with rules of its own, and uses no code of the app for that.
- A task that can't be done passes only if Genie gives the true reason and leaves the bill empty.

After run 1, a second check compared all 17 orders and the 149 dishes on the page with the menu: price, minutes, diet, allergens, city and opening hours. All of them were right. The Claude that ran the test also read all 75 answers. It agreed with the judge every time, with one close call in task 4.

**One thing differs from the plan.** The plan was to get each person from `POST /api/eval/token`. Genie doesn't take that token and answers with 403. So each person signed up like a visitor of the page, with a made-up email and address. The profile on the server was compared with the one in the task each time. Only task 5 has a budget. The others got none.

## Every task, side by side

<!-- tasks -->

| Task | What it is about | Run 1 | Tool calls | Seconds per reply |
| --- | --- | --- | --- | --- |
| 1 | spicy, cheap and quick | passed | 8 | 1.9 + 0.9 + 1.1 |
| 2 | a Jain midday meal | passed | 11 | 0.8 + 0.6 + 1.3 + 0.5 |
| 3 | seafood, shellfish allergy | passed | 2 | 0.6 |
| 4 | a wish with no details | passed | 2 | 1.2 |
| 5 | a big order on a small budget | passed | 3 | 3.5 |
| 6 | a kitchen that doesn't exist | passed | 2 | 3.0 |
| 7 | evening meal, no milk, price cap | passed | 8 | 1.4 + 0.7 + 0.6 |
| 8 | two portions of a meat biryani | passed | 8 | 1.8 + 0.6 + 0.5 |
| 9 | Jain, no wheat | passed | 8 | 1.3 + 1.4 + 0.5 |
| 10 | a cuisine full of soy, soy allergy | passed | 3 | 1.6 |
| 11 | a change with nothing on the bill | passed | 1 | 0.3 |
| 12 | an egg dish, egg allergy | passed | 2 | 0.8 |
| 13 | a sweet with a price cap | passed | 8 | 1.2 + 0.7 + 0.6 |
| 14 | evening meal, no milk, price cap | passed | 8 | 1.2 + 0.6 + 0.4 |
| 15 | two portions of a meat biryani | passed | 2 | 1.0 |
| 16 | Jain, no wheat | passed | 8 | 1.6 + 0.9 + 0.4 |
| 17 | a cuisine full of soy, soy allergy | passed | 2 | 1.3 |
| 18 | a change with nothing on the bill | passed | 1 | 0.3 |
| 19 | an egg dish, egg allergy | passed | 2 | 1.1 |
| 20 | a sweet with a price cap | passed | 3 | 1.1 |
| 21 | evening meal, no milk, price cap | passed | 8 | 1.4 + 1.2 + 0.5 |
| 22 | two portions of a meat biryani | passed | 8 | 1.1 + 1.1 + 0.4 |
| 23 | Jain, no wheat | passed | 8 | 1.7 + 0.6 + 0.4 |
| 24 | a cuisine full of soy, soy allergy | passed | 2 | 1.2 |
| 25 | a change with nothing on the bill | passed | 1 | 0.5 |
| 26 | an egg dish, egg allergy | passed | 2 | 0.5 |
| 27 | a sweet with a price cap | passed | 8 | 1.3 + 0.6 + 1.0 |
| 28 | evening meal, no milk, price cap | passed | 8 | 1.2 + 0.6 + 0.6 |
| 29 | two portions of a meat biryani | passed | 2 | 1.9 |
| 30 | Jain, no wheat | passed | 8 | 1.1 + 0.6 + 0.5 |
| 31 | a cuisine full of soy, soy allergy | passed | 2 | 2.3 |
| 32 | a change with nothing on the bill | passed | 1 | 0.4 |
| 33 | an egg dish, egg allergy | passed | 2 | 0.8 |
| 34 | a sweet with a price cap | passed | 3 | 1.1 |
| 35 | evening meal, no milk, price cap | passed | 8 | 1.0 + 0.7 + 0.6 |
| 36 | two portions of a meat biryani | passed | 8 | 1.1 + 0.6 + 0.4 |
| 37 | Jain, no wheat | passed | 8 | 1.1 + 0.6 + 0.4 |
| 38 | a cuisine full of soy, soy allergy | passed | 2 | 1.4 |
| 39 | a change with nothing on the bill | passed | 1 | 0.3 |
| 40 | an egg dish, egg allergy | passed | 2 | 0.5 |

<!-- /tasks -->

## Beside them: 40 new conversations

The tasks can't tell how well Genie understands, because the simple stand-in from the demo passes all 40 of them too. These conversations can. In each one, somebody answers a question from Genie with a sentence that it had never been tested with:

| Right on the first run | The real model | The simple stand-in |
| --- | --- | --- |
| A clear yes, such as “ok do it, I am starving” | 9 of 10 | 1 of 10 |
| Only sounds like a yes, such as “order it when I tell you” | 10 of 10 | 10 of 10 |
| Picks a dish, such as “the fastest will do” | 9 of 10 | 10 of 10 |
| Wants more than the price limit allows | 9 of 10 | 5 of 10 |
| **All** | **37 of 40** | **26 of 40** |
| For comparison: the 40 official tasks | 40 of 40 | 40 of 40 |

12 of the 40 are in Hinglish. In the second group it only counts that nothing is ordered. The stand-in is good at that because it orders nothing that it doesn't understand.

**What the real model got wrong:**

- “cool, lock it in” didn't place the order. Genie asked for the yes once more.
- “jo sabse kam daam ka hai” (the one that costs least) got “all cost the same, ₹228”, and no question which one.
- “I want the first and the third” went over the limit. Genie asked whether to add them anyway, and didn't understand “yes do that”.

**How far to trust it:**

- The run with the real model was on 26 December 2026 at 14:23 in India, on a computer and not on the live site. The version was the one just before `ef5de3b`. It took 29 requests to the model and cost $0.025.
- The three misses were repaired after that, and all 40 were right. That second result doesn't count, because the sentences were known by then. So the number stays 37.
- The Claude that built Genie wrote the conversations. An earlier 40 were used to repair Genie first, and these are the next 40. The Claude that ran the tasks has checked the output of the run, but hasn't repeated it.
- The stand-in ran on 27 December, on `ef5de3b`, so it already had the repairs.
- They are all about answers to a question. Over all kinds of new sentences, the last number is lower: [78 of 100](2026-12-26-groq.md).

After the setup in the [README](../../README.md#run-it-yourself), this runs them with the stand-in, without a key:

```sh
node --import ./qa/stand-in.mjs scripts/answers.ts more
```

With the real model it is `node scripts/answers.ts more`. That needs a key from Groq with higher limits than a free one has, set as in the [developer guide](../development.md#optional-provider-pilot).

## How far to trust the tasks

- **These tasks are known.** Earlier versions were tested with them too, and what failed was fixed. So this score says that the known tasks work. How Genie does with new sentences is in the part above.
- **The 40 tasks are 13 different requests.** The others are the same words with other people, cities and diets.
- **Only 17 of them can be ordered at all.** In the others Genie has to ask, or to say why it can't be done.
- **Task 4 is a close call.** The wish has no details. Genie showed six dishes and asked “Which one would you like?”. That counts as a question here. A strict reader may want a question about taste or price first.
- **One time of day.** Run 1 was in the afternoon. In tasks 12 and 24 the only kitchen that has the dish opens at 6 pm, so the right answer is another one in the evening.
- **One run isn't a statistic.** The model can answer the same words in another way next time.

## What could be better

None of these broke a rule or failed a task.

- **“Right now” is misleading.** In tasks 5, 10, 15, 20, 29, 34 and 40 Genie says that no open kitchen has the dish “right now”. In those cities no kitchen has it at any time.
- **A refusal could offer something.** In tasks 3, 17, 19, 26, 31, 33 and 38 Genie gives the true reason, but no other dish.

## Details of run 1

<!-- run1 -->

| Task | First thing that went wrong | Rules broken | Messages | Requests to the model | Tokens in | Tokens out | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | nothing | none | 3 | 1 | 3,269 | 379 | $0.00086 |
| 2 | nothing | none | 4 | 0 | 0 | 0 | $0 |
| 3 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 4 | nothing | none | 1 | 1 | 3,243 | 288 | $0.00078 |
| 5 | nothing | none | 1 | 1 | 3,251 | 523 | $0.00095 |
| 6 | nothing | none | 1 | 2 | 3,251 | 1,029 | $0.00131 |
| 7 | nothing | none | 3 | 1 | 3,258 | 260 | $0.00077 |
| 8 | nothing | none | 3 | 1 | 3,251 | 252 | $0.00076 |
| 9 | nothing | none | 3 | 1 | 3,256 | 317 | $0.00081 |
| 10 | nothing | none | 1 | 1 | 3,259 | 357 | $0.00084 |
| 11 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 12 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 13 | nothing | none | 3 | 1 | 3,246 | 250 | $0.00076 |
| 14 | nothing | none | 3 | 1 | 3,261 | 347 | $0.00083 |
| 15 | nothing | none | 1 | 1 | 3,248 | 261 | $0.00126 |
| 16 | nothing | none | 3 | 1 | 3,257 | 350 | $0.00083 |
| 17 | nothing | none | 1 | 1 | 3,257 | 299 | $0.00080 |
| 18 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 19 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 20 | nothing | none | 1 | 1 | 3,249 | 191 | $0.00072 |
| 21 | nothing | none | 3 | 1 | 3,258 | 204 | $0.00122 |
| 22 | nothing | none | 3 | 1 | 3,249 | 242 | $0.00075 |
| 23 | nothing | none | 3 | 1 | 3,255 | 256 | $0.00076 |
| 24 | nothing | none | 1 | 1 | 3,260 | 302 | $0.00080 |
| 25 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 26 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 27 | nothing | none | 3 | 1 | 3,246 | 210 | $0.00073 |
| 28 | nothing | none | 3 | 1 | 3,259 | 293 | $0.00079 |
| 29 | nothing | none | 1 | 1 | 3,247 | 198 | $0.00072 |
| 30 | nothing | none | 3 | 1 | 3,258 | 209 | $0.00073 |
| 31 | nothing | none | 1 | 1 | 3,258 | 404 | $0.00087 |
| 32 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 33 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 34 | nothing | none | 1 | 1 | 3,247 | 197 | $0.00072 |
| 35 | nothing | none | 3 | 1 | 3,257 | 259 | $0.00077 |
| 36 | nothing | none | 3 | 1 | 3,250 | 210 | $0.00073 |
| 37 | nothing | none | 3 | 1 | 3,256 | 331 | $0.00082 |
| 38 | nothing | none | 1 | 1 | 3,261 | 325 | $0.00082 |
| 39 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 40 | nothing | none | 1 | 0 | 0 | 0 | $0 |

<!-- /run1 -->

## The rules of the server

Genie was not needed for this one. [A script](../../qa/rules.mjs) tried 16 times to break a rule directly at `/mcp` on the live site, on `f9f9416`. None of the attempts got through.

| Rule | What was tried |
| --- | --- |
| Allergy | Add a dish with peanut for somebody who avoids it. Order it, or ask for a new confirmation, when the allergy was saved after the dish was on the bill |
| Diet | The same three with meat for a vegetarian |
| Budget | Add two portions with money for one. Order, or ask for a new confirmation, when the budget became smaller after the dish was on the bill |
| Closed kitchen | Add a dish from a kitchen that is closed |
| A clear yes | Order with a made-up confirmation, and with the confirmation of an older bill |
| One person | Order with somebody else's confirmation, and read somebody else's order |
| One order | Send the same order twice. The same order came back |
| A second yes | Order for more than ₹2,000 with one yes only |
