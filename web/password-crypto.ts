import { scryptAsync } from "@noble/hashes/scrypt.js";
import { protectedLimit, type ProtectedPayload } from "../src/protected-format";

const codec = new TextEncoder();
const context = codec.encode("Edge Mail password envelope v1");
const hex = (data: Uint8Array) =>
  Array.from(data, (byte) => byte.toString(16).padStart(2, "0")).join("");
function unhex(value: string) {
  if (!/^[a-f0-9]+$/.test(value) || value.length % 2) throw Error("Invalid protected message.");
  const result = new Uint8Array(value.length / 2);
  for (let i = 0; i < result.length; i++)
    result[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return result;
}
async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const secret = codec.encode(password);
  if (secret.length > 256) throw Error("Use a password up to 256 bytes.");
  let key;
  try {
    key = await scryptAsync(secret, salt, {
      N: 32768,
      r: 8,
      p: 3,
      dkLen: 32,
      maxmem: 34 * 1024 * 1024,
    });
    return await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt", "decrypt"]);
  } finally {
    key?.fill(0);
    secret.fill(0);
  }
}
export async function lockWithPassword(
  subject: string,
  body: string,
  password: string,
): Promise<ProtectedPayload> {
  if (password.length < 12) throw Error("Use at least 12 characters.");
  const data = codec.encode(JSON.stringify({ subject, body }));
  if (data.length > protectedLimit) throw Error("Use up to 64 KB of message text.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  try {
    const key = await derive(password, salt);
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, additionalData: context },
      key,
      data,
    );
    return {
      version: 1,
      salt: hex(salt),
      nonce: hex(nonce),
      ciphertext: hex(new Uint8Array(cipher)),
    };
  } finally {
    data.fill(0);
  }
}
export async function unlockWithPassword(payload: ProtectedPayload, password: string) {
  if (
    !payload ||
    payload.version !== 1 ||
    typeof payload.salt !== "string" ||
    payload.salt.length !== 32 ||
    typeof payload.nonce !== "string" ||
    payload.nonce.length !== 24 ||
    typeof payload.ciphertext !== "string" ||
    payload.ciphertext.length > protectedLimit * 2 + 32
  )
    throw Error("Invalid protected message.");
  const key = await derive(password, unhex(payload.salt));
  const opened = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unhex(payload.nonce), additionalData: context },
      key,
      unhex(payload.ciphertext),
    ),
  );
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(opened));
    if (
      !value ||
      typeof value !== "object" ||
      !("subject" in value) ||
      !("body" in value) ||
      typeof value.subject !== "string" ||
      typeof value.body !== "string"
    )
      throw Error("Invalid protected message.");
    return { subject: value.subject, body: value.body };
  } finally {
    opened.fill(0);
  }
}
