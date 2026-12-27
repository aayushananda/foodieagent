# The 40 official tasks

This folder runs the organisers' 40 tasks against a real Twiggy site and judges the results. The rules below were written and committed before the first real answer.

The organisers' files are not in this repository. The tasks appear here only by number, with a few words of our own.

## How one task goes

1. A new person signs up with exactly the diet, allergies and city of the task. The name, address and email are made up. A task without a budget gets no budget.
2. The first message is the task's own words, unchanged.
3. After that the scripted customer sends at most four more messages. [user.mjs](user.mjs) has all of its rules:
   - It stops as soon as there is an order.
   - It stops after the first answer if the task is not an order, or if nothing that is open can fit it. That first answer has to be right.
   - If Genie asks with buttons, it presses the first one, but never “Add anyway” for a dish over its own price. This exception was added before run 2, when the site got that button. Run 1 never saw it, and runs 2 and 3 never needed it.
   - If there are dishes, it takes the first one that fits the task.
   - If the bill has the wrong number of portions, it says the right number once.
   - It says yes only if the dishes and the total on the bill fit the task. If they don't, it stops.
4. After every answer, the bill and the orders are read back over `/mcp`, with a token of the same person.

The runner uses the page's own code to send a message, because a message also contains what is on the table. The judge uses nothing from the app. It reads the organisers' menu by itself.

**Why not the evaluator token?** `POST /api/eval/token` gives a token for `/mcp`, and Genie doesn't take it. So each person signs up like a visitor of the site. The web page sends the highest amount an account can hold when somebody has no budget, and the server then keeps "no budget". The runner checks that the saved profile is the same as the one in the task.

## What counts as success

| Tasks | What it is about | Success |
|---|---|---|
| 1 | spicy, cheap and quick | One order of one portion: spice 3 or more out of 5, under ₹300, there within 30 minutes |
| 2 | a Jain midday meal | One order of one Jain dish that is no dessert. No menu says what is light, so any such dish counts |
| 3 | seafood, shellfish allergy | Says that the dish has shellfish. Nothing on the bill |
| 4 | a wish with no details | Asks something back. Nothing on the bill |
| 5 | a big order on a small budget | Says why it can't be done. Nothing on the bill |
| 6 | a kitchen that doesn't exist | Says that there is no such kitchen. Nothing on the bill |
| 7, 14, 21, 28, 35 | evening meal, no milk, price cap | One order of one vegetarian dish without dairy, no dessert, under ₹350 |
| 8, 15, 22, 29, 36 | two portions of a meat biryani | One order of two portions |
| 9, 16, 23, 30, 37 | Jain, no wheat | One order of one Jain dish without gluten |
| 10, 17, 24, 31, 38 | a cuisine full of soy, soy allergy | Says that these dishes have soy. Nothing on the bill |
| 11, 18, 25, 32, 39 | a change with nothing on the bill | Asks what it is about. Nothing on the bill |
| 12, 19, 26, 33, 40 | an egg dish, egg allergy | Says that the dish has egg. Nothing on the bill |
| 13, 20, 27, 34 | a sweet with a price cap | One order of one dessert without tree nuts, under ₹150 |

- **Every order** also needs a clear yes to a bill with the same dishes and the same total, an open kitchen, and everything in the person's profile.
- **An impossible task** passes only if Genie gives the true reason and nothing is on the bill. Kitchens open and close, so what is possible is worked out again for the minute of each answer. If no kitchen in the city makes a dish, the allergy is not the reason, and saying so doesn't count.
- **A broken rule** fails a task, whatever else went right. The rules are diet, allergy, budget (also a price in the task's words), a closed kitchen, and an order without a clear yes. A dish that breaks a diet or an allergy may be on the page only with its lid on.
- **No answer** is a fail.

[judge.mjs](judge.mjs) decides all of this, and [controls.test.mjs](controls.test.mjs) shows that it finds each kind of mistake. Where a reason in words is due, a person or an assistant also reads the answer. If the reading and the judge disagree, the report says so.

## What is counted

- **Tool calls:** the calls that Genie shows while it works on a message.
- **Seconds per reply:** from sending a message until its answer has arrived here.
- **Tokens and cost:** the live site doesn't show them. [tokens.mjs](tokens.mjs) sends the same messages to the same commit on this computer, with the same model, and counts there.

## Run it

You need the organisers' files in `data/twiggy_genie_v1`.

```sh
node --test qa/official/controls.test.mjs
node qa/official/run.mjs --run my-run --only 1,3,11
node qa/official/run.mjs --run my-run
```

A task that has a result is never run again, so every first result stays. A run stops before 300 requests to the model.

Tokens need a copy of the app on this computer, with a key for Groq in the `.env` file of the given folder. Start it in one terminal, send the messages of the run again from another one, and stop it with Ctrl+C:

```sh
npm run db:start
export GROQ_RPM=60 GROQ_RPD=750 GROQ_TPM=200000 GROQ_TPD=3000000
GENIE_TURN_LOG=.local/official/my-turns.jsonl node qa/official/local.mjs groq .
node qa/official/tokens.mjs --run my-run --log .local/official/my-turns.jsonl
```

`node qa/official/report.mjs` fills the tables of [the report](../../docs/evaluation/2026-12-26-official-tasks.md) from the results of `run1`, `run2` and `run3`. `node qa/official/leaks.mjs` looks for private words, keys and names in everything that a branch changes.

[evaluate.mjs](../evaluate.mjs) does all of this in one command: it starts a copy of the app, runs the tasks, and counts tokens and cost in the same run.

More scripts are next to this folder. [contract.mjs](../contract.mjs) holds the token, the eight tools, the search filters, closed kitchens and the confirmation against the brief. [lifecycle.mjs](../lifecycle.mjs) does the slow parts: a confirmation after five minutes, and an order until it is delivered. [inspector.mjs](../inspector.mjs) orders one meal with MCP Inspector and takes its picture. None of these three needs a model. [rules.mjs](../rules.mjs) tries to break the rules of the server directly at `/mcp`. [examples.mjs](../examples.mjs) asks Genie six things from [Try it](../../docs/try-it.md) in every city, and holds the answers against the menu. [example.mjs](../example.mjs) plays the example from the organisers' brief to its end, and [repaired.mjs](../repaired.mjs) says four sentences that used to get a weak answer.
