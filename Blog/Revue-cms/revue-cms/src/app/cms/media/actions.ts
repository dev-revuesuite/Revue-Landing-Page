"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { CMS_DELETE_BLOCKED_MESSAGE, isCmsAgentEmail } from "@/lib/cms-auth";
import type { Media } from "@/lib/supabase/database.types";
import { isAllowedImageFile, MAX_UPLOAD_LABEL, MAX_UPLOAD_BYTES } from "@/lib/upload-limits";

export async function uploadMediaFile(
  formData: FormData,
): Promise<{ row?: Media; error?: string }> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { error: "Not authenticated" };

    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return { error: "No file provided" };
    }

    if (!isAllowedImageFile(file)) {
      return { error: "Only image files are supported (JPEG, PNG, WebP, GIF, etc.)." };
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return { error: `File must be ${MAX_UPLOAD_LABEL} or smaller.` };
    }

    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "-");
    const path = `uploads/${Date.now()}-${safe}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    const contentType =
      file.type && file.type.startsWith("image/") ? file.type : "application/octet-stream";

    const { error: upErr } = await supabase.storage.from("media").upload(path, bytes, {
      contentType,
      cacheControl: "31536000",
      upsert: false,
    });
    if (upErr) return { error: upErr.message };

    const {
      data: { publicUrl },
    } = supabase.storage.from("media").getPublicUrl(path);

    const { data: row, error: dbErr } = await supabase
      .from("media")
      .insert({
        url: publicUrl,
        storage_path: path,
        filename: safe,
        mime_type: contentType,
        size_bytes: file.size,
        alt_text: "",
        folder: "uploads",
        uploaded_by: user.id,
      })
      .select()
      .single();

    if (dbErr) {
      await supabase.storage.from("media").remove([path]);
      return { error: dbErr.message };
    }

    revalidatePath("/cms/media");
    return { row: row as Media };
  } catch (err) {
    console.error("uploadMediaFile failed:", err);
    return {
      error:
        err instanceof Error
          ? err.message
          : "Upload failed. Check your connection and try a smaller image.",
    };
  }
}

/** Most recent images for the picker, optionally filtered by filename or alt text. */
export async function listMedia(search = ""): Promise<{ rows: Media[]; error?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { rows: [], error: "Not authenticated" };

  let query = supabase
    .from("media")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(60);

  // Keep only characters that are safe inside a PostgREST or() filter.
  const term = search.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 60);
  if (term) {
    const like = `%${term}%`;
    query = query.or(`filename.ilike.${like},alt_text.ilike.${like}`);
  }

  const { data, error } = await query;
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as Media[] };
}

export async function updateMediaAlt(id: string, alt: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };

  const { error } = await supabase
    .from("media")
    .update({ alt_text: alt })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/cms/media");
  return { success: true };
}

export async function deleteMedia(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated" };
  if (isCmsAgentEmail(user.email)) return { error: CMS_DELETE_BLOCKED_MESSAGE };

  const { data: row, error: fetchErr } = await supabase
    .from("media")
    .select("storage_path")
    .eq("id", id)
    .single();
  if (fetchErr) return { error: fetchErr.message };

  if (row?.storage_path) {
    await supabase.storage.from("media").remove([row.storage_path]);
  }

  const { error } = await supabase.from("media").delete().eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/cms/media");
  return { success: true };
}
