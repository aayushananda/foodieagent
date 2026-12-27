/** Milliseconds of quiet: until the words are looked up, until the recording ends, and until it ends when nobody has spoken at all. */
const [PAUSE, QUIET, NOBODY] = [700, 2000, 6000];
const LONGEST = 15_000;
/** Speech is louder than this, three times as loud as the room, and at least a fifth of how loud they have been. */
const FAINT = 0.015;

/**
 * Hears from the loudness alone whether somebody speaks and when they have finished. It's asked about every 50 ms, with the loudness
 * from 0 to 1 and the time since the start.
 */
export function ear() {
  let [room, most, loud, sounds] = [FAINT, 0, 0, 0];
  let last = -1;
  let paused = false;
  return (level: number, at: number): 'speaks' | 'pause' | 'end' | 'nobody' | null => {
    // A microphone often starts with a moment of nothing at all. That says nothing about the room.
    if (level > 0.0005) sounds++;
    // The quietest moments are the room. It may get louder, such as when a fan starts.
    if (sounds > 4) room = Math.min(Math.max(level, 0.001), room * 1.02);
    most = Math.max(level, most * 0.99);
    loud = level > Math.max(FAINT, room * 3, most * 0.2) ? loud + 1 : 0;
    // The press of a button or a knock is shorter than any word.
    if (loud >= (last < 0 ? 3 : 2)) {
      last = at;
      paused = false;
      return at < LONGEST ? 'speaks' : 'end';
    }
    if (last < 0) return at < NOBODY ? null : 'nobody';
    if (at - last >= QUIET || at >= LONGEST) return 'end';
    if (paused || at - last < PAUSE) return null;
    paused = true;
    return 'pause';
  };
}

const KINDS = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const kind = () => KINDS.find((k) => MediaRecorder.isTypeSupported(k));
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && 'MediaRecorder' in window && !!kind();

interface Told {
  /** The loudness from 0 to 1, for the ring. */
  level: (level: number) => void;
  /** They have paused for a moment. This is everything they have said so far. */
  pause: (audio: Blob) => void;
  /** They go on after that. */
  again: () => void;
  /** It's over. `audio` is null when nobody spoke, and undefined when nothing was said since the last pause. */
  end: (audio: Blob | null | undefined) => void;
}

/** Records until they press again, are quiet or take too long. The recording is never stored anywhere. Gives back how to stop it. */
export async function record(told: Told): Promise<() => void> {
  // Safari only lets this start with the press itself, so it can't wait for the permission.
  const context = new AudioContext();
  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    .catch((error: unknown) => {
      void context.close();
      throw error;
    });
  void context.resume();
  const type = kind()!;
  const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32_000 });
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const wave = new Float32Array(analyser.fftSize);

  const parts: Blob[] = [];
  const all = () => new Blob(parts, { type: type.split(';')[0] });
  let spoke = false;
  let paused = false;
  let asked = false;
  recorder.ondataavailable = ({ data }) => {
    parts.push(data);
    if (asked && recorder.state === 'recording') told.pause(all());
    asked = false;
  };
  recorder.onstop = () => told.end(spoke ? (paused ? undefined : all()) : null);

  const began = performance.now();
  const listen = ear();
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(wave);
    const level = Math.sqrt(wave.reduce((sum, x) => sum + x * x, 0) / wave.length);
    told.level(Math.min(1, level * 6));
    const heard = listen(level, performance.now() - began);
    if (heard === 'speaks') {
      if (paused) told.again();
      spoke = true;
      paused = false;
    } else if (heard === 'pause' && type.startsWith('audio/webm')) {
      // An unfinished webm can be read already, and an mp4 can't. This way the words come while they are still quiet.
      paused = asked = true;
      recorder.requestData();
    } else if (heard === 'end' || heard === 'nobody') stop();
  }, 50);
  function stop() {
    if (recorder.state === 'inactive') return;
    clearInterval(timer);
    recorder.stop();
    for (const track of stream.getTracks()) track.stop();
    void context.close();
  }
  recorder.start();
  return stop;
}
