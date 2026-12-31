"use client";

import { useState } from "react";
import useSWR from "swr";
import { RefreshCw, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatCards } from "@/components/stat-cards";
import { MonitorTable } from "@/components/monitor-table";
import { AddMonitorDialog } from "@/components/add-monitor-dialog";
import type { MonitorWithStatus, DashboardStats } from "@/lib/types";

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

interface DashboardData {
  monitors: MonitorWithStatus[];
  stats: DashboardStats;
}

type StatusFilter = "all" | "up" | "degraded" | "down";

const defaultStats: DashboardStats = {
  total_monitors: 0,
  monitors_up: 0,
  monitors_down: 0,
  monitors_degraded: 0,
  overall_uptime_24h: 100,
  active_incidents: 0,
};

export function DashboardView({ isAdmin = true }: { isAdmin?: boolean }) {
  const [checkingAll, setCheckingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const { data, error, mutate, isLoading } = useSWR<DashboardData>(
    "/api/dashboard",
    fetcher,
    { refreshInterval: 60000 }
  );

  async function handleCheckAll() {
    setCheckingAll(true);
    setActionError(null);
    try {
      const res = await fetch("/api/monitors/check-all", { method: "POST" });
      if (!res.ok) throw new Error(`Check failed (HTTP ${res.status})`);
      await mutate();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to run checks");
    } finally {
      setCheckingAll(false);
    }
  }

  async function handleDelete(id: string) {
    setActionError(null);
    const res = await fetch(`/api/monitors/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setActionError(`Could not delete monitor (HTTP ${res.status})`);
      return;
    }
    mutate();
  }

  const allMonitors = data?.monitors ?? [];
  const latestProbeIso = allMonitors
    .map((m) => m.latest_check?.checked_at)
    .filter(Boolean)
    .sort()
    .at(-1);
  const filteredMonitors =
    statusFilter === "all"
      ? allMonitors
      : allMonitors.filter((m) => (m.latest_check?.status ?? "unknown") === statusFilter);

  return (
    <div className="flex flex-col gap-6">
      {/* Page header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-medium tracking-tight text-foreground">
            Endpoint Telemetry
          </h1>
          <p className="text-sm text-muted-foreground">
            Track HTTP availability, latency trends, and TLS certificate expiry.
            {latestProbeIso && (
              <span className="ml-2 font-mono text-xs tabular-nums">
                · Last probed{" "}
                {new Date(latestProbeIso).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 transition-transform duration-150 active:scale-[0.98]"
                onClick={handleCheckAll}
                disabled={checkingAll || (data?.stats.total_monitors ?? 0) === 0}
              >
                <Play className={`h-3.5 w-3.5 ${checkingAll ? "animate-pulse" : ""}`} />
                {checkingAll ? "Checking..." : "Check All Now"}
              </Button>
              <AddMonitorDialog onAdd={() => mutate()} />
            </>
          )}
          <Button
            variant="outline"
            size="icon"
            onClick={() => mutate()}
            className="h-9 w-9 transition-transform duration-150 active:scale-[0.98]"
            aria-label="Refresh dashboard"
          >
            <RefreshCw
              className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
            />
          </Button>
        </div>
      </div>

      {(error || actionError) && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>{actionError ?? "Failed to load monitor telemetry."}</span>
          <Button variant="outline" size="sm" onClick={() => { setActionError(null); mutate(); }}>
            Retry
          </Button>
        </div>
      )}

      {/* Stats */}
      <StatCards stats={data?.stats ?? defaultStats} />

      {/* Filter bar */}
      {allMonitors.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter monitors by status">
          {(["all", "up", "degraded", "down"] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              aria-pressed={statusFilter === status}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium capitalize transition-colors duration-150 ${
                statusFilter === status
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:text-foreground"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      )}

      {/* Monitor list */}
      <MonitorTable
        monitors={filteredMonitors}
        isAdmin={isAdmin}
        isLoading={isLoading && !data}
        isFiltered={statusFilter !== "all" && allMonitors.length > 0}
        onResetFilter={() => setStatusFilter("all")}
        onDelete={handleDelete}
      />
    </div>
  );
}
