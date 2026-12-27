// Chrome writes into every recording that it's a thousandth of a second long, and never corrects it. Sarvam doesn't mind. Groq believes it and
// refuses the recording as too short. A webm file is a row of pieces, each with a name, a length and what is in it, so the real length can be read.

const [GROUP, TIME, SOUND] = [Buffer.from([0x1f, 0x43, 0xb6, 0x75]), 0xe7, 0xa3];
/** The name of the field that says how long the recording is. */
const DURATION = Buffer.from([0x44, 0x89]);

/** How many milliseconds of sound there are, or 0 when this is no such recording. */
export function lengthOf(file: Buffer): number {
  let at = file.indexOf(GROUP);
  let [group, end] = [0, 0];
  while (at >= 0 && at + 12 < file.length) {
    const opens = file[at] === GROUP[0];
    const name = opens ? GROUP.length : 1;
    // The zeros in front of a length say how many bytes it takes.
    const wide = Math.clz32(file[at + name]!) - 23;
    const inside = at + name + wide;
    // A group holds the next pieces, and nobody knows its length while it's being recorded.
    const size = opens ? 0 : wide > 6 ? Infinity : file.readUIntBE(at + name, wide) - 2 ** (7 * wide);
    if (inside + size > file.length) break;
    if (file[at] === TIME && size) group = file.readUIntBE(inside, size);
    // Every piece of sound says when it starts, counted from its group.
    else if (file[at] === SOUND && size > 3) end = group + file.readInt16BE(inside + 1);
    at = inside + size;
  }
  return end;
}

/** The same recording, and it says how long it really is. */
export function withLength(file: Buffer<ArrayBuffer>): Buffer<ArrayBuffer> {
  const copy = Buffer.from(file);
  const [at, length] = [copy.indexOf(DURATION), lengthOf(copy)];
  if (at < 0 || at > copy.indexOf(GROUP) || !length) return file;
  // The number takes four bytes in Chrome, and may take eight.
  if (copy[at + 2] === 0x84) copy.writeFloatBE(length, at + 3);
  else if (copy[at + 2] === 0x88) copy.writeDoubleBE(length, at + 3);
  return copy;
}
