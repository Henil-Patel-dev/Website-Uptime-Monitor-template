import { NextResponse } from "next/server";
import { setSession, verifyAdminSecret } from "@/lib/auth";

export async function POST(request: Request) {
  let body: { secret?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!process.env.ADMIN_SECRET) {
    return NextResponse.json(
      { error: "ADMIN_SECRET is not configured on this server" },
      { status: 503 }
    );
  }

  if (!verifyAdminSecret(body.secret ?? "")) {
    return NextResponse.json({ error: "Invalid admin passphrase" }, { status: 401 });
  }

  await setSession({
    email: process.env.ALLOWED_EMAILS?.split(",")[0]?.trim() || "admin@uptime-monitor.local",
    name: "Admin",
    avatar_url: null,
    isAdmin: true,
  });

  return NextResponse.json({ ok: true });
}
