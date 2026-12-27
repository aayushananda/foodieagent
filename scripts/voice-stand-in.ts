// Sarvam and Groq's Whisper, without either of them. The tests and the Chrome run use this, so no credit is ever spent on a check.

/** Six seconds of a quiet tone, as mp3. The same second comes again and again. */
const second = Buffer.from('//MYxAAE4EaAAHvGYX79+/fv7w37AoCZg3zjYwNwwAAFNKmw//MYxAMFKD6toABeBQIQiEKsEjIzn1goJBQUFBQoaqg/q2vB//MYxAUFiEpEAAN4AUMHFvzNjtPIgUaCDQ4El9IB1ag+qZuE//MYxAUFoEpEAAN4Aeyu0AgAzRODwIOEgizaBZ7ClfyhlCNp//MYxAUFsEZAAAd2Ccy1KkKg8YYU0emeFqWVQzWnVfzfRCJv//MYxAUF6E5AAAd2CeBV8igOGF9MHqHhcNpENyinzErW2MJf//MYxAQF4EpAAAcSDThzEDmAAAZ7sh7oJCQbXoBZIjDK9Yfl//MYxAMFoEpEAG74JWx0XaYkBgE2/xPIAcWCzNYVRW6qmgKQ//MYxAMFyEZAAAH6ATGWsuR6BAOmIc+mgwclmmGw1SyLVfYB//MYxAIFqE5EAC92JdJlzIGX0QguYKSycCao2OnEJupgsqBm//MYxAIFWEpIAAK4AbthinjBasylRTnoREgI28Ul9IB13pjK//MYxAMFmEpAAAb4CYe3J2V0g4KOEtgHshoQrehNHYIq3Cil//MYxAMFsEpEAAL6AHtea6piDQSMRIINDQqLWtejNNii9wBK//MYxAMFmE5EABd0JSbO/K8SwDBgDMRwmiZbwR+Yr5q1qExY//MYxAMFaEpIAAK4Ac/9iGwoAjJd0OSBYvW4kP0lOGL1BE0S//MYxAQFMEpIAFa4JQmGnGRpPCtG2qTA5qMnnLZaqBy6H9f5//MYxAYFEEpMAAH4AIcFAKY3tpuQLobO7LrPavYdNhzXWWkQ//MYxAgFKE5EABdyJQMkszkO6fz4ySbqYLWgHrphy3HBCAzG//MYxAoFOEpMAAH4Adazc4VRwd+WU9gS9QqrZfCIuqUAz5MR//MYxAwFQEpEAG64JfoZQFFPwifsEaBisdyndXaCQMZKvByU//MYxA4FQEZIAAK4ASwcAXGitpj3AUo2+cVVUZBgwCmQ/9kt//MYxBAFSEZEABdyJV4o7cHq1fdEB1IW6esQAoxvxDdQgQXc//MYxBEFYEpIAAP4BYjdJTjlrD4vJ6488yBhnFMA+aEQXaBC//MYxBIFSEpEAAN4AecpyyqoZMMf1/mdFqTIsbOIAtA51ZdZ//MYxBME8EZMAAK4AW72AlQOq7zAhQETBGDT2K0qn1mrulb0//MYxBYFMEpIABd0JVOICjFp6hUGmKvGbHEqKjtxinpBNaA+//MYxBgFWEpIAAP4BcBgChg5Bcy4zTroBHgQ38Un7AGqoDq5//MYxBkFSEpIAAK4Ad9n9YiWWMsQ46eChYEttFbXKbgKpN1n//MYxBoFQEpIAAK4AXVyiEIGHv0abFCQrtSmtta4QKSeeKt1//MYxBwFQEpIAAF4ARgHGH/0acFCX76Sukrjqqg4uZ95iLl4//MYxB4FUEpIAAH4AQyzDDpwIGgO2kXllOGVqDzAH1f5nRcU//MYxB8FWEpIAAK4Acus864AxoFN7IqLOpX//8JhxFSM4Qlm//MYxCAFUEpIAAK4AQkRmI4aBoYXQg2Xy+fVdh3H1az/3yCS//MYxCEF0EZYAVwAAIJWY/5dhmhclTX/CydgwCAX/iM5qJre//MYxCAJQI54AZowAFgqCv4GTEFNRTMuMTAwVVVVVVVVVVVV//MYxBIAAANIAcAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV', 'base64');
export const tone = Buffer.concat(Array<Buffer>(5).fill(second));

export type Call = { to: 'sarvam hears' | 'sarvam says' | 'whisper' | 'letters'; key: string | null; fields: Record<string, any>; audio?: File; at: number };
type Reply = { status?: number; data?: unknown; wait?: number };

/** `words` is what somebody says next. Every company can be told to fail, or to take its time. */
export function standIn(now: () => number = Date.now) {
  const calls: Call[] = [];
  const it = {
    calls, words: [] as string[],
    /** What Sarvam and Groq answer instead of doing their work. */
    sarvam: null as Reply | null, groq: null as Reply | null,
    /** How sure Whisper is that nobody spoke, and what Genie's model makes of the letters. */
    silent: 0.01, letters: (text: string) => text,
    of: (to: Call['to']) => calls.filter(call => call.to === to),
    send: (async (address: string | URL | Request, init: RequestInit = {}) => {
      const url = String(address), headers = new Headers(init.headers);
      const form = init.body instanceof FormData ? init.body : null;
      const to = url === 'https://api.sarvam.ai/speech-to-text' ? 'sarvam hears' : url === 'https://api.sarvam.ai/text-to-speech' ? 'sarvam says'
        : url === 'https://api.groq.com/openai/v1/audio/transcriptions' ? 'whisper' : url === 'https://api.groq.com/openai/v1/chat/completions' ? 'letters' : null;
      if (!to) throw new Error('Nobody lives at ' + url);
      const { file, ...fields } = form ? Object.fromEntries(form) : JSON.parse(String(init.body));
      calls.push({ to, fields, audio: file, at: now(), key: headers.get('api-subscription-key') ?? headers.get('authorization') });
      // The real Whisper believes what a recording says about its own length, and Chrome always writes a thousandth of a second.
      if (to === 'whisper') {
        const bytes = Buffer.from(await file.arrayBuffer());
        const at = bytes.subarray(0, 400).indexOf(Buffer.from([0x44, 0x89, 0x84]));
        if (at >= 0 && bytes.readFloatBE(at + 3) < 10) return Response.json({ error: { message: 'Audio file is too short. Minimum audio length is 0.01 seconds.' } }, { status: 400 });
      }
      const special = to.startsWith('sarvam') ? it.sarvam : it.groq;
      if (special?.wait) await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, special.wait);
        init.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(init.signal!.reason); });
      });
      if (special?.status && special.status !== 200) return Response.json({ error: { message: 'No.' } }, { status: special.status });
      if (special?.data) return Response.json(special.data);
      const words = () => it.words.shift() ?? '';
      return Response.json(to === 'sarvam hears' ? { transcript: words(), language_code: 'hi-IN' } : to === 'sarvam says' ? { audios: [tone.toString('base64')] }
        : to === 'whisper' ? { text: '', segments: [{ text: ' ' + words(), no_speech_prob: it.silent }] }
        : { choices: [{ message: { content: it.letters(fields.messages[1].content) } }], usage: { prompt_tokens: 90, completion_tokens: 60 } });
    }) as typeof fetch,
  };
  return it;
}
