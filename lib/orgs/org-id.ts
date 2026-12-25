import { randomBytes } from "node:crypto";

const ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const ID_LENGTH = 27;
// Largest multiple of 62 below 256; bytes at or above it are rejected so the
// modulo below is unbiased.
const MAX_UNBIASED = 256 - (256 % ALPHABET.length);

/** New organization id: `org_` + 27 crypto-random base62 characters. */
export function newOrgId(): string {
  let out = "";
  while (out.length < ID_LENGTH) {
    for (const byte of randomBytes(ID_LENGTH * 2)) {
      if (byte >= MAX_UNBIASED) continue;
      out += ALPHABET[byte % ALPHABET.length];
      if (out.length === ID_LENGTH) break;
    }
  }
  return `org_${out}`;
}
