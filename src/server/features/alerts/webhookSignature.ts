// Fork (alerts): webhook signing. The receiver (n8n) recomputes
// HMAC-SHA256(secret, `${timestamp}.${body}`) as hex and compares it with
// X-OpenSEO-Signature, rejecting timestamps older than five minutes.

const MAX_AGE_SECONDS = 5 * 60;

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(message),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function signWebhook(secret: string, timestamp: number, body: string) {
  return hmacHex(secret, `${timestamp}.${body}`);
}

/** Reference check for receivers: right signature and at most 5 minutes old. */
export async function verifyWebhook(input: {
  secret: string;
  timestamp: string;
  signature: string;
  body: string;
  now?: number;
}): Promise<boolean> {
  const timestamp = Number(input.timestamp);
  const now = Math.floor((input.now ?? Date.now()) / 1000);
  if (
    !Number.isInteger(timestamp) ||
    Math.abs(now - timestamp) > MAX_AGE_SECONDS
  )
    return false;
  const expected = await signWebhook(input.secret, timestamp, input.body);
  // Constant-time compare.
  if (expected.length !== input.signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++)
    diff |= expected.charCodeAt(i) ^ input.signature.charCodeAt(i);
  return diff === 0;
}
