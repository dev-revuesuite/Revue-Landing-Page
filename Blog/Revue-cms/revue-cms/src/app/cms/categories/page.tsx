import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { CmsPage, PageHeader } from "@/components/cms/page";
import { TaxonomyManager } from "@/components/cms/taxonomy-manager";
import { saveCategory, deleteCategory } from "./actions";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/cms/categories");

  const { data: categories } = await supabase
    .from("categories")
    .select("*, posts:posts(count)")
    .order("name");

  const items = (categories ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    description: c.description,
    post_count: Array.isArray(c.posts) ? c.posts[0]?.count ?? 0 : 0,
  }));

  return (
    <CmsPage width="medium">
      <PageHeader
        title="Categories"
        description="Organize posts into broad topics. Each post belongs to one category."
      />
      <TaxonomyManager
        items={items}
        singular="category"
        plural="categories"
        withDescription
        namePlaceholder="e.g. Creative Operations"
        deleteWarning="Posts in this category will need to be re-categorized. This cannot be undone."
        save={saveCategory}
        remove={deleteCategory}
      />
    </CmsPage>
  );
}
