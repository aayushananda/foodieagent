# Voice

People can speak to Genie in English, Hindi or Hinglish, and Genie answers aloud in the same language. Nothing changes for people who type.

## How it works

1. **The browser records.** Press the round microphone button and speak. The recording ends after 2 seconds of quiet, after 15 seconds, or with a second press.
2. **Sarvam writes it down.** Our server passes the recording to Sarvam, whose models are made for Indian languages. It sends the names of dishes along, so that "dabeli" is spelled right. Code turns "do sau" into 200, and leaves the "do" in "add kar do" alone.
3. **The page presses Ask.** The words appear in the question box and are sent a second later. Whoever touches the box first can change them, and then nothing is sent until they press Ask.
4. **Genie answers as always.** It can't tell whether a message was typed or spoken.
5. **The answer is read aloud.** A listener can't see the dishes, so it also says how many fit, and the first three with their prices. These come from the app's data, never from a model. A question with buttons is read with all its choices, and saying one is the same as pressing it.

Sarvam's voice needs Hindi words in Hindi letters, and Genie writes them in English letters. A table of about 400 words covers nearly everything Genie says. For the rest, Genie's model changes the letters, and code checks that every number, name and "nahi" is still there.

**When Sarvam doesn't answer** within 4 seconds, or its credit is used up, Twiggy leaves it alone for ten minutes. Until then, Groq's Whisper listens and the browser's own voice speaks. A browser without a Hindi or Indian English voice only shows the text. Chrome writes a wrong length into its recordings, and Groq refuses those, so our server writes the right one first.

## Who gets what

| Who | Gets | When |
| --- | --- | --- |
| Sarvam | The recording and the names of dishes | Each time somebody speaks |
| Sarvam | What Genie says, such as "Total 126 rupees" | For each spoken answer |
| Groq | The recording | Only when Sarvam doesn't answer |
| Groq | A sentence whose letters have to change | Rarely |

We send neither of them a name, an email or an address. Twiggy never saves a recording, and nothing of it goes into a log. Both keys stay on the server.

## Limits

Voice is only for people who are signed in. One recording has at most 15 seconds and 1 MB. One person can make 10 a minute and 80 a day, and everyone together 150 a day. A long pause within a sentence counts as one more. The page stops the recording after 15 seconds, and the server checks the size and the number. It counts in memory, so a restart begins at zero.

## Why a spoken yes is safe

Speaking only fills in the question box. There is no second way to order, so every rule for a typed yes holds:

- Genie must have shown this exact order and total first. After any change, or after five minutes, the yes no longer counts.
- It must be a clear yes. "Haan, lekin abhi order mat karo" orders nothing.
- An order over ₹2,000 needs a second yes.

If Sarvam hears something wrong, people see it in the box before it's sent. When somebody leaves the page while speaking, nothing is sent.

## Settings and code

The live server needs one new setting, `SARVAM_API_KEY`. Genie uses `GROQ_API_KEY` already. Browsers only allow a microphone on a secure address, such as the live site or `localhost`.

The server's part is in [src/voice](../src/voice): [services.ts](../src/voice/services.ts) asks Sarvam and Groq, [webm.ts](../src/voice/webm.ts) reads how long a recording is, [numbers.ts](../src/voice/numbers.ts) and [letters.ts](../src/voice/letters.ts) change the text, [sentence.ts](../src/voice/sentence.ts) writes what Genie says, and [routes.ts](../src/voice/routes.ts) keeps the limits. In the page, [listen.ts](../web/src/table/voice/listen.ts) records and [voice.ts](../web/src/table/voice/voice.ts) has the button and the player. `npm test` and `node scripts/voice.ts` check all of it with stand-ins, so tests cost nothing. `npm run voice` starts Twiggy with the real services.
