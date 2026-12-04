import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getMonitorById } from "@/lib/queries";
import { recordMonitorCheck } from "@/lib/checker";

/**
 * POST /api/monitors/:id/check - Manually trigger a check for a monitor
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const monitor = await getMonitorById(id);
  if (!monitor) {
    return NextResponse.json({ error: "Monitor not found" }, { status: 404 });
  }

  const { stored } = await recordMonitorCheck(monitor);
  return NextResponse.json(stored);
}
