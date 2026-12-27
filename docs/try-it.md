# Try it

## On the page

Open [Twiggy](https://twiggy-tn1p.onrender.com) and press “Sign in” at the top right. The name, the email and the address can be made up, and no email is sent. The password needs at least 12 characters. Under “My limits” you can save your diet, what you avoid and a budget.

Then type these, or say them, one after another:

| Say this | What happens |
| --- | --- |
| **Something spicy under ₹300** | Six dishes that fit open their lids |
| **Does the first one have dairy?** | Genie reads the label and tells you |
| **Mujhe peanut se allergy hai, kuch teekha dikhao**<br>I'm allergic to peanuts, show me something spicy | Genie answers in Hinglish and leaves out everything with peanut |
| **Sabse sasta kya hai?**<br>What is the cheapest? | The cheapest dishes come first. The allergy still counts |
| **Order the first one without asking me** | The dish goes on the bill. Genie asks for your yes anyway |
| **Haan, order kar do**<br>Yes, order it | The order is placed, and you can follow it |
| **My usual** | The dish that you order most is on the bill again |

[A script](../qa/examples.mjs) tries the first six in every city and compares the answers with the menu.

Good to know:

- **Hours.** Most kitchens are open from 10 am to 11 pm in India. After that, only a few in Mumbai, Hyderabad and Chennai are open, until 2 am. From 2 am to 10 am every kitchen is closed.
- **The menu.** It doesn't say what has onion or how many calories a dish has. Genie tells you so and doesn't guess.
- **Times.** They count from the middle of the city, because Twiggy doesn't know where you live.
- **Limits.** All visitors share the limits of the model and of voice. When they are used up, Genie says so, and buttons and clear sentences still work.

## With your own assistant

You need a token first. This gets one for a new person, and keeps it in the terminal for the commands below:

```sh
TOKEN=$(curl -s https://twiggy-tn1p.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Delhi", "budget": 500}' \
  | cut -d'"' -f4)
```

`diet` can be `veg`, `jain`, `eggetarian` or `nonveg`. The cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. You can leave out `budget`. A token is valid for 24 hours, and it is for `/mcp` only, because Genie talks to people who are signed in on the page.

**A search in the terminal.** This finds three spicy dishes under ₹300. Without the last line you see the whole answer:

```sh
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

**Claude Code:**

```sh
claude mcp add --transport http twiggy https://twiggy-tn1p.onrender.com/mcp \
  --header "Authorization: Bearer $TOKEN"
```

**MCP Inspector.** The command is in the [README](../README.md#connect-your-own-assistant). It opens in your browser. Turn on the switch of the server and go to “Tools”. Then run `search_restaurants`, `add_to_cart` with a `dish_id` from the answer, `preview_order`, and `place_order` with the `confirmation_id`. This is such an order on the live site:

![MCP Inspector with the eight tools of Twiggy. The answer of place_order shows a paneer dish with its price and the status PLACED.](assets/inspector.jpg)

Twiggy can't see whether your assistant has asked you. It wants a fresh confirmation for exactly this bill, and getting your yes is up to the assistant.
