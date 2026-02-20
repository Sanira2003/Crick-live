import crypto from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(crypto.scrypt);
const KEY_LENGTH = 64;

export async function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(pin, salt, KEY_LENGTH);
  return `scrypt:${salt}:${Buffer.from(derived).toString("hex")}`;
}

export async function verifyPin(pin, hash) {
  if (typeof pin !== "string" || typeof hash !== "string") return false;

  const [algo, salt, keyHex] = hash.split(":");
  if (algo !== "scrypt" || !salt || !keyHex) return false;

  const expected = Buffer.from(keyHex, "hex");
  const derived = await scryptAsync(pin, salt, expected.length);
  const actual = Buffer.from(derived);

  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}
