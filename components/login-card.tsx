"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const ERROR_MESSAGES: Record<string, string> = {
  no_code: "Authorization code was not provided.",
  missing_config:
    "OAuth is not configured. Set NEXT_PUBLIC_VERCEL_APP_CLIENT_ID and VERCEL_APP_CLIENT_SECRET.",
  state_mismatch: "Security validation failed (state mismatch). Please try again.",
  nonce_mismatch: "Security validation failed (nonce mismatch). Please try again.",
  token_exchange_failed: "Failed to exchange authorization code.",
  user_fetch_failed: "Failed to fetch user profile.",
  no_email: "No email associated with your Vercel account.",
  not_allowed: "Your email is not on the allowed list. Contact the admin.",
  unexpected: "An unexpected error occurred. Please try again.",
};

interface LoginCardProps {
  clientId: string;
  adminEnabled?: boolean;
  publicDemo?: boolean;
  error?: string;
}

export function LoginCard({
  clientId,
  adminEnabled = false,
  publicDemo = false,
  error,
}: LoginCardProps) {
  const router = useRouter();
  const isVercelConfigured = clientId.length > 0;
  const [secret, setSecret] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  function handleSignIn() {
    window.location.href = "/api/auth/authorize";
  }

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    if (!secret.trim()) return;
    setSubmitting(true);
    setAdminError(null);
    try {
      const res = await fetch("/api/auth/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setAdminError(payload.error ?? "Authentication failed.");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setAdminError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary">
            <Activity className="h-6 w-6 text-primary-foreground" />
          </div>
          <CardTitle className="text-xl font-semibold tracking-tight text-foreground">
            Website Uptime &amp; SSL Monitor
          </CardTitle>
          <CardDescription className="text-muted-foreground">
            {adminEnabled
              ? "Enter the admin passphrase to manage monitors."
              : "Sign in with your Vercel account to access the dashboard."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {error && (
            <div className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {ERROR_MESSAGES[error] ?? "An error occurred."}
            </div>
          )}

          {adminEnabled && (
            <form onSubmit={handleAdminLogin} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="admin-secret">Admin Passphrase</Label>
                <Input
                  id="admin-secret"
                  type="password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder="Enter ADMIN_SECRET"
                  required
                />
              </div>
              {adminError && (
                <p className="text-xs text-destructive" role="alert">
                  {adminError}
                </p>
              )}
              <Button type="submit" disabled={submitting} className="w-full" size="lg">
                {submitting ? "Signing in..." : "Unlock Admin Controls"}
              </Button>
            </form>
          )}

          {isVercelConfigured && (
            <Button
              onClick={handleSignIn}
              variant={adminEnabled ? "outline" : "default"}
              className={
                adminEnabled ? "w-full" : "w-full bg-foreground text-background hover:bg-foreground/90"
              }
              size="lg"
            >
              <svg
                className="mr-2 h-4 w-4"
                viewBox="0 0 76 65"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M37.5274 0L75.0548 65H0L37.5274 0Z" />
              </svg>
              Sign In with Vercel
            </Button>
          )}

          {!isVercelConfigured && !adminEnabled && (
            <div className="rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
              Configure ADMIN_SECRET or Vercel OAuth credentials to enable login.
            </div>
          )}

          {publicDemo && (
            <Button asChild variant="ghost" size="sm" className="w-full">
              <Link href="/dashboard">Continue in Read-Only Demo</Link>
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
