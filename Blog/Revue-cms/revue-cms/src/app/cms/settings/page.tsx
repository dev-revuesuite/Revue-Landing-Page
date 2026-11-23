import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Alert } from "@/components/ui/alert";
import { CmsPage, PageHeader, Panel } from "@/components/cms/page";
import { SettingsForm } from "./form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/cms/settings");

  // Restrict to admins (gracefully degrade if role missing)
  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const isAdmin = profile?.role === "admin";

  const { data: settings } = await supabase.from("settings").select("*").maybeSingle();

  return (
    <CmsPage width="narrow">
      <PageHeader
        section="Configure"
        title="Settings"
        description="Global defaults for site identity, SEO and social profiles."
      />

      {!isAdmin && (
        <Alert variant="warning" className="mb-5">
          Read-only view. Only admins can change settings.
        </Alert>
      )}

      <Panel className="p-5 md:p-6">
        <SettingsForm settings={settings ?? null} disabled={!isAdmin} />
      </Panel>
    </CmsPage>
  );
}
