import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { sendMock } = vi.hoisted(() => ({ sendMock: vi.fn<(now: Date) => Promise<number>>() }));

vi.mock("server-only", () => ({}));
vi.mock("@/server/dal/loan-reminders", () => ({ sendDueTomorrowReminders: sendMock }));

import { GET } from "@/app/api/cron/loan-reminders/route";

// US-6 AC2 (#12): Vercel Cron calls this route once a day with
// `Authorization: Bearer <CRON_SECRET>`. Anything else is refused before any
// database work.

const SECRET = "test-cron-secret-0123456789abcdef";
const ROUTE_URL = "https://borrowloop.test/api/cron/loan-reminders";

function request(headers: Record<string, string> = {}): Request {
  return new Request(ROUTE_URL, { method: "GET", headers });
}

beforeEach(() => {
  sendMock.mockReset();
  sendMock.mockResolvedValue(3);
  vi.stubEnv("CRON_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/cron/loan-reminders", () => {
  it("runs the reminders for the current time and reports how many were sent", async () => {
    const before = Date.now();

    const response = await GET(request({ authorization: `Bearer ${SECRET}` }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: 3 });
    expect(sendMock).toHaveBeenCalledTimes(1);
    const [now] = sendMock.mock.calls[0] ?? [];
    expect(now).toBeInstanceOf(Date);
    expect(now?.getTime()).toBeGreaterThanOrEqual(before);
  });

  it.each<[string, Record<string, string>]>([
    ["no Authorization header", {}],
    ["a wrong secret", { authorization: "Bearer wrong-secret" }],
    ["the secret without the Bearer scheme", { authorization: SECRET }],
    ["a different scheme", { authorization: `Basic ${SECRET}` }],
    ["the secret with extra characters", { authorization: `Bearer ${SECRET}x` }],
    ["a prefix of the secret", { authorization: `Bearer ${SECRET.slice(0, -1)}` }],
  ])("refuses %s with 401 and runs nothing", async (_label, headers) => {
    const response = await GET(request(headers));

    expect(response.status).toBe(401);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each(["", undefined])("refuses every request with 401 when CRON_SECRET is %j", async (value) => {
    vi.stubEnv("CRON_SECRET", value);

    for (const authorization of ["Bearer ", "Bearer undefined", `Bearer ${SECRET}`]) {
      const response = await GET(request({ authorization }));
      expect(response.status).toBe(401);
    }
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("answers a failed run with a generic 500 and no internal details", async () => {
    sendMock.mockRejectedValue(new Error("PrismaClientKnownRequestError: secret detail"));

    const response = await GET(request({ authorization: `Bearer ${SECRET}` }));
    const body = await response.text();

    expect(response.status).toBe(500);
    expect(body).not.toContain("Prisma");
    expect(body).not.toContain("secret detail");
  });

  it("never echoes the secret in a response", async () => {
    const refused = await GET(request({ authorization: "Bearer wrong" }));
    const accepted = await GET(request({ authorization: `Bearer ${SECRET}` }));

    expect(await refused.text()).not.toContain(SECRET);
    expect(await accepted.text()).not.toContain(SECRET);
  });
});

describe("Vercel Cron configuration", () => {
  it("schedules this route once a day", () => {
    const config: unknown = JSON.parse(readFileSync(new URL("../../../../../vercel.json", import.meta.url), "utf8"));

    expect(config).toMatchObject({
      crons: expect.arrayContaining([
        { path: "/api/cron/loan-reminders", schedule: expect.stringMatching(/^\d{1,2} \d{1,2} \* \* \*$/) },
      ]),
    });
  });
});
