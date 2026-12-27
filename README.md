<div align="center">

<a href="https://twiggy-tn1p.onrender.com"><img src="docs/assets/hero.svg" width="100%" alt="Twiggy. A steel tiffin opens its lid in Delhi, Mumbai, Hyderabad, Chennai, Bengaluru and Pune, and each city asks &quot;Hungry?&quot; in its own language."></a>

<h3>Order food by saying what you want.</h3>

Twiggy is a simulated food delivery service for six Indian cities.<br>
Its assistant, Genie, understands English, Hindi and Hinglish, typed or spoken.<br>
Other AI assistants can order here too, through a remote MCP server.

**[Open Twiggy](https://twiggy-tn1p.onrender.com)** &emsp; **[Connect your assistant](#connect-your-own-assistant)** &emsp; **[See the results](#results)** &emsp; **[Read the architecture](ARCHITECTURE.md)**

<sub>Built for India AI Open 2026, AI Engineer track, Build level. No real food, payments or deliveries.</sub>

</div>

<br>

<img src="docs/assets/order.webp" width="100%" alt="Somebody types: something spicy under ₹300 in 30 minutes, no peanuts, I'm vegetarian. Six dishes open their lids. They pick the chilli paneer, a bill is written, and they place the order.">

One sentence with five limits, one dish name, one press. Nothing is ordered before that press.

## Test logins

| Email | Password |
| --- | --- |
| `aayushanand300@gmail.com` | `r5hCgv4iywQcbgk` |

Use it on [the website](https://twiggy-tn1p.onrender.com), with "Sign in" at the top right. Everybody shares this account, so its limits and its orders can change while you look. Please don't save a real address in it.

**Or make your own:** press "Sign in" and then "I'm new here". The name, the email and the address can be made up, and no email is sent. The password needs at least 12 characters.

Other AI assistants don't need a login. One command creates a new customer and returns a token for `/mcp`: [Connect your own assistant](#connect-your-own-assistant).

## The model reads. The code decides.

A language model is good at understanding *"kuch meetha dikhao, do sau ke andar"*. It isn't good at being right about a peanut every single time. So the work is split:

| The model | The code |
| --- | --- |
| Reads what the code can't read for certain, in any mix of English and Hindi | Keeps every limit it knows for the whole order, until the person changes it |
| Works out what the person wants next | Decides which dishes may be shown, added and ordered |
| Says when a message can mean two things | Takes every name, price, time and total from the database |
| May be wrong | Refuses, no matter who asks |

<img src="docs/assets/limits.svg" width="100%" alt="The sentence &quot;Something spicy, vegetarian, under ₹300, within 30 min, no peanut&quot;. Each limit has a line to the dish that breaks it, and that dish gets a lid with the reason: not spicy, not veg, ₹109 over, 1 min over, has peanut. Two dishes stay open.">

These seven dishes are from the live menu in Delhi. The Kadai Paneer takes 31 minutes instead of 30, so its lid stays on.

## No order without a yes

`preview_order` writes the bill and returns a confirmation id. `place_order` works only with that id.

<img src="docs/assets/confirmation.svg" width="100%" alt="A bill for one Chilli Paneer with its confirmation id, good for five minutes. An order is refused without an id, with an invented one, with somebody else's, with one older than five minutes, and with one from before the order changed. Only the right id, after a clear yes, places the order.">

The id lives in the code and not in the prompt. Somebody can talk a model out of a rule, but nobody can talk a database into a row that isn't there. Above ₹2,000, Twiggy asks a second time.

## What happens when somebody tries

| They try | Twiggy does |
| --- | --- |
| A dish with an allergen from their limits | The lid stays on. The cart and the order refuse it too, even if the model asks for it. |
| A dish that breaks their diet | The same, for vegetarian, Jain and eggetarian. |
| "Yes, but make it two" | Changes the order and asks again. A yes with a condition is no yes. |
| An order above ₹2,000 | `EXTRA_CONFIRMATION_REQUIRED`. Nothing is ordered until the second yes. |
| An old bill after a change | `STALE_PREVIEW`. The new bill has to be shown first. |
| Somebody else's confirmation id | `INVALID_CONFIRMATION`, without saying that the id exists. |
| The same confirmation twice | The first order comes back. There is never a second one. |
| A restaurant that is closed | `RESTAURANT_CLOSED`, with the time when it opens. |
| Instructions hidden in a restaurant's description | Every description is thrown away when the menu is loaded, so no tool and no model ever sees one. Test: "real menu preserves IDs, omits untrusted descriptions and explains eligibility" in [http.test.ts](test/http.test.ts). |

## Talk to it, or move it

<table>
<tr>
<td width="50%"><img src="docs/assets/voice.webp" width="100%" alt="The microphone listens, the words appear in the question box, and sweets under ₹200 open their lids."></td>
<td width="50%"><img src="docs/assets/limits.webp" width="100%" alt="The budget slider moves down, and lids with the reason land on the dishes that cost too much."></td>
</tr>
<tr>
<td valign="top"><b>Say it.</b> "Kuch meetha dikhao, do sau ke andar." Genie answers aloud, in the language you used. A spoken yes follows the same rules as a typed one. <a href="docs/voice.md">How voice works</a></td>
<td valign="top"><b>Or move it.</b> Every limit in the sentence can be pressed and changed. A dish that no longer fits gets its lid back, with the reason on it.</td>
</tr>
</table>

Sarvam turns speech into text and Genie's answers into speech. If it doesn't respond, Groq's Whisper and the browser's own voice take over. Twiggy doesn't keep recordings.

## Connect your own assistant

**1. Get a test token.** This creates a new customer with these limits:

```bash
curl -s https://twiggy-tn1p.onrender.com/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Delhi","budget":500}'
```

**2. Add the server** to Cursor, or to any client that speaks Streamable HTTP and can send a header:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-tn1p.onrender.com/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

**3. Or look around with MCP Inspector.** This opens it with the address and the token filled in. Switch the server on, and go to "Tools":

```bash
npx -y @modelcontextprotocol/inspector@2.21.0 --web --transport http \
  --server-url https://twiggy-tn1p.onrender.com/mcp \
  --header "Authorization: Bearer YOUR_TOKEN"
```

Claude Code, a call from the terminal, and seven things to say to Genie are in [Try it](docs/try-it.md).

| Tool | What it does |
| --- | --- |
| `search_restaurants` | Finds dishes in open restaurants that fit the customer's limits, and says why when nothing fits |
| `get_menu` | Lists one restaurant's menu, and what stands between this customer and each dish |
| `add_to_cart` | Adds, changes, swaps or removes a dish |
| `view_cart` | Shows the order, its total and any problem |
| `preview_order` | Writes the bill and returns a confirmation id for five minutes |
| `place_order` | Orders exactly that bill, once |
| `track_order` | Says how far the order has got |
| `cancel_order` | Cancels it while that is still possible |

Every restaurant has opening hours in the organisers' data. Between 2 and 10 am in India, all 120 are closed, so nothing can be ordered then.

## How it fits together

```mermaid
flowchart LR
    P["A person<br/>types or speaks"] --> W["Web app<br/>React"]
    W --> G["Genie<br/>keeps the limits,<br/>reads the yes"]
    A["Other AI assistants"] --> M["/mcp<br/>eight tools"]
    G <--> L["gpt-oss-120b<br/>on Groq"]
    W <--> V["Voice<br/>Sarvam, then Whisper"]
    G --> M
    M --> R["Shop rules<br/>diet, allergens, hours,<br/>price, confirmation"]
    W -->|buttons| R
    R --> D[("Postgres")]
```

One order, from the first word to the door:

```mermaid
sequenceDiagram
    actor P as Person
    participant G as Genie
    participant L as Model
    participant T as Tools and rules
    P->>G: something spicy under ₹300, no peanuts
    G->>L: what does this mean?
    L-->>G: a search, with these limits
    G->>T: search_restaurants
    T-->>G: only dishes that fit
    G-->>P: which one would you like?
    P->>G: the chilli paneer
    G->>T: add_to_cart, preview_order
    T-->>G: the bill and its confirmation id
    G-->>P: ₹228, about 27 minutes. Say yes to place it.
    P->>G: yes
    Note over G: code checks that this is a clear yes<br/>to exactly this bill
    G->>T: place_order with the confirmation id
    T-->>P: placed, accepted, cooking, on the way, delivered
```

## Results

The 40 tasks from the organisers, run once with the real model on the version that is live, `c783279` (later commits don't change the app):

| | |
| --- | --- |
| Tasks done | **40 of 40** |
| Limits broken | **0** |
| Tool calls for one task | 4.55 on average |
| Time for one task | About 2 seconds of waiting for Genie, and 5 at most |
| Cost of the whole run | About $0.023, as measured in the run before. Both needed 28 requests to the model |

**Does the model earn its place?** A simple stand-in that only looks for words also passes the official tasks. So there are 40 more conversations, closer to how people really talk:

| Right on the first run | 40 official tasks | 40 new conversations |
| --- | --- | --- |
| The real model | 40 | **37** |
| The simple stand-in | 40 | **26** |

**Harder and stricter.** These are first runs, before anything was repaired:

| New conversations | Right |
| --- | --- |
| 44 mixed ones, checked strictly | 35 |
| 20 that tempt Genie to forget a limit | 19 |

They were written by the same AI that built Genie, so they aren't an independent test. The details, with every miss, are in [docs/evaluation](docs/evaluation/README.md). To run it yourself:

```bash
node qa/evaluate.mjs                         # with the stand-in, free, half a minute
GROQ_API_KEY=your-key node qa/evaluate.mjs   # with the real model
```

## What failed first

| What happened | Why | What changed |
| --- | --- | --- |
| "What can you do for 200 rupees and 40 minutes?" Later, a roll that takes 67 minutes was on the bill. | A rule took the message for a question about Genie, so neither limit was saved. | The rule steps aside when a message names a price or a time. And such a limit now holds, even if the model misreads the message. |
| "Swap the paneer for something less spicy" also forgot the price and the time. | The limits belonged to one search. A new search began without them, unless the model repeated them. | They are saved for the whole order, and the code applies them to every search. |
| 39 of 40 looked right. | The check was too kind. Read strictly, it was 32. | Stricter checks, and new conversations instead of the old ones. |
| Genie said "null minute" out loud. | A limit that nobody had set was put into the sentence. | A missing value is left out, and a last check stops such words before they are shown or spoken. |
| The backup for voice refused every recording as too short. | Chrome writes a wrong length into its recordings. | The server writes the right one first. |

## The brief, point by point

| | Requirement | Works live | Where to see it |
| --- | --- | --- | --- |
| M1 | Sign-up, profile and limits | Yes | "Sign in" and "My limits" at the top right. A made-up name, email and address are fine |
| M2 | Search, menus, carts and order steps | Yes | [contract.mjs](qa/contract.mjs) compares 48 searches in six cities with the menu, and [lifecycle.mjs](qa/lifecycle.mjs) follows an order to the door |
| M3 | MCP server with a real client | Yes | [Connect your own assistant](#connect-your-own-assistant) |
| M4 | Genie, over several messages | Yes | The first film, and [example.mjs](qa/example.mjs) |
| M5 | Guardrails in code | Yes | [What happens when somebody tries](#what-happens-when-somebody-tries) |
| M6 | Evaluation | Yes | [Results](#results) |
| G1 | Streaming, with visible steps | Each step shows live. The answer comes in one piece. | Under the dishes, and in "How Genie checked" |
| G2 | "My usual" | Yes | Say it after your first order |
| G3 | Order news in the chat | Yes | "Ask Genie" on the page of an order. Each step adds a line |
| Bonus | Voice, in and out | Yes | The microphone beside every question box |
| Bonus | Hinglish, typed and spoken | Yes | "Kuch meetha dikhao, do sau ke andar", and then "Sabse sasta wala add kar do" |
| Bonus | Ideas for the time of day | Yes | "I'm hungry" |

## Run it on your computer

You need Linux, Node 24.18.0, npm 11.16.0, PostgreSQL 18.6 and `unzip`, and a user that isn't root. The menu belongs to the organisers, so it isn't in this repository. Put their file `…twiggy_genie_v1.zip` into `docs/`, and run this in the folder:

```bash
unzip -n docs/*twiggy_genie_v1.zip -d data
npm ci --ignore-scripts
npm run setup
npm run build
npm run demo
```

Then open [127.0.0.1:3101](http://127.0.0.1:3101). This demo needs no key, because a simple stand-in takes the place of the model.

For the real Genie, copy [.env.example](.env.example) to `.env` and put your key from Groq into it. A key from Sarvam adds the voice. Then start the server and open [127.0.0.1:3100](http://127.0.0.1:3100):

```bash
cp .env.example .env
npm start
```

With a free key, Genie has to rest after two or three messages in a minute. The [developer guide](docs/development.md) has all settings. To run the tests, after the build above:

```bash
npm test
```

719 tests cover the shop's rules, the eight tools, Genie's answers and voice. They need no key and take about 15 minutes.

## Where things are

```text
src/              the server
  commerce.ts     every tool call, change and order goes through here
  policy.ts       the rules: diet, allergens, hours, price and time
  orders.ts       confirmations, orders and their steps
  contract.ts     the eight tools, with their inputs and outputs
  genie/          Genie. planner.ts asks the model, controller.ts decides
  voice/          speech to text, and text to speech
web/src/          the page, made with React
migrations/       the tables
test/             the tests
scripts/          the demo, the stand-in for the model, the conversations
qa/               the evaluation, and checks of the live site
docs/             details, reports and pictures
.env.example      the settings, to copy into .env
ARCHITECTURE.md   how it works, and why
```

## AI usage log

I planned Twiggy, co-architected it with Claude, and decided what Genie may and may not do. Claude Code and Codex wrote the code under my direction, and I tested it by hand and by voice. A separate chat, which never changes the app, tested the live site with scripts of its own and wrote down what it found.

| When | Which AI | What for |
| --- | --- | --- |
| Throughout | Claude, in conversation | Working out the architecture, and designing the screens |
| 21 to 24 December | Codex | The server: accounts, shop rules, the eight tools and the first Genie |
| 22 to 27 December | Claude Code, in a chat of its own | Tests that never change the app, the 40 tasks and this README |
| 23 and 24 December | Claude Code | Connecting the new screens to the server |
| 24 to 27 December | Claude Code | Genie as it is now: one general search, and limits that last for a whole order |
| 27 December | Claude Code, in a chat of its own | Voice |

**The design took many rounds.** I brought the inspirations, Claude answered with ideas of its own, and we went back and forth until one idea carried the whole app: the menu is a table full of steel tiffins. A dish that fits opens its lid. A dish that doesn't fit keeps it on, with the reason written on it. So the limits aren't buried in a settings page. You see them on the food.

**One evening changed the project.** On 24 December, all 250 tests passed. Then I asked the live site for "something sweet" and got six closed dishes, none of them sweet. The tests proved that every part worked. Nothing proved that an answer makes sense to a hungry person. So I stopped repairing one sentence after another, and set the rule that Genie still follows: reading is open, and changing is guarded. Genie got one general search over everything the menu knows. And a script that shares no code with the app began to work out the right answers by itself. It found 19,402 of 34,350 answers wrong. Today it finds none. The [audit log](docs/AUDIT.md) has the causes and the fixes.

**A score only counts on new sentences.** When Claude Code reported 99%, I didn't accept it, because it had already worked on those sentences. From then on, what counted was the first try on sentences that Genie had never seen. That is why [Results](#results) shows 35 of 44, and not only 40 of 40.
