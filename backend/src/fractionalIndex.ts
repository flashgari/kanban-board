/**
 * Fractional indexing: generates a sort key that lexicographically sorts
 * strictly between two existing keys, so reordering a card or list only
 * ever rewrites the one row that moved -- never the whole column, no
 * matter how many other clients are reordering the same board at the
 * same time. This is the same technique behind Figma's and Linear's
 * realtime multiplayer ordering (see Figma's "Realtime Editing of
 * Ordered Sequences" engineering post) and is what makes `move card`
 * over a websocket race-free: two clients each computing a key strictly
 * between the same neighbors can never collide, because a key between
 * A and B, once assigned, stays between A and B forever regardless of
 * how many *other* keys later get inserted between other pairs.
 *
 * Keys are strings over a base-62 alphabet where the alphabet is ordered
 * to match ASCII order ('0'-'9' < 'A'-'Z' < 'a'-'z'), so plain string
 * comparison (and a plain SQL `ORDER BY`) sorts them correctly with no
 * decoding needed.
 */

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = ALPHABET.length;

function digitValue(char: string): number {
  const value = ALPHABET.indexOf(char);
  if (value === -1) throw new Error(`invalid fractional-index character: ${JSON.stringify(char)}`);
  return value;
}

function validate(key: string, label: string): void {
  if (key.length === 0) throw new Error(`${label} must not be empty (use null for unbounded)`);
  for (const char of key) digitValue(char);
  if (key[key.length - 1] === ALPHABET[0]) {
    throw new Error(`${label} must not end in the alphabet's first character (trailing zero): ${key}`);
  }
}

/**
 * A string strictly between `a` and `b` (`b === null` means +infinity).
 *
 * The subtlety: once `a` runs out of explicit digits, it doesn't just
 * stop -- a shorter string is implicitly "padded" with the alphabet's
 * zero digit for comparison purposes (that's *why* "a" < "a0" < "a1":
 * "a" reads as "a" + implicit zero forever). So while stripping the
 * common prefix between `a` and `b`, a missing character in `a` still
 * has to be compared against `b`'s character as if it were '0' --
 * otherwise a real '0' in `b` looks like a "different first digit" the
 * digit-splitting branch below has to handle, and that branch can end
 * up handing back a key that itself ends in '0', which is exactly the
 * trailing-zero shape `validate()` (correctly) rejects.
 */
function midpoint(a: string, b: string | null): string {
  const zero = ALPHABET[0];
  let commonPrefixLength = 0;
  while ((a[commonPrefixLength] ?? zero) === (b === null ? undefined : b[commonPrefixLength])) {
    commonPrefixLength++;
  }
  if (commonPrefixLength > 0) {
    return (
      (b as string).slice(0, commonPrefixLength) +
      midpoint(a.slice(commonPrefixLength), (b as string).slice(commonPrefixLength))
    );
  }

  const digitA = a.length > 0 ? digitValue(a[0]) : 0;
  const digitB = b !== null ? digitValue(b[0]) : BASE;

  if (digitB - digitA > 1) {
    const midDigit = Math.floor((digitA + digitB) / 2);
    return ALPHABET[midDigit];
  }

  // digitA and digitB are adjacent: no room for a new first digit here.
  // If `b` has more digits after this one, `b`'s first digit alone is
  // already strictly between `a` and `b` (a proper prefix of `b` sorts
  // below it, and its first digit alone sorts above anything starting
  // with the strictly-smaller digitA). Otherwise, keep digitA's digit
  // and recurse one level deeper into `a`'s remaining digits, now
  // unbounded above.
  if (b !== null && b.length > 1) {
    return b.slice(0, 1);
  }
  return ALPHABET[digitA] + midpoint(a.slice(1), null);
}

/**
 * Returns a key that sorts strictly between `lower` and `upper`.
 * `null` means unbounded (start-of-list / end-of-list respectively).
 */
export function generateKeyBetween(lower: string | null, upper: string | null): string {
  if (lower !== null) validate(lower, "lower");
  if (upper !== null) validate(upper, "upper");
  if (lower !== null && upper !== null && lower >= upper) {
    throw new Error(`lower (${lower}) must sort strictly before upper (${upper})`);
  }

  if (lower === null && upper === null) {
    return ALPHABET[Math.floor(BASE / 2)];
  }
  return midpoint(lower ?? "", upper);
}

/** Evenly-ish spaced starting keys for seeding N brand-new rows at once. */
export function generateNKeysBetween(lower: string | null, upper: string | null, n: number): string[] {
  if (n === 0) return [];
  if (n === 1) return [generateKeyBetween(lower, upper)];
  const mid = generateKeyBetween(lower, upper);
  return [...generateNKeysBetween(lower, mid, Math.floor(n / 2)), mid, ...generateNKeysBetween(mid, upper, Math.ceil(n / 2) - 1)];
}
