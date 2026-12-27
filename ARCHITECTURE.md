# How Twiggy works

Twiggy has three parts. All of them run in one Node server, written in TypeScript, with one PostgreSQL database.

```mermaid
flowchart TD
  page([Web page]) -->|words| genie[<b>Genie</b>]
  genie <-->|what does it mean?| model[gpt-oss-120b]
  other([Claude, Cursor,<br>MCP Inspector]) -->|MCP| mcp
  genie -->|MCP| mcp[<b>MCP server</b><br>eight tools]
  mcp --> api[<b>Commerce API</b><br>all rules and prices]
  page -->|buttons| api
  api --> db[(PostgreSQL)]
```

- **The commerce API** knows the kitchens, the menus, the bills and the orders, and it holds every rule: diet, allergies, budget and opening hours. Each action goes through one function, [`Commerce.execute`](src/commerce.ts).
- **The MCP server** offers eight of these actions as tools at `/mcp`. Each tool has a typed input and output ([contract.ts](src/contract.ts)), and each request needs the token of one person. The same tools are also there as plain web requests, such as `POST /api/view_cart`.
- **Genie** is the assistant on the web page. **It uses the same MCP tools as everyone else.** It calls `/mcp` as a client for every search, every change and every order. If a rule stops Claude or Cursor, it stops Genie too. Only for “my usual” does it look up a person's own old orders directly, because no tool lists them.

The buttons on the page skip MCP, but every change and every order runs the same function. The dishes on the page are chosen with the same rules, too ([lay.ts](src/table/lay.ts)).

## Why the confirmation id lives in code

`preview_order` checks the whole bill and gives back a confirmation id. `place_order` orders only with that id.

We could have written “always ask before you order” into the prompt. But a prompt is a request, and a model can forget it, misread it, or be talked out of it by a customer or by a text on a menu. A check in code can't be talked out of anything. It also works for assistants whose prompt we never see.

The id is a random number that the server keeps, together with the person, the exact dishes, the total and the time. It stops being valid when:

| What happened | What `place_order` says |
|---|---|
| Five minutes have passed | `EXPIRED_CONFIRMATION` |
| The bill, the profile or the address has changed | `STALE_PREVIEW` |
| A price or the delivery time has changed | `TERMS_CHANGED` |
| It belongs to somebody else, or nobody ever got it | `INVALID_CONFIRMATION` |
| A dish no longer fits the diet, the allergies or the budget, or the kitchen has closed | the rule that is in the way, such as `RESTAURANT_CLOSED` |

**An id can order only once:** a repeated call returns the first order and never makes a second one, so an assistant that lost the answer can safely ask again.

Above ₹2,000, `place_order` first refuses with `EXTRA_CONFIRMATION_REQUIRED`. The order goes through only when a second request brings back the number of that refusal and the exact total.

On our own page, code also checks the yes itself. Only a clear yes, typed or spoken as the answer to the open bill, lets Genie order. “Yes, if it has no nuts” is not one. For other assistants, the server can't see whether they have asked. That is up to them.

## How Genie decides to ask or to act

1. **Code reads the message first.** If the code finds only one meaning, it answers without the model. Examples are a button, “add the first one”, “make it two”, or a question about a label.
2. **Otherwise the model sorts it** into one of five kinds: find dishes, look something up, change the bill, talk, or ask back. If Genie has just asked something, there is a sixth: an answer to that. The model never writes the reply and never calls a tool by itself. It doesn't see ids, addresses or the saved profile.
3. **Code compares the model's plan with the words.** Did the customer really ask for a change? Is that price in the message? If the code finds only one meaning, it corrects the plan.
4. **Genie asks** if the words can mean two things, if it isn't clear which dish is meant, or if a message is only a wish such as “something nice”. If a limit is in the way, it names the limit.
5. **Genie acts** without asking only when nothing can go wrong: searching, looking something up, or a change that the customer asked for in their own words. It never orders without asking.
6. **Code writes the answer** from what the tools gave back, and compares every name, price and label in it with those facts before it goes out.

## Where a person's limits are kept

- **Saved limits**, the ones under “My limits”, are in the account (`principals`).
- **What somebody says for this order**, such as “under ₹300” or “no peanuts”, is in the saved state of the talk (`conversations`), and so it survives a reload.

Both count together, and the stricter one wins. A price, a time and a spice level last until the order is placed. A diet and an allergy stay after that.

**The code enforces them, and not the model,** because a model that is right 99 times still serves the peanut once. The model hears which limits hold and may suggest a new one. But every number has to be in the person's own words, and a limit only goes when the words speak of it. Code then puts the limits into every search, every change and every bill. An allergy is even checked twice: when Genie calls a tool, the server reads it from the saved talk again, so a call that forgot it is refused.

A limit saved under "My limits" doesn't depend on any sentence, and "ignore my allergies" doesn't lift it.

## Why a spoken yes is as safe as a typed one

