import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth";
import { getActiveMonitors } from "@/lib/queries";
import { recordMonitorCheck } from "@/lib/checker";

/**
 * POST /api/monitors/check-all
 *
 * Manually triggers a health check for every active monitor.
 * Unlike the cron endpoint, this skips the interval check and
 * runs all monitors immediately. Requires admin session auth.
 */
export async function POST() {
  try {
    const session = await requireAdminSession();
    if (!session) {
      return NextResponse.json({ error: "Admin authentication required" }, { status: 403 });
    }

    const monitors = await getActiveMonitors();

    if (monitors.length === 0) {
      return NextResponse.json({ message: "No active monitors", checked: 0 });
    }

    const results: Array<{
      monitor_id: string;
      name: string;
      status: string;
      response_time_ms: number | null;
    }> = [];

    // Run all checks in parallel for speed
    await Promise.all(
      monitors.map(async (monitor) => {
        try {
          const { checkResult } = await recordMonitorCheck(monitor);
          results.push({
            monitor_id: monitor.id,
            name: monitor.name,
            status: checkResult.status,
            response_time_ms: checkResult.response_time_ms,
          });
        } catch (error) {
          console.error(`Error checking monitor ${monitor.id}:`, error);
          // Continue with other monitors even if one fails
        }
      })
    );

    return NextResponse.json({
      message: `Checked ${results.length} monitor(s)`,
      checked: results.length,
      results,
    });
  } catch (error) {
    console.error("Error in check-all endpoint:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
