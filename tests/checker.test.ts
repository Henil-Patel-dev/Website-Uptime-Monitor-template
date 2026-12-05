import { describe, expect, it, vi } from "vitest";
import { assertSafeTargetUrl, isBlockedIpAddress, validateUrl } from "@/lib/validation";
import { performCheck, recordMonitorCheck } from "@/lib/checker";
import type { CheckResult, Incident, Monitor } from "@/lib/types";

const BASE_MONITOR: Monitor = {
  id: "mon_1",
  name: "API Health",
  url: "https://api.status-target.dev/health",
  method: "GET",
  check_interval_seconds: 300,
  timeout_seconds: 10,
  expected_status_code: 200,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("SSRF URL & IP validation", () => {
  it("blocks cloud metadata, loopback, CGNAT, and private IPv4/IPv6 literals", () => {
    const blocked = [
      "http://169.254.169.254/latest/meta-data",
      "http://127.0.0.2/admin",
      "http://0.0.0.0:3000",
      "http://100.64.0.1/internal",
      "http://[::1]/metrics",
      "http://[fe80::1]/",
      "http://[fc00::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:169.254.169.254]/",
      "http://2130706433/",
      "http://metadata.google.internal/computeMetadata/v1/",
    ];
    for (const url of blocked) {
      expect(validateUrl(url).valid, `expected ${url} to be blocked`).toBe(false);
    }

    expect(isBlockedIpAddress("8.8.8.8")).toBe(false);
    expect(validateUrl("https://api.github.com/zen").valid).toBe(true);
  });

  it("rejects domains whose DNS resolves to private/metadata IPs", async () => {
    await expect(
      assertSafeTargetUrl("https://rebind.attacker.test/hook", async () => [
        { address: "169.254.169.254", family: 4 },
      ])
    ).rejects.toThrow(/Blocked SSRF target IP/);
  });

  it("blocks 302 redirects pointing to internal metadata IPs inside performCheck", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/latest/meta-data" },
      })
    );
    const result = await performCheck(BASE_MONITOR, {
      fetchImpl: fetchMock as unknown as typeof fetch,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("down");
    expect(result.error_message).toMatch(/private\/internal IP/i);
  });
});

describe("performCheck status classification", () => {
  it("marks monitor degraded when SSL expires within 14 days", async () => {
    const result = await performCheck(BASE_MONITOR, {
      fetchImpl: (async () => new Response("ok", { status: 200 })) as unknown as typeof fetch,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
      checkSslImpl: async () => ({
        valid: true,
        expiresAt: "2026-12-10T00:00:00Z",
        daysRemaining: 6,
      }),
    });

    expect(result.status).toBe("degraded");
    expect(result.ssl_days_remaining).toBe(6);
  });

  it("marks monitor down on expected status code mismatch", async () => {
    const result = await performCheck(BASE_MONITOR, {
      fetchImpl: (async () => new Response("bad gateway", { status: 502 })) as unknown as typeof fetch,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
      checkSslImpl: async () => ({
        valid: true,
        expiresAt: "2027-06-01T00:00:00Z",
        daysRemaining: 180,
      }),
    });

    expect(result.status).toBe("down");
    expect(result.status_code).toBe(502);
    expect(result.error_message).toContain("Expected 200, got 502");
  });
});

describe("recordMonitorCheck incident lifecycle", () => {
  it("passes the resolved incident with resolved_at populated to recovery alerts", async () => {
    const ongoing: Incident = {
      id: "inc_1",
      monitor_id: BASE_MONITOR.id,
      status: "ongoing",
      started_at: "2026-12-04T10:00:00Z",
      resolved_at: null,
      cause: "Expected 200, got 503",
    };
    const resolved: Incident = {
      ...ongoing,
      status: "resolved",
      resolved_at: "2026-12-04T10:15:00Z",
    };
    const sendRecoverySpy = vi.fn(async (_m: Monitor, _i: Incident) => {});

    await recordMonitorCheck(BASE_MONITOR, {
      performCheckImpl: async () => ({
        status: "up",
        status_code: 200,
        response_time_ms: 42,
        ssl_valid: true,
        ssl_expires_at: "2027-06-01T00:00:00Z",
        ssl_days_remaining: 180,
        error_message: null,
      }),
      insertCheckResultImpl: async (data) =>
        ({ id: "chk_1", checked_at: "2026-12-04T10:15:00Z", ...data }) as CheckResult,
      getActiveIncidentImpl: async () => ongoing,
      resolveIncidentImpl: async () => resolved,
      sendRecoveryAlertImpl: sendRecoverySpy,
    });

    expect(sendRecoverySpy).toHaveBeenCalledWith(BASE_MONITOR, resolved);
    expect(sendRecoverySpy.mock.calls[0]?.[1]?.resolved_at).toBe("2026-12-04T10:15:00Z");
  });
});
