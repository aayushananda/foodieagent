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
- **Genie** is the assistant on the web page. **It uses the same MCP tools as everyone else.** It calls `/mcp` as a client and can't reach the menu, the bills or the orders in any other way. If a rule stops Claude or Cursor, it stops Genie too.

The buttons on the page skip MCP, but they run the same function with the same rules.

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

**An id can order only once.** If it is sent again after the order, the server gives back the first order and doesn't make a second one. So an assistant that lost the answer can safely ask again.

Above ₹2,000, `place_order` first refuses with `EXTRA_CONFIRMATION_REQUIRED`. The order goes through only when a second request brings back the number of that refusal and the exact total.

On our own page, code also checks the yes itself. Only a clear yes, typed as the answer to the open bill, lets Genie order. “Yes, if it has no nuts” is not one. For other assistants, the server can't see whether they have asked. That is up to them.

## How Genie decides to ask or to act

1. **Code reads the message first.** If there is only one way to understand it, code answers without the model. Examples are a button, “add the first one”, “make it two”, or a question about a label.
2. **Otherwise the model sorts it** into one of five kinds: find dishes, look something up, change the bill, talk, or ask back. The model never writes the answer and never calls a tool by itself. It doesn't see ids, addresses or the saved profile.
3. **Code compares the model's plan with the words.** Did the customer really ask for a change? Is that price in the message? If the words can only mean one thing, code corrects the plan.
4. **Genie asks** if the words can mean two things, if it isn't clear which dish is meant, or if a message is only a wish such as “something nice”. If a limit is in the way, it names the limit.
5. **Genie acts** without asking only when nothing can go wrong: searching, looking something up, or a change that the customer asked for in their own words. It never orders without asking.
6. **Code writes the answer** from what the tools gave back, and compares every name, price and label in it with those facts before it goes out.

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
| `conversations` and their events | Where each person is in their talk with Genie |
| `genie_grants` | Permits for Genie. Each is valid for one request and 30 seconds |

- **The token decides who you are.** No tool takes a person as an input, so nobody can ask for the bill or the order of somebody else. Every question to the database also names the owner. Somebody else's order is “not found”.
- **Every person has their own row that gets locked** during a change. Two requests at the same time can't mix up a bill or order it twice.
- **Genie works with a permit, not with your sign-in.** Each permit is for one person and one exact request. When you sign out, all of them end.
- **Texts from the kitchens are never stored.** Some descriptions in the menu file try to give orders to an assistant. They are thrown away when the menu is loaded, so no tool can pass them on.

## Where to look next

[Details for developers](docs/architecture-details.md), [how to run and change it](docs/development.md), and [the tests of the live site](qa/).
