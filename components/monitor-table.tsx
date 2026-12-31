"use client";

import { useState } from "react";
import Link from "next/link";
import { Globe, Clock, Shield, MoreHorizontal, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { StatusBadge } from "@/components/status-badge";
import { UptimeBar } from "@/components/uptime-bar";
import type { MonitorWithStatus } from "@/lib/types";

interface MonitorTableProps {
  monitors: MonitorWithStatus[];
  isAdmin?: boolean;
  isLoading?: boolean;
  isFiltered?: boolean;
  onResetFilter?: () => void;
  onDelete: (id: string) => void;
}

function formatResponseTime(ms: number | null): string {
  if (ms === null) return "--";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  return `${Math.round(seconds / 3600)}h`;
}

export function MonitorTable({
  monitors,
  isAdmin = true,
  isLoading = false,
  isFiltered = false,
  onResetFilter,
  onDelete,
}: MonitorTableProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  if (isLoading) {
    return (
      <Card className="bg-card">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-medium text-card-foreground">
            Monitors
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border p-0">
          {[1, 2, 3].map((row) => (
            <div key={row} className="flex items-center justify-between gap-6 px-6 py-4">
              <div className="space-y-2 flex-1">
                <div className="h-4 w-44 animate-pulse rounded bg-muted" />
                <div className="h-3 w-64 animate-pulse rounded bg-muted/70" />
              </div>
              <div className="h-6 w-36 animate-pulse rounded bg-muted hidden lg:block" />
              <div className="h-8 w-28 animate-pulse rounded bg-muted" />
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  if (monitors.length === 0) {
    return (
      <Card className="bg-card">
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <Globe className="mb-4 h-10 w-10 text-muted-foreground/50" />
          <p className="text-base font-medium text-card-foreground">
            {isFiltered ? "No monitors match this status" : "No monitors configured"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {isFiltered
              ? "Try clearing the active filter to inspect all endpoints."
              : "Add an HTTP or HTTPS endpoint to start tracking uptime and SSL expiry."}
          </p>
          {isFiltered && onResetFilter && (
            <Button variant="outline" size="sm" className="mt-4" onClick={onResetFilter}>
              Reset filters
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="bg-card">
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-medium text-card-foreground">
          Monitors
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y divide-border">
          {monitors.map((monitor) => (
            <div
              key={monitor.id}
              className="flex flex-col gap-3 px-4 py-4 transition-colors duration-150 hover:bg-foreground/[0.02] sm:px-6 lg:flex-row lg:items-center lg:gap-6"
            >
              {/* Name + URL */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Link
                    href={`/dashboard/monitors/${monitor.id}`}
                    className="truncate font-medium text-card-foreground hover:text-primary"
                  >
                    {monitor.name}
                  </Link>
                  <StatusBadge
                    status={monitor.latest_check?.status ?? "unknown"}
                    size="sm"
                  />
                </div>
                <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1 truncate font-mono">
                    <Globe className="h-3 w-3 shrink-0" />
                    {monitor.url}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatInterval(monitor.check_interval_seconds)}
                  </span>
                </div>
              </div>

              {/* Uptime bar */}
              <div className="hidden w-48 lg:block">
                <UptimeBar monitorId={monitor.id} />
              </div>

              {/* Response time */}
              <div className="flex items-center gap-6 text-sm lg:w-48 lg:justify-end">
                <div className="flex flex-col items-start lg:items-end">
                  <span className="text-xs text-muted-foreground">
                    Response
                  </span>
                  <span className="font-mono tabular-nums text-card-foreground">
                    {formatResponseTime(
                      monitor.latest_check?.response_time_ms ?? null
                    )}
                  </span>
                </div>

                {/* SSL */}
                {monitor.url.startsWith("https://") && (
                  <div className="flex flex-col items-start lg:items-end">
                    <span className="text-xs text-muted-foreground">SSL</span>
                    <span className="flex items-center gap-1 font-mono tabular-nums text-card-foreground">
                      <Shield
                        className={`h-3 w-3 ${monitor.latest_check?.ssl_valid
                            ? "text-success"
                            : monitor.latest_check?.ssl_valid === false
                              ? "text-destructive"
                              : "text-muted-foreground"
                          }`}
                      />
                      {monitor.latest_check?.ssl_days_remaining != null
                        ? `${monitor.latest_check.ssl_days_remaining}d`
                        : "--"}
                    </span>
                  </div>
                )}

                {/* Uptime % */}
                <div className="flex flex-col items-start lg:items-end">
                  <span className="text-xs text-muted-foreground">
                    Uptime 24h
                  </span>
                  <span className="font-mono tabular-nums text-card-foreground">
                    {monitor.uptime_24h !== null
                      ? `${monitor.uptime_24h.toFixed(1)}%`
                      : "--"}
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                      <span className="sr-only">Actions</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link href={`/dashboard/monitors/${monitor.id}`}>
                        View Details
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <a
                        href={monitor.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2"
                      >
                        Open URL
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </DropdownMenuItem>
                    {isAdmin && (
                      confirmDeleteId === monitor.id ? (
                        <div className="flex items-center gap-1 px-2 py-1">
                          <Button
                            variant="destructive"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDelete(monitor.id);
                            }}
                          >
                            Confirm
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 px-2 text-xs"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <DropdownMenuItem
                          className="text-destructive"
                          onSelect={(e) => {
                            e.preventDefault();
                            setConfirmDeleteId(monitor.id);
                          }}
                        >
                          Delete
                        </DropdownMenuItem>
                      )
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
