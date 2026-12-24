/** Capital letters and digits nobody confuses when reading a code out loud: no 0/O, no 1/I/L. */
const CODE_LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function randomCode(length: number, letters = CODE_LETTERS): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => letters[b % letters.length]).join('');
}
