import type { CheckResult, Monitor } from "./types";
import * as tls from "node:tls";
import { assertSafeTargetUrl, type LookupAddressFn } from "./validation";
import {
  insertCheckResult,
  getActiveIncident,
  createIncident,
  resolveIncident,
} from "./queries";
import { sendDownAlert, sendRecoveryAlert } from "./alerts";

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface CheckOutput {
  status: "up" | "down" | "degraded";
  status_code: number | null;
  response_time_ms: number | null;
  ssl_valid: boolean | null;
  ssl_expires_at: string | null;
  ssl_days_remaining: number | null;
  error_message: string | null;
}

export interface CheckerDeps {
  fetchImpl?: typeof fetch;
  lookupImpl?: LookupAddressFn;
  checkSslImpl?: (
    url: string
  ) => Promise<{ valid: boolean; expiresAt: string | null; daysRemaining: number | null }>;
}

/**
 * Run a health check against a single monitor endpoint with hop-by-hop SSRF validation.
 */
export async function performCheck(
  monitor: Monitor,
  deps: CheckerDeps = {}
): Promise<CheckOutput> {
  const startTime = Date.now();
  const fetchFn = deps.fetchImpl ?? fetch;
  const sslFn = deps.checkSslImpl ?? checkSSL;
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    monitor.timeout_seconds * 1000
  );

  try {
    let currentUrl = monitor.url;
    let method = monitor.method;
    let response: Response | null = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertSafeTargetUrl(currentUrl, deps.lookupImpl);
      response = await fetchFn(currentUrl, {
        method,
        signal: controller.signal,
        redirect: "manual",
        headers: {
          "User-Agent": "UptimeMonitor/1.0",
        },
      });

      if (!REDIRECT_STATUSES.has(response.status)) break;

      const location = response.headers.get("location");
      if (!location) break;
      if (hop === MAX_REDIRECTS) {
        throw new Error(`Exceeded maximum redirect depth (${MAX_REDIRECTS})`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      if (response.status === 303) method = "GET";
    }

    if (!response) {
      throw new Error("No HTTP response received");
    }

    const responseTimeMs = Date.now() - startTime;

    // Check SSL for final HTTPS URL
    let sslValid: boolean | null = null;
    let sslExpiresAt: string | null = null;
    let sslDaysRemaining: number | null = null;

    if (currentUrl.startsWith("https://")) {
      try {
        const sslInfo = await sslFn(currentUrl);
        sslValid = sslInfo.valid;
        sslExpiresAt = sslInfo.expiresAt;
        sslDaysRemaining = sslInfo.daysRemaining;
      } catch {
        // SSL check failed but HTTP succeeded - mark as degraded
        sslValid = false;
      }
    }

    // Determine status
    const statusCodeMatch = response.status === monitor.expected_status_code;
    const isDegraded =
      responseTimeMs > monitor.timeout_seconds * 500 || // > 50% of timeout
      (sslValid === false && currentUrl.startsWith("https://")) ||
      (sslDaysRemaining !== null && sslDaysRemaining <= 14);

    let status: "up" | "down" | "degraded";
    if (!statusCodeMatch) {
      status = "down";
    } else if (isDegraded) {
      status = "degraded";
    } else {
      status = "up";
    }

    return {
      status,
      status_code: response.status,
      response_time_ms: responseTimeMs,
      ssl_valid: sslValid,
      ssl_expires_at: sslExpiresAt,
      ssl_days_remaining: sslDaysRemaining,
      error_message: statusCodeMatch
        ? null
        : `Expected ${monitor.expected_status_code}, got ${response.status}`,
    };
  } catch (error) {
    const responseTimeMs = Date.now() - startTime;
    const message =
      error instanceof Error ? error.message : "Unknown error occurred";

    return {
      status: "down",
      status_code: null,
      response_time_ms: responseTimeMs,
      ssl_valid: null,
      ssl_expires_at: null,
      ssl_days_remaining: null,
      error_message: message,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export interface IncidentStoreDeps {
  performCheckImpl?: (monitor: Monitor) => Promise<CheckOutput>;
  insertCheckResultImpl?: typeof insertCheckResult;
  getActiveIncidentImpl?: typeof getActiveIncident;
  createIncidentImpl?: typeof createIncident;
  resolveIncidentImpl?: typeof resolveIncident;
  sendDownAlertImpl?: typeof sendDownAlert;
  sendRecoveryAlertImpl?: typeof sendRecoveryAlert;
}

/**
 * Executes a monitor check, persists the check result, and transitions incident state.
 * Passes the freshly resolved incident row (with resolved_at populated) to recovery alerts.
 */
export async function recordMonitorCheck(
  monitor: Monitor,
  deps: IncidentStoreDeps = {}
): Promise<{ checkResult: CheckOutput; stored: CheckResult }> {
  const checkResult = await (deps.performCheckImpl ?? performCheck)(monitor);
  const stored = await (deps.insertCheckResultImpl ?? insertCheckResult)({
    monitor_id: monitor.id,
    status: checkResult.status,
    status_code: checkResult.status_code,
    response_time_ms: checkResult.response_time_ms,
    ssl_valid: checkResult.ssl_valid,
    ssl_expires_at: checkResult.ssl_expires_at,
    ssl_days_remaining: checkResult.ssl_days_remaining,
    error_message: checkResult.error_message,
  });

  const activeIncident = await (deps.getActiveIncidentImpl ?? getActiveIncident)(monitor.id);

  if (checkResult.status === "down" && !activeIncident) {
    const incident = await (deps.createIncidentImpl ?? createIncident)({
      monitor_id: monitor.id,
      cause: checkResult.error_message,
    });
    (deps.sendDownAlertImpl ?? sendDownAlert)(monitor, incident, checkResult).catch(
      console.error
    );
  } else if (checkResult.status === "up" && activeIncident) {
    const resolved = await (deps.resolveIncidentImpl ?? resolveIncident)(activeIncident.id);
    (deps.sendRecoveryAlertImpl ?? sendRecoveryAlert)(monitor, resolved).catch(console.error);
  }

  return { checkResult, stored };
}

/**
 * Check SSL certificate details for a given HTTPS URL.
 */
async function checkSSL(
  url: string
): Promise<{ valid: boolean; expiresAt: string | null; daysRemaining: number | null }> {
  return new Promise((resolve, reject) => {
    try {
      const parsedUrl = new URL(url);
      const socket = tls.connect(
        {
          host: parsedUrl.hostname,
          port: parseInt(parsedUrl.port || "443", 10),
          servername: parsedUrl.hostname,
          timeout: 10000,
        },
        () => {
          const cert = socket.getPeerCertificate();
          socket.destroy();

          if (!cert || !cert.valid_to) {
            resolve({ valid: false, expiresAt: null, daysRemaining: null });
            return;
          }

          const expiresAt = new Date(cert.valid_to).toISOString();
          const now = new Date();
          const expiryDate = new Date(cert.valid_to);
          const daysRemaining = Math.floor(
            (expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
          );

          resolve({
            valid: daysRemaining > 0,
            expiresAt,
            daysRemaining,
          });
        }
      );

      socket.on("error", (err) => {
        socket.destroy();
        reject(err);
      });

      socket.on("timeout", () => {
        socket.destroy();
        reject(new Error("SSL check timed out"));
      });
    } catch (err) {
      reject(err);
    }
  });
}
