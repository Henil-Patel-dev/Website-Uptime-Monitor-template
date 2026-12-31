"use client";

import { useState } from "react";
import useSWR from "swr";
import type { CheckResult } from "@/lib/types";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

interface UptimeBarProps {
  monitorId: string;
}

/**
 * Interactive 30-tick probe strip with inline hover readout.
 */
export function UptimeBar({ monitorId }: UptimeBarProps) {
  const [hovered, setHovered] = useState<CheckResult | null>(null);
  const { data: checks } = useSWR<CheckResult[]>(
    `/api/monitors/${monitorId}/checks?limit=30`,
    fetcher,
    { refreshInterval: 120000 }
  );

  const segments = 30;
  const results = checks ? [...checks].reverse() : [];

  return (
    <div className="space-y-1">
      <div
        className="flex items-center gap-0.5"
        aria-label="Uptime history"
        onMouseLeave={() => setHovered(null)}
      >
        {Array.from({ length: segments }).map((_, i) => {
          const check = results[i];
          let colorClass = "bg-muted";
          if (check) {
            if (check.status === "up") colorClass = "bg-success";
            else if (check.status === "down") colorClass = "bg-destructive";
            else if (check.status === "degraded") colorClass = "bg-warning";
          }
          return (
            <button
              key={`${monitorId}-${i}`}
              type="button"
              onMouseEnter={() => setHovered(check ?? null)}
              onFocus={() => setHovered(check ?? null)}
              className={`h-6 flex-1 rounded-[2px] transition-opacity duration-150 hover:opacity-80 ${colorClass}`}
              aria-label={
                check
                  ? `${check.status} ${check.response_time_ms ?? "--"}ms at ${new Date(check.checked_at).toLocaleTimeString()}`
                  : "No probe data"
              }
            />
          );
        })}
      </div>
      <p className="min-h-[16px] font-mono text-[10px] tabular-nums text-muted-foreground">
        {hovered
          ? `${hovered.status.toUpperCase()} · ${hovered.response_time_ms ?? "--"}ms · ${new Date(
              hovered.checked_at
            ).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}`
          : "Hover tick for probe latency"}
      </p>
    </div>
  );
}
