import { describe, expect, it } from "vitest";
import { signWebhook, verifyWebhook } from "./webhookSignature";

const secret = "whsec_test";
const body = '{"event_id":"e1"}';
const timestamp = 1_764_000_000;
// node -e 'crypto.createHmac("sha256","whsec_test").update("1764000000.{\"event_id\":\"e1\"}").digest("hex")'
const reference =
  "40bd9e2f1bf0ce90e6ae4f98c8312b91deb91793f67dbce8085d2365c2c00a88";

describe("webhook signature", () => {
  it("is HMAC-SHA256 over timestamp.body", async () => {
    expect(await signWebhook(secret, timestamp, body)).toBe(reference);
  });

  it("verifies a fresh signature and rejects a stale or altered one", async () => {
    const check = (overrides: { now?: number; body?: string }) =>
      verifyWebhook({
        secret,
        timestamp: String(timestamp),
        signature: reference,
        body: overrides.body ?? body,
        now: overrides.now ?? timestamp * 1000 + 60_000,
      });
    expect(await check({})).toBe(true);
    expect(await check({ now: timestamp * 1000 + 6 * 60_000 })).toBe(false);
    expect(await check({ body: '{"event_id":"e2"}' })).toBe(false);
  });
});
