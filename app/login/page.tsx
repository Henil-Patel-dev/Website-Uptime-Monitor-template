import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { LoginCard } from "@/components/login-card";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await getSession();
  if (session?.isAdmin !== false && session !== null) {
    redirect("/dashboard");
  }

  const { error } = await searchParams;
  const clientId = process.env.NEXT_PUBLIC_VERCEL_APP_CLIENT_ID ?? "";
  const adminEnabled = Boolean(process.env.ADMIN_SECRET);
  const publicDemo = process.env.PUBLIC_DEMO === "true";

  return (
    <LoginCard
      clientId={clientId}
      adminEnabled={adminEnabled}
      publicDemo={publicDemo}
      error={error}
    />
  );
}
