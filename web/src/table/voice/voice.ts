import type { createTwiggy } from '../../twiggy/actions.ts';
import { canRecord, record } from './listen.ts';

const FIRST = "Sarvam or Groq turns your voice into text. Twiggy doesn't keep the recording.";
const NOTHING = "I didn't hear anything. Try again, or type it.";
const AWAY = "Voice isn't working right now. You can type instead.";
/** Why there are no words, by the server's code or the browser's own name for it. */
const FAILED: Record<string, string> = {
  VOICE_MINUTE: 'That was a lot at once. Wait a minute, or type it.',
  VOICE_DAY: 'Voice has reached its limit for today. You can type instead.',
  NotAllowedError: 'The microphone is off for this site. You can type instead.',
  NotFoundError: 'This device has no microphone. You can type instead.',
};
const MIC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true">
  <rect x="9" y="3" width="6" height="11.5" rx="3" /><path d="M5.5 11.500a6.500 6.500 0 0 0 13 0M12 18v3" /></svg>`;
/** The question boxes on the opening, on the dishes and on the slip. */
const BOXES = '#tw-q1, #tw-q2, #tw-q4';
/** A sixth of a second of silence, as a sound file. */
const silence = () => {
  const bytes = atob('UklGRtUEAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YbEEAACA' + 'gICA'.repeat(400));
  return URL.createObjectURL(new Blob([Uint8Array.from(bytes, (c) => c.charCodeAt(0))], { type: 'audio/wav' }));
};

type Twiggy = ReturnType<typeof createTwiggy>;
/**
 * Waits for the answers to spoken questions. Gives back what to call when a question is sent. An answer always brings a new version of the
 * talk. The slip doesn't tell, because it's empty after an order and on a new bill. News about an order brings no version, so it stays silent.
 */
export function answers({ read, subscribe }: Pick<Twiggy, 'read' | 'subscribe'>, came: () => void) {
  let before: number | null = null;
  subscribe(() => {
    const { seen, busy } = read();
    if (busy || before === null || seen === before) return;
    before = null;
    came();
  });
  return (spoken: boolean) => void (before = spoken ? read().seen : null);
}

/**
 * Speaking to Genie. This file comes after the page and only adds to it: a button beside each question box. The words go into the box
 * and are sent with the same Ask button as typed ones, so everything behind it is the same too.
 */
export function voice(twiggy: Twiggy) {
  if (!canRecord()) return;
  const root = document.querySelector('.tw')!;
  const player = new Audio();
  const speech = window.speechSynthesis as SpeechSynthesis | undefined;
  const note = document.createElement('div');
  note.className = 'tw-note';
  note.setAttribute('role', 'status');
  note.style.flexWrap = 'nowrap';
  root.append(note);

  /** Ends the recording that is running. */
  let stop: (() => void) | null = null;
  /** Counts the tries to read somebody's words. What comes back from an older one is thrown away. */
  let run = 0;
  /** The words are in the box, and are sent once this is over. */
  let sending: ReturnType<typeof setTimeout> | undefined;
  /** The words that are sent next were spoken. */
  let spoken = false;
  /** The examples in the boxes, which come back after "Listening…". */
  const hints: Record<string, string> = {};

  function tell(text: string, label = 'OK', then = () => note.classList.remove('on')) {
    note.innerHTML = '<p></p><span><button type="button" class="tw-ln"></button></span>';
    note.querySelector('p')!.textContent = text;
    Object.assign(note.querySelector('button')!, { textContent: label, onclick: then });
    note.classList.add('on');
  }
  const signIn = () => root.querySelector<HTMLElement>('.tw-me')?.click();
  const call = (path: string, type: string, body: BodyInit) =>
    fetch('/api/table/voice/' + path, { method: 'POST', headers: { 'X-Twiggy-Web': '1', 'Content-Type': type }, body }).catch(() => null);
  /** The dishes that they can see, in their order. */
  function onScreen() {
    const { found } = twiggy.read();
    return found?.dishes.slice(found.page * 6, found.page * 6 + 6).map((d) => d.id) ?? [];
  }

  // ---- Genie's voice
  let speaking = false;
  function hush() {
    player.pause();
    speech?.cancel();
    if (speaking) note.classList.remove('on');
    speaking = false;
  }
  function speaks() {
    tell('Genie is speaking.', 'Stop', hush);
    speaking = true;
  }
  async function answer() {
    const now = run;
    const res = await call('say', 'application/json', JSON.stringify({ seen: twiggy.read().seen, dishes: onScreen() }));
    if (res?.status !== 200 || now !== run) return;
    if (!res.headers.get('Content-Type')?.startsWith('audio/')) return read(await res.json());
    URL.revokeObjectURL(player.src);
    player.src = URL.createObjectURL(await res.blob());
    player.onended = hush;
    // Whoever has switched sound off for this site still has the text.
    await player.play().then(speaks, () => {});
  }
  /** Sarvam can't be reached, so the browser reads the answer, if it has a voice for Hindi or for Indian English. */
  function read({ text, hindi }: { text: string; hindi: string | null }) {
    const from = (lang: string) => speech?.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang));
    const own = from(hindi ? 'hi' : 'en-IN');
    const reader = own ?? from(hindi ? 'en-IN' : 'hi');
    if (!reader) return;
    const words = new SpeechSynthesisUtterance((own && hindi) || text);
    Object.assign(words, { voice: reader, lang: reader.lang, onend: hush, onerror: hush });
    speech!.speak(words);
    speaks();
  }

  // ---- their voice
  async function press(button: HTMLButtonElement) {
    if (stop) return stop();
    const { me, busy } = twiggy.read();
    if (busy) return;
    hush();
    if (!me) return signIn();
    if (!player.src) {
      // Phones only allow sound that starts with a press. This opens the player for the answer.
      player.src = silence();
      player.play().catch(() => {});
      speech?.speak(new SpeechSynthesisUtterance(''));
    }
    run++;
    clearTimeout(sending);
    note.classList.remove('on');
    try {
      if (!localStorage.getItem('twiggy.voice')) tell(FIRST);
      localStorage.setItem('twiggy.voice', 'known');
    } catch {
      // Some private windows remember nothing. Then every time is the first time.
      tell(FIRST);
    }

    const form = button.form!;
    const box = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(BOXES)!;
    const hint = (hints[box.id] ??= box.placeholder);
    /** Writes what they have said into the box, and sends it a second later. Gives back why there is nothing to write. */
    async function look(audio: Blob): Promise<string | null> {
      const now = ++run;
      const res = await call('hear?dishes=' + encodeURIComponent(onScreen().join()), audio.type, audio);
      const { text, code } = (await res?.json().catch(() => null)) ?? {};
      if (now !== run) return null;
      if (res?.status === 401) {
        signIn();
        return null;
      }
      if (!text) return res?.ok ? NOTHING : (FAILED[code] ?? AWAY);
      // The page only takes words that come with an input event, as when they are typed.
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), 'value')!.set!.call(box, text);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      spoken = true;
      // Never while they can still go on speaking.
      const send = () => {
        if (stop) sending = setTimeout(send, 100);
        else form.requestSubmit();
      };
      sending = setTimeout(send, 1000);
      return null;
    }
    let words: Promise<string | null> | string = NOTHING;
    const show = (on: boolean) => {
      button.classList.toggle('on', on);
      button.setAttribute('aria-label', on ? 'Stop listening' : 'Speak to Genie');
      box.placeholder = on ? 'Listening…' : 'One moment…';
    };
    stop = () => {};
    try {
      stop = await record({
        level: (level) => button.style.setProperty('--loud', level.toFixed(2)),
        pause: (audio) => void (words = look(audio)),
        again() {
          run++;
          clearTimeout(sending);
        },
        async end(audio) {
          stop = null;
          show(false);
          // Half a sentence can mean something else. Whoever has left in the middle of it says it again.
          if (document.hidden) run++;
          const nothing = await (document.hidden ? null : audio ? look(audio) : words);
          if (!stop) box.placeholder = hint;
          if (nothing) tell(nothing);
        },
      });
      show(true);
    } catch (error) {
      stop = null;
      tell(FAILED[(error as Error).name] ?? AWAY);
    }
  }

  // ---- the page
  /** The question boxes come and go with the screens, and each one gets its button. */
  function place() {
    for (const box of root.querySelectorAll<HTMLInputElement>(BOXES)) {
      const go = box.form?.querySelector('.tw-go');
      if (!go || box.form!.querySelector('.tw-mic')) continue;
      go.insertAdjacentHTML('beforebegin', `<button type="button" class="tw-mic" aria-label="Speak to Genie">${MIC}</button>`);
      const button = go.previousElementSibling as HTMLButtonElement;
      button.onclick = () => void press(button);
      // Whoever wants to change the words has all the time they need. Nothing is sent until they press Ask.
      for (const touch of ['pointerdown', 'keydown', 'focus']) box.addEventListener(touch, () => clearTimeout(sending));
    }
  }
  new MutationObserver(place).observe(root, { childList: true, subtree: true });
  place();
  // Some browsers only look for their voices once somebody asks.
  speech?.getVoices();

  twiggy.subscribe(() => {
    const { busy } = twiggy.read();
    if (busy) hush();
    for (const button of root.querySelectorAll('.tw-mic')) button.setAttribute('aria-disabled', String(!!busy));
  });
  const sent = answers(twiggy, () => {
    void answer();
    // On the bill, Genie asks whether to order. The slip has the microphone for the answer, so it opens by itself.
    setTimeout(() => {
      const { scene, placed } = twiggy.read();
      const links = [...root.querySelectorAll<HTMLElement>('.tw-sheet.now .tw-ln')];
      if (scene === 'bill' && !placed) links.find((link) => link.textContent === 'Ask Genie')?.click();
    }, 1500);
  });
  // This comes before the page's own handler, which asks Genie.
  root.addEventListener('submit', () => {
    sent(spoken);
    spoken = false;
  });
  // Nobody is recorded, and nothing is sent, while they look at something else.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    clearTimeout(sending);
    stop?.();
  });
}