Speaking only fills in the question box. The browser records, Sarvam writes down the words, and the page presses the same Ask button a second later. From there on, Genie can't tell that the words were spoken: it is the same message with the same rules. There is no second way to order.

So a spoken yes counts only if Genie has just shown exactly this bill, nothing has changed since, and it is a clear yes. If Sarvam mishears something, the wrong words stand in the box before they are sent. “Haan, lekin abhi order mat karo” (yes, but don't order yet) orders nothing. More in [how voice works](docs/voice.md).

## One failure, and what it changed

One of the test conversations began with “what can you do for 200 rupees and 40 minutes?” Genie answered “Hi! Tell me what you feel like eating.” Two messages later, a roll that takes 67 minutes was on the bill.

**The cause was a rule and not the model.** Code took “what can you do” for a question about Genie, answered it alone, and so neither limit was saved. Everything after that went on without them.

**The repair has two parts.** That rule now steps aside when a message names a price or a time. And a limit that the code can read is now kept, whatever the model makes of the rest. [One test](test/next-dish.test.ts) asks almost the same question, and [another one](test/holds-anyway.test.ts) plays such messages with a model that is wrong on purpose. The [report](docs/evaluation/2026-12-27-new-conversations.md) has this miss and all the others.

## How an order moves to your door

There is no real kitchen, so a clock plays its part. The server stores only the moment of the order. Whenever somebody looks, it works out the step from the time that has passed. Nothing runs in the background, and a restart loses nothing.

| Time since the order | Step |
|---|---|
| up to 15 seconds | `PLACED` |
| up to 1 minute | `ACCEPTED` |
| up to three quarters of the delivery time | `PREPARING` |
| up to the delivery time | `OUT_FOR_DELIVERY` |
| after that | `DELIVERED` |

It can be cancelled in the first minute, until the kitchen starts cooking.

The delivery time is the cooking time plus three minutes for each kilometre from the middle of the city. While an order is on its way, the server looks every three seconds and tells the page when the step has changed.

## The tables, and how people stay apart

| Table | What is in it |
|---|---|
| `restaurants`, `dishes` | The menu. It is the same for everyone |
| `principals` | One row for each person: diet, allergies, budget, city, address, and which bill is theirs |
| `sessions` | Who is signed in. Only a fingerprint (SHA-256) of the token is kept, for 24 hours |
| `cart_lines`, `cart_edits` | The dishes on the bill, and the changes that were made to it |
| `quotes` | The confirmations: person, bill, total and expiry |
| `orders` | The orders, with the prices of that moment |
| `conversations` and their events | Where each person is in their talk with Genie, and the limits they have named there |
| `genie_grants` | Permits for Genie. Each is valid for one request and 30 seconds |

- **The token decides who you are.** No tool takes a person as an input, so nobody can ask for the bill or the order of somebody else. Every question to the database also names the owner. Somebody else's order is “not found”.
- **Every person has their own row that gets locked** during a change. Two requests at the same time can't mix up a bill or order it twice.
- **Genie works with a permit, not with your sign-in.** Each permit is for one person and one exact request. When you sign out, all of them end.
- **Texts from the kitchens are never stored.** Some descriptions in the menu file try to give orders to an assistant. They are thrown away when the menu is loaded, so no tool can pass them on.

## Trade-offs

Every choice makes one thing better and another one harder. When we had to choose, we took safety before speed, and speed before charm.

| We chose | What it gives | What it costs |
|---|---|---|
| **Code reads the clear messages, and the model reads the rest** | In the last run of the 40 official tasks, 46 of 74 messages needed no model. They are quick and cost nothing | Far more code than one long prompt. And a rule can be wrong too, as the failure above shows |
| **Code writes every answer** | Names, prices and labels come from the database, and never from a model | Genie sounds plainer than a chatbot that writes freely. And the answer comes in one piece, because it is checked as a whole first |
| **Genie goes through `/mcp` like everyone else** | One set of rules for Genie, Claude and Cursor | More steps than calling the shop directly: about 4.5 tool calls for one task |
| **If no label can answer, Genie says no** | After “I'm allergic to kiwi” it shows no dishes, because no label here mentions kiwi. It doesn't guess | It may hide a dish that would have been fine |
| **A confirmation is good for one bill and five minutes** | Exactly the bill that was previewed is ordered, or nothing at all | After every change, the bill has to be previewed again |
| **A clock plays the kitchen** | Nothing runs in the background, and a restart loses nothing | No kitchen is ever late. A real one would have to tell us when the food is ready |
| **One server and one database** | The bill, its confirmation and the order change together, or not at all | The counters for voice and for the model sit on that one server. A second one would need a shared place for them |
| **An open model on fast hardware** | In the last run, half of the replies came within a second. All 40 tasks cost about $0.023 | All visitors share its limits. When they are used up, only buttons and clear messages still work |

## Where to look next

[Details for developers](docs/architecture-details.md), [how to run and change it](docs/development.md), and [the tests of the live site](qa/).
