import { NextResponse } from "next/server";
import { getActiveMonitors } from "@/lib/queries";
import { recordMonitorCheck } from "@/lib/checker";
import { getDb } from "@/lib/db";

const CRON_CHECK_CONCURRENCY = 5;

/**
 * Cron endpoint: GET /api/cron/check
 *
 * Called by Vercel Cron on a regular schedule (e.g. every minute).
 * Checks due monitors in bounded concurrent batches, stores results, and manages incidents/alerts.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const monitors = await getActiveMonitors();
  if (monitors.length === 0) {
    return NextResponse.json({ message: "No active monitors", checked: 0 });
  }

  const sql = getDb();
  const latestRows = await sql`
    SELECT DISTINCT ON (monitor_id) monitor_id, checked_at
    FROM check_results
    ORDER BY monitor_id, checked_at DESC
  `;
  const lastCheckMap = new Map(
    latestRows.map((r) => [r.monitor_id as string, new Date(r.checked_at as string)])
  );

  const dueMonitors = monitors.filter((monitor) => {
    const lastCheckedAt = lastCheckMap.get(monitor.id);
    if (!lastCheckedAt) return true;
    const secondsSinceLastCheck = (Date.now() - lastCheckedAt.getTime()) / 1000;
    return secondsSinceLastCheck >= monitor.check_interval_seconds - 10;
  });

  const results: Array<{ monitor_id: string; name: string; status: string }> = [];

  for (let i = 0; i < dueMonitors.length; i += CRON_CHECK_CONCURRENCY) {
    const batch = dueMonitors.slice(i, i + CRON_CHECK_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async (monitor) => {
        const { checkResult } = await recordMonitorCheck(monitor);
        return {
          monitor_id: monitor.id,
          name: monitor.name,
          status: checkResult.status,
        };
      })
    );
    for (const entry of settled) {
      if (entry.status === "fulfilled") results.push(entry.value);
      else console.error("Error in cron monitor check:", entry.reason);
    }
  }

  let pruned = 0;
  try {
    const deleted = await sql`
      DELETE FROM check_results
      WHERE checked_at < now() - interval '30 days'
      RETURNING id
    `;
    pruned = deleted.length;

    await sql`
      DELETE FROM incidents
      WHERE status = 'resolved'
        AND resolved_at < now() - interval '90 days'
    `;
  } catch (err) {
    console.error("Error pruning old data:", err);
  }

  return NextResponse.json({
    message: `Checked ${results.length} monitor(s), pruned ${pruned} old records`,
    checked: results.length,
    pruned,
    results,
  });
}
