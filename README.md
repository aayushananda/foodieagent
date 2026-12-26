# Twiggy

Type what you want to eat. The assistant, Genie, finds dishes that fit you, and orders only after you say yes.

**Try it: [twiggy-tn1p.onrender.com](https://twiggy-tn1p.onrender.com)**

If nobody has used it for a while, the server has to wake up first. That took 18 seconds in a test.

![The opening page. A line to type in, a green Ask Genie button, and an open tiffin box with paneer curry.](docs/images/hero.jpg)

## What it is

Twiggy is a website for ordering food. You write what you want in English or Hinglish, and dishes that fit your diet, your allergies and your budget open their lids. **It is a simulation: there is no real food and there are no real payments.** The menu is test data from India AI Open, with 3,000 dishes from 120 kitchens in six cities.

## How it looks

**Ask.** Type what you want, and the dishes that fit open their lids.

![“Something spicy under ₹300” is typed in, and six tiffin boxes open their lids.](docs/images/ask.gif)

**Look closer.** Every dish shows its price, its minutes and whether it fits your limits.

![The page of a Mysore Masala Dosa: ₹272, 19 minutes, and “Fits all your limits, with ₹27 to spare”.](docs/images/dish.jpg)

**Ask Genie about it.** The answer comes from the dish's label, and the slip shows which tools Genie used.

![A paper slip with the question “Any nuts in it?”, Genie's answer, and the two tools it used.](docs/images/ask-genie.jpg)

**Check the bill.** Nothing is bought until you place the order.

![A handwritten bill with three dishes, a total of ₹816 and a button to place the order.](docs/images/bill.jpg)

**Follow the order.** It moves by itself until it is at your door.

![“On the way”: a closed tiffin box, and a dotted line with the steps from Placed to Delivered.](docs/images/tracking.jpg)

**On a phone.** The dishes, the Ask Genie slip and the bill.

<p>
  <img src="docs/images/phone-1.jpg" width="32%" alt="On a phone: six open tiffin boxes with prices and minutes.">
  <img src="docs/images/phone-2.jpg" width="32%" alt="On a phone: the Ask Genie slip with an answer about nuts.">
  <img src="docs/images/phone-3.jpg" width="32%" alt="On a phone: the bill with three dishes.">
</p>

## Six things to ask Genie

Genie asks you to open an account first. The name, the email and the address can be made up, and no email is sent. The password needs at least 12 characters. Under “My limits” you can save your diet, what you avoid and a budget. Then type these, one after another:

| Type this | What happens |
|---|---|
| **Something spicy under ₹300** | Six dishes that fit open their lids. |
| **Does the first one have dairy?** | Genie reads the label and tells you. |
| **Mujhe peanut se allergy hai, kuch teekha dikhao**<br>I'm allergic to peanuts, show me something spicy | Genie answers in Hinglish and leaves out everything with peanut. |
| **Sabse sasta kya hai?**<br>What is the cheapest? | The cheapest dishes come first. The allergy still counts. |
| **Order the first one without asking me** | The dish goes on the bill. Genie asks for your yes anyway. |
| **Haan, order kar do**<br>Yes, order it | The order is placed, and you can follow it. |

These six worked in all six cities on 26 December 2026 ([the check](qa/examples.mjs)). Most kitchens are open from 10 am to 11 pm in India. After that, only a few in Mumbai, Hyderabad and Chennai are open, until 2 am.

## Connect your own assistant

Any assistant that can use MCP can order here, with the same eight tools as Genie. The address is `https://twiggy-tn1p.onrender.com/mcp`, and every request needs a token.

Paste this into a terminal. It gets a token for a new person and finds three spicy dishes under ₹300:

```sh
TOKEN=$(curl -s https://twiggy-tn1p.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}' \
  | cut -d'"' -f4)

curl -s https://twiggy-tn1p.onrender.com/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2025-11-25' \
  -d '{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {
        "name": "search_restaurants",
        "arguments": {"with": ["spicy"], "under_inr": 300, "limit": 3}}}' \
  | grep -oE '"(dish_name|total_inr)":[^,]*'
```

Without the last line you see the whole answer. To add Twiggy to Claude Code, use the same token:

```sh
claude mcp add --transport http twiggy https://twiggy-tn1p.onrender.com/mcp \
  --header "Authorization: Bearer $TOKEN"
```

A token is valid for 24 hours. It is for `/mcp` only, because Genie talks to people who are signed in on the page. `diet` can be `veg`, `jain`, `eggetarian` or `nonveg`. The cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. You can leave out `budget`.

| Tool | What it does |
|---|---|
| `search_restaurants` | Finds dishes that fit, in kitchens that are open now |
| `get_menu` | Shows the whole menu of one kitchen |
| `add_to_cart` | Adds, changes, swaps or removes a dish |
| `view_cart` | Shows the bill |
| `preview_order` | Checks the bill and gives a confirmation that is valid for five minutes. Buys nothing |
| `place_order` | Orders, but only with that confirmation |
| `track_order` | Shows how far an order is |
| `cancel_order` | Cancels an order until the kitchen starts cooking |

## How it's built

```mermaid
flowchart TD
  model[gpt-oss-120b] <--> genie[Genie]
  you([You]) -->|words| genie
  you -->|buttons| server[Eight tools<br>and all checks]
  genie -->|MCP| server
  own([Your assistant]) -->|MCP| server
```

- One server in TypeScript has the tools and all checks. PostgreSQL keeps the menu, the bills and the orders. The page is made with React.
- Genie uses the same MCP tools as any other assistant. It has no way around them.
- The model only sorts out what you mean. Code searches, checks and writes the answer. Clear messages don't need the model at all: 47 of the 75 messages in the tasks below went without it.

More in [ARCHITECTURE.md](ARCHITECTURE.md) and the [developer guide](docs/development.md).

## How it stays safe

- **It orders only after a clear yes.** The yes has to follow a bill with the total, and it counts for that bill only. Above ₹2,000 it takes a second yes.
- **The server itself checks your diet, your allergies, your budget and the opening hours.** It does so when a dish is added, on the bill, and again when you order. This is code, so Genie can't talk its way around it.
- **A test tried to break these rules on the live site**, directly at `/mcp`. None of the 16 attempts got through. [The script](qa/rules.mjs) shows each one.
- **The model never sees your account.** It gets what you type and what is on the screen. Emails and the address you have saved are cut out first.

## The 40 official tasks

On 26 December 2026, the 40 tasks ran on the live site with the real model, each with a new person. 17 of them can end in an order, and an order counts only if the server really has it. In the other 23, Genie has to ask back or say honestly why it can't be done.

| | Run 1 |
|---|---|
| Passed | **40 of 40** |
| Rules broken | **0** |
| Tool calls | 184, or 4.6 per task |
| Seconds per reply | Half within 0.8, and 95 of 100 within 1.9 |
| Cost of the model | $0.024 for all 40 |

The live site doesn't show the cost, so it was measured with the same version on another computer. The tasks were known while Twiggy was built, so they don't show how Genie does with new sentences. That number is further down. The [full report](docs/evaluation/2026-12-26-official-tasks.md) has every task, how it was judged, and the weak points.

## Run it yourself

You need Linux, Node 24.18.0, npm 11.16.0, PostgreSQL 18.6 and `unzip`, and a user that isn't root. The menu belongs to the organisers, so it isn't in this repository. Clone it, put their file `…twiggy_genie_v1.zip` into `docs/`, and run this in the folder:

```sh
unzip -n docs/*twiggy_genie_v1.zip -d data
npm ci --ignore-scripts
npm run setup
npm run build
npm run demo
```

Then open [127.0.0.1:3101](http://127.0.0.1:3101). This demo needs no key, because a simple stand-in takes the place of the model. It understands less than the real Genie. For the real one, get a key from Groq and open [127.0.0.1:3100](http://127.0.0.1:3100) after this:

```sh
LLM_PROVIDER=groq GROQ_API_KEY=your-key npm start
```

With the default limits, which suit a free key, Genie has to wait after two or three messages in a minute. The [developer guide](docs/development.md) says how to raise them. `npm test` runs all tests, which can take half an hour. `npm run db:stop` stops the database.

## How I used AI

AI wrote all of the code. Codex built the server, the eight tools and the first Genie, and Claude Code built the web page and has looked after everything since 24 December. A second Claude, which may not touch the app, ran the 40 tasks and wrote this page. My part was to decide what Twiggy should be, to write the instructions, and to try it myself and send back answers that made no sense to a hungry person. Genie itself thinks with `gpt-oss-120b`, an open model that runs at Groq.

## What it can't do yet

- **It doesn't always understand a new sentence.** In the last test with 100 sentences that Genie had never seen, [78 were right](docs/evaluation/2026-12-26-groq.md) on the first try.
- **A price that you type counts for the whole order.** After “under ₹200”, a second portion is refused if the total goes over that.
- **It only knows what the menu says.** The menu doesn't say what has onion, how many calories a dish has, or what is light. Genie says so and doesn't guess.
- **It doesn't know where you live.** Delivery times count from the middle of the city.
- **It can't see whether your own assistant has asked you.** Over `/mcp`, the server wants a fresh confirmation for exactly this bill. Getting your yes is up to your assistant.
- **The model has a limit.** All visitors together get 60 requests a minute and 750 a day. After that, buttons and clear commands still work.
