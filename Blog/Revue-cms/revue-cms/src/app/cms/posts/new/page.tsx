import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { PostEditor } from "../[id]/edit/editor";

export const dynamic = "force-dynamic";
export const metadata = { title: "New post" };

/** Blank editor. Nothing is written to the database until the first save. */
export default async function NewPostPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/cms/posts/new");

  const [categoriesRes, tags, authorsRes, ownAuthorRes] = await Promise.all([
    supabase.from("categories").select("*").order("name"),
    fetchAllRows((from, to) =>
      supabase.from("tags").select("*").order("name").order("id").range(from, to),
    ),
    supabase.from("authors").select("*").order("name"),
    supabase.from("authors").select("id").eq("user_id", user.id).maybeSingle(),
  ]);

  return (
    <PostEditor
      post={{ status: "draft", author_id: ownAuthorRes.data?.id ?? null }}
      categories={categoriesRes.data ?? []}
      tags={tags}
      authors={authorsRes.data ?? []}
      selectedTagIds={[]}
    />
  );
}
