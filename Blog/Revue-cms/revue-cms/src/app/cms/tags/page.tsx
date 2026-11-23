import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { CmsPage, PageHeader } from "@/components/cms/page";
import { TaxonomyManager } from "@/components/cms/taxonomy-manager";
import { saveTag, deleteTag } from "./actions";

export const dynamic = "force-dynamic";

export default async function TagsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/cms/tags");

  const tags = await fetchAllRows((from, to) =>
    supabase
      .from("tags")
      .select("*, post_tags:post_tags(count)")
      .order("name")
      .order("id")
      .range(from, to),
  );

  const items = tags.map((t) => ({
    id: t.id,
    name: t.name,
    slug: t.slug,
    post_count: Array.isArray(t.post_tags) ? t.post_tags[0]?.count ?? 0 : 0,
  }));

  return (
    <CmsPage width="medium">
      <PageHeader
        title="Tags"
        description="Granular labels for posts. A post can have many tags."
      />
      <TaxonomyManager
        items={items}
        singular="tag"
        plural="tags"
        namePlaceholder="e.g. brand strategy"
        deleteWarning="The tag is removed from every post that uses it. This cannot be undone."
        save={saveTag}
        remove={deleteTag}
      />
    </CmsPage>
  );
}
