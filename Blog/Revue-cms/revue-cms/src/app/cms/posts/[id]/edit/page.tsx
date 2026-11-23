import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { PostEditor } from "./editor";

export const dynamic = "force-dynamic";

export default async function EditPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/cms");

  const { data: post, error } = await supabase
    .from("posts")
    .select("*")
    .eq("id", id)
    .single();

  if (error || !post) notFound();

  const [categoriesRes, tags, authorsRes, postTagsRes] = await Promise.all([
    supabase.from("categories").select("*").order("name"),
    fetchAllRows((from, to) =>
      supabase.from("tags").select("*").order("name").order("id").range(from, to),
    ),
    supabase.from("authors").select("*").order("name"),
    supabase.from("post_tags").select("tag_id").eq("post_id", id),
  ]);

  const selectedTagIds = (postTagsRes.data ?? []).map((r) => r.tag_id);

  return (
    <PostEditor
      key={post.id}
      post={post}
      categories={categoriesRes.data ?? []}
      tags={tags}
      authors={authorsRes.data ?? []}
      selectedTagIds={selectedTagIds}
    />
  );
}
