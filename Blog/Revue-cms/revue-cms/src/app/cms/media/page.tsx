import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CmsPage, PageHeader } from "@/components/cms/page";
import { MediaLibrary } from "./library";

export const dynamic = "force-dynamic";

const MEDIA_LIMIT = 200;

export default async function MediaPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/cms/media");

  const { data: media } = await supabase
    .from("media")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(MEDIA_LIMIT);

  return (
    <CmsPage>
      <PageHeader
        title="Media"
        description={`Images used across posts. Showing the ${MEDIA_LIMIT} most recent.`}
      />
      <MediaLibrary initialMedia={media ?? []} />
    </CmsPage>
  );
}
