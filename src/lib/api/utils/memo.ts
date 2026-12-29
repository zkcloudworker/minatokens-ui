/** Mina allows 32 bytes. Letters outside of the Latin alphabet need more than one byte. */
export const MAX_MEMO_BYTES = 32;

/** What is wrong with the memo of a request, if anything. */
export function memoError(memo: unknown): string | undefined {
  if (memo === undefined || memo === null || memo === "") return undefined;
  if (typeof memo !== "string") return "Invalid memo";
  if (Buffer.byteLength(memo) > MAX_MEMO_BYTES)
    return `Memo is too long, the limit is ${MAX_MEMO_BYTES} bytes`;
  return undefined;
}

/** The beginning of the text that fits, without a broken character at the end. */
export function cutMemo(text: string, maxBytes = MAX_MEMO_BYTES): string {
  let memo = "";
  let bytes = 0;
  for (const character of text) {
    bytes += Buffer.byteLength(character);
    if (bytes > maxBytes) break;
    memo += character;
  }
  return memo;
}
