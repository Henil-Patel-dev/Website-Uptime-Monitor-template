import * as dns from "node:dns/promises";
import * as net from "node:net";

/**
 * Input validation and SSRF protection utilities for monitors.
 */

export type LookupAddressFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata",
]);

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8 private
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 CGNAT
    a === 127 || // 127.0.0.0/8 loopback
    (a === 169 && b === 254) || // 169.254.0.0/16 link-local / cloud metadata
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 private
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF protocol
    (a === 192 && b === 168) || // 192.168.0.0/16 private
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    a >= 224 // multicast & reserved
  );
}

/**
 * Returns true when an IPv4 or IPv6 literal belongs to loopback, private,
 * link-local, cloud-metadata, CGNAT, or IPv4-mapped equivalents.
 */
export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const kind = net.isIP(ip);
  if (kind === 4) return isBlockedIpv4(ip);
  if (kind !== 6) return true;

  if (ip === "::" || ip === "::1") return true;

  // Handle ::ffff:a.b.c.d and hex-normalized ::ffff:7f00:1
  if (ip.startsWith("::ffff:")) {
    const rest = ip.slice(7);
    if (net.isIPv4(rest)) return isBlockedIpv4(rest);
    const hextets = rest.split(":");
    if (hextets.length === 2) {
      const hi = parseInt(hextets[0], 16);
      const lo = parseInt(hextets[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIpv4(v4);
      }
    }
  }

  const firstHextet = parseInt(ip.split(":")[0] || "0", 16);
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

/**
 * Validates that a URL is valid, uses HTTP/HTTPS, and does not target private/internal hosts.
 */
export function validateUrl(url: string): { valid: boolean; error?: string } {
  if (!url || typeof url !== "string") {
    return { valid: false, error: "URL is required" };
  }

  try {
    const parsed = new URL(url);
    const protocol = parsed.protocol.toLowerCase();

    if (protocol !== "http:" && protocol !== "https:") {
      return {
        valid: false,
        error: "URL must use HTTP or HTTPS protocol",
      };
    }

    if (!parsed.hostname) {
      return { valid: false, error: "URL must have a valid hostname" };
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (
      BLOCKED_HOSTNAMES.has(hostname) ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal")
    ) {
      return {
        valid: false,
        error: "Cannot monitor private/internal hostnames",
      };
    }

    if (net.isIP(hostname) !== 0 && isBlockedIpAddress(hostname)) {
      return {
        valid: false,
        error: "Cannot monitor private/internal IP addresses",
      };
    }

    return { valid: true };
  } catch {
    return { valid: false, error: "Invalid URL format" };
  }
}

/**
 * Validates URL syntax and verifies all DNS A/AAAA records resolve outside blocked IP ranges.
 */
export async function assertSafeTargetUrl(
  url: string,
  lookupFn: LookupAddressFn = (host, opts) => dns.lookup(host, opts)
): Promise<void> {
  const check = validateUrl(url);
  if (!check.valid) {
    throw new Error(check.error ?? "Unsafe target URL");
  }

  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) !== 0) return;

  const records = await lookupFn(host, { all: true });
  if (records.length === 0) {
    throw new Error(`DNS lookup returned no addresses for ${host}`);
  }
  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error(`Blocked SSRF target IP ${rec.address} for host ${host}`);
    }
  }
}

/**
 * Validates HTTP method.
 */
export function validateMethod(method: string): { valid: boolean; error?: string } {
  const validMethods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
  const upperMethod = method.toUpperCase();

  if (!validMethods.includes(upperMethod)) {
    return {
      valid: false,
      error: `Method must be one of: ${validMethods.join(", ")}`,
    };
  }

  return { valid: true };
}

/**
 * Validates check interval (in seconds).
 */
export function validateCheckInterval(
  seconds: number
): { valid: boolean; error?: string } {
  if (typeof seconds !== "number" || seconds < 300) {
    return {
      valid: false,
      error: "Check interval must be at least 300 seconds (5 minutes)",
    };
  }

  if (seconds > 86400) {
    return {
      valid: false,
      error: "Check interval cannot exceed 86400 seconds (24 hours)",
    };
  }

  return { valid: true };
}

/**
 * Validates timeout (in seconds).
 */
export function validateTimeout(seconds: number): { valid: boolean; error?: string } {
  if (typeof seconds !== "number" || seconds < 1) {
    return {
      valid: false,
      error: "Timeout must be at least 1 second",
    };
  }

  if (seconds > 300) {
    return {
      valid: false,
      error: "Timeout cannot exceed 300 seconds (5 minutes)",
    };
  }

  return { valid: true };
}

/**
 * Validates HTTP status code.
 */
export function validateStatusCode(code: number): { valid: boolean; error?: string } {
  if (typeof code !== "number" || code < 100 || code > 599) {
    return {
      valid: false,
      error: "Status code must be between 100 and 599",
    };
  }

  return { valid: true };
}

/**
 * Validates monitor name.
 */
export function validateMonitorName(name: string): { valid: boolean; error?: string } {
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return { valid: false, error: "Monitor name is required" };
  }

  if (name.length > 255) {
    return { valid: false, error: "Monitor name cannot exceed 255 characters" };
  }

  return { valid: true };
}
