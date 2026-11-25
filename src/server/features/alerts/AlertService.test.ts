import { symmetricEncrypt } from "better-auth/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AlertService } from "./AlertService";
import { verifyWebhook } from "./webhookSignature";

const repo = vi.hoisted(() => ({
  createWebhook: vi.fn(),
  listEnabledRules: vi.fn(),
  listProjectsSubscribedTo: vi.fn(),
  listDueEvents: vi.fn(),
  getProject: vi.fn(),
  listWebhooksForEvent: vi.fn(),
  markDelivered: vi.fn(),
  markFailed: vi.fn(),
}));
vi.mock("@/server/features/alerts/AlertRepository", () => ({
  AlertRepository: repo,
}));
vi.mock("@/server/features/alerts/alertEvaluators", () => ({
  ALERT_EVALUATORS: {},
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: (name: string) =>
    Promise.resolve(
      name === "BETTER_AUTH_SECRET" ? "test-auth-secret" : undefined,
    ),
}));

const fetchMock =
  vi.fn<(input: string | URL, init?: RequestInit) => Promise<Response>>();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  repo.listEnabledRules.mockResolvedValue([]);
  repo.listProjectsSubscribedTo.mockResolvedValue([]);
  // DNS-over-HTTPS lookups find nothing; webhooks answer 200.
  fetchMock.mockImplementation((input: string | URL) =>
    Promise.resolve(
      String(input).startsWith("https://cloudflare-dns.com/")
        ? Response.json({ Status: 3 })
        : new Response("ok"),
    ),
  );
});

describe("AlertService webhooks", () => {
  it("rejects private-IP and non-https webhook URLs", async () => {
    await expect(
      AlertService.createWebhook({
        organizationId: "orgA",
        url: "https://10.0.0.5/hook",
        eventTypes: ["digest.weekly"],
      }),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });
    await expect(
      AlertService.createWebhook({
        organizationId: "orgA",
        url: "http://n8n.example.com/hook",
        eventTypes: ["digest.weekly"],
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(repo.createWebhook).not.toHaveBeenCalled();
  });

  it("never sends an event of org A's project to org B's webhook", async () => {
    const encryptedSecret = await symmetricEncrypt({
      key: "test-auth-secret",
      data: "whsec_a",
    });
    repo.listDueEvents.mockResolvedValue([
      {
        id: "evt1",
        projectId: "projA",
        type: "alert.rank_drop",
        payload: "{}",
        createdAt: "2026-11-25T00:00:00.000Z",
        attempts: 0,
      },
    ]);
    repo.getProject.mockResolvedValue({
      id: "projA",
      name: "A",
      organizationId: "orgA",
    });
    // Even if the lookup ever returned another org's webhook, it is skipped.
    repo.listWebhooksForEvent.mockResolvedValue([
      {
        id: "hA",
        organizationId: "orgA",
        url: "https://a.example/hook",
        encryptedSecret,
      },
      {
        id: "hB",
        organizationId: "orgB",
        url: "https://b.example/hook",
        encryptedSecret,
      },
    ]);

    await AlertService.runTick(new Date("2026-11-25T12:00:00Z"));

    const posts = fetchMock.mock.calls.filter(
      ([, init]) => init?.method === "POST",
    );
    expect(posts.map(([url]) => String(url))).toEqual([
      "https://a.example/hook",
    ]);
    const init = posts[0]?.[1];
    const headers = new Headers(init?.headers);
    expect(headers.get("x-openseo-event-id")).toBe("evt1");
    expect(
      await verifyWebhook({
        secret: "whsec_a",
        timestamp: headers.get("x-openseo-timestamp") ?? "",
        signature: headers.get("x-openseo-signature") ?? "",
        body: typeof init?.body === "string" ? init.body : "",
      }),
    ).toBe(true);
    expect(repo.markDelivered).toHaveBeenCalledWith(
      "evt1",
      expect.any(String),
      null,
    );
  });
});
