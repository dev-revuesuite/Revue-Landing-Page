'use server';

import { revalidatePath, revalidateTag } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { CMS_DELETE_BLOCKED_MESSAGE, isCmsAgentEmail } from '@/lib/cms-auth';
import { slugify, calcReadingTime } from '@/lib/utils';

type ServerClient = Awaited<ReturnType<typeof createClient>>;

const PostSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, 'Add a title before saving.'),
  slug: z.string().optional(),
  excerpt: z.string().optional().nullable(),
  content_json: z.any().optional().nullable(),
  content_html: z.string().optional().nullable(),
  featured_image: z.string().url('Featured image must be a full https:// link.').optional().nullable().or(z.literal('')),
  status: z.enum(['draft', 'scheduled', 'published', 'archived']).default('draft'),
  published_at: z.string().datetime().optional().nullable(),
  author_id: z.string().uuid().optional().nullable(),
  category_id: z.string().uuid().optional().nullable(),
  tag_ids: z.array(z.string().uuid()).optional(),

  meta_title: z.string().optional().nullable(),
  meta_description: z.string().optional().nullable(),
  focus_keyword: z.string().optional().nullable(),
  canonical_url: z.string().url('Canonical URL must be a full https:// link.').optional().nullable().or(z.literal('')),
  og_image: z.string().url('Open Graph image must be a full https:// link.').optional().nullable().or(z.literal('')),
  robots: z.string().optional().nullable(),
  schema_type: z.string().optional().nullable(),

  faqs: z.array(z.object({ question: z.string(), answer: z.string() })).optional(),
  cta_block: z.any().optional().nullable(),
});

export type PostInput = z.infer<typeof PostSchema>;

export type SavePostResult =
  | { error: string }
  | { error?: undefined; id: string; slug: string; status: PostInput['status']; publishedAt: string | null };

export type ActionResult = { error: string } | { error?: undefined; count: number };

const BULK_STATUSES = ['draft', 'published', 'archived'] as const;
export type BulkStatus = (typeof BULK_STATUSES)[number];

const IdsSchema = z.array(z.string().uuid()).min(1).max(100);

/** Turn a database error into a message an editor can act on. */
function describeDbError(error: { code?: string; message: string }): string {
  if (error.code === '23505') {
    return 'Another post already uses this slug. Change the slug in the Publish panel and save again.';
  }
  if (error.code === '42501') {
    return 'Your account is not allowed to make this change.';
  }
  return error.message;
}

function parseJsonField<T>(value: FormDataEntryValue | undefined, fallback: T): T {
  if (typeof value !== 'string' || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Find the signed-in user's author profile, creating one the first time they write. */
async function ensureAuthorId(supabase: ServerClient, userId: string): Promise<string | null> {
  const { data: existing } = await supabase
    .from('authors').select('id').eq('user_id', userId).maybeSingle();
  if (existing) return existing.id;

  const { data: u } = await supabase
    .from('users').select('full_name,email').eq('id', userId).maybeSingle();
  const name = u?.full_name || u?.email?.split('@')[0] || 'Author';
  const { data: created } = await supabase
    .from('authors')
    .insert({ user_id: userId, name, slug: slugify(`${name}-${userId.slice(0, 6)}`) })
    .select('id')
    .single();
  return created?.id ?? null;
}

function revalidatePosts(slugs: Array<string | null | undefined>) {
  revalidatePath('/cms/posts');
  revalidatePath('/cms');
  revalidatePath('/blog');
  revalidateTag('posts'); // the cached blog listing data
  revalidatePath('/sitemap.xml');
  revalidatePath('/rss.xml');
  for (const slug of slugs) {
    if (slug) revalidatePath(`/blog/${slug}`);
  }
}

/** Create or update a post from the editor form. Never throws for user-fixable problems. */
export async function savePost(formData: FormData): Promise<SavePostResult> {
  const raw = Object.fromEntries(formData.entries());
  const result = PostSchema.safeParse({
    ...raw,
    id: raw.id || undefined,
    content_json: parseJsonField(raw.content_json, null),
    faqs: parseJsonField(raw.faqs, []),
    tag_ids: parseJsonField(raw.tag_ids, []),
    // normalize empty strings to nulls for nullable fields
    featured_image: raw.featured_image || null,
    canonical_url: raw.canonical_url || null,
    og_image: raw.og_image || null,
    author_id: raw.author_id || null,
    category_id: raw.category_id || null,
    published_at: raw.published_at || null,
  });
  if (!result.success) {
    return { error: result.error.issues[0]?.message ?? 'Some fields are not valid.' };
  }
  const parsed = result.data;

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Your session has expired. Sign in again.' };

  const slug = slugify(parsed.slug?.trim() || parsed.title);
  if (!slug) return { error: 'The slug cannot be empty.' };

  const publishedAt =
    parsed.status === 'published' && !parsed.published_at
      ? new Date().toISOString()
      : parsed.published_at ?? null;

  const payload = {
    title: parsed.title,
    slug,
    excerpt: parsed.excerpt,
    content_json: parsed.content_json,
    content_html: parsed.content_html,
    featured_image: parsed.featured_image || null,
    status: parsed.status,
    published_at: publishedAt,
    author_id: parsed.author_id ?? null,
    category_id: parsed.category_id ?? null,
    meta_title: parsed.meta_title,
    meta_description: parsed.meta_description,
    focus_keyword: parsed.focus_keyword,
    canonical_url: parsed.canonical_url || null,
    og_image: parsed.og_image || null,
    robots: parsed.robots,
    schema_type: parsed.schema_type,
    faqs: parsed.faqs ?? [],
    cta_block: parsed.cta_block,
    reading_time: calcReadingTime(parsed.content_html),
  };

  let id: string;
  let previousSlug: string | null = null;

  if (!parsed.id) {
    if (!payload.author_id) payload.author_id = await ensureAuthorId(supabase, user.id);
    const { data, error } = await supabase.from('posts').insert(payload).select('id').single();
    if (error) return { error: describeDbError(error) };
    id = data.id;
  } else {
    id = parsed.id;
    const { data: before } = await supabase.from('posts').select('slug').eq('id', id).maybeSingle();
    previousSlug = before?.slug ?? null;

    const { data: updated, error } = await supabase
      .from('posts').update(payload).eq('id', id).select('id');
    if (error) return { error: describeDbError(error) };
    if (!updated?.length) {
      return { error: 'This post could not be saved. It may have been deleted, or your account cannot edit it.' };
    }

    // Revision snapshot
    await supabase.from('revisions').insert({
      post_id: id,
      title: parsed.title,
      content_json: parsed.content_json,
      content_html: parsed.content_html,
      edited_by: user.id,
    });
  }

  // Reconcile tags
  if (parsed.tag_ids) {
    const postId = id;
    const { error: clearErr } = await supabase.from('post_tags').delete().eq('post_id', postId);
    if (clearErr) return { error: `The post was saved, but its tags were not: ${clearErr.message}` };
    if (parsed.tag_ids.length) {
      const { error: tagErr } = await supabase
        .from('post_tags')
        .insert(parsed.tag_ids.map((tag_id) => ({ post_id: postId, tag_id })));
      if (tagErr) return { error: `The post was saved, but its tags were not: ${tagErr.message}` };
    }
  }

  revalidatePosts([slug, previousSlug]);

  return { id, slug, status: parsed.status, publishedAt };
}

export async function duplicatePost(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated' };

  const { data: original, error: readErr } = await supabase
    .from('posts').select('*').eq('id', id).single();
  if (readErr || !original) return { error: readErr?.message ?? 'Post not found.' };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { id: _i, created_at: _c, updated_at: _u, search_vector: _s, view_count: _v, ...rest } = original as any;
  const { data: copy, error } = await supabase
    .from('posts')
    .insert({
      ...rest,
      title: `${original.title} (copy)`,
      slug: slugify(`${original.slug}-copy-${Date.now().toString(36)}`),
      status: 'draft',
      published_at: null,
    })
    .select('id')
    .single();
  if (error) return { error: describeDbError(error) };

  const { data: tagRows } = await supabase.from('post_tags').select('tag_id').eq('post_id', id);
  if (tagRows?.length) {
    await supabase
      .from('post_tags')
      .insert(tagRows.map((t) => ({ post_id: copy.id, tag_id: t.tag_id })));
  }

  revalidatePath('/cms/posts');
  revalidatePath('/cms');
  return { count: 1 };
}

/** Delete one or more posts. Automation logins are refused. */
export async function deletePosts(ids: string[]): Promise<ActionResult> {
  const parsed = IdsSchema.safeParse(ids);
  if (!parsed.success) return { error: 'Select between 1 and 100 posts.' };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated' };
  if (isCmsAgentEmail(user.email)) return { error: CMS_DELETE_BLOCKED_MESSAGE };

  const { data: deleted, error } = await supabase
    .from('posts').delete().in('id', parsed.data).select('slug');
  if (error) return { error: describeDbError(error) };
  if (!deleted?.length) return { error: 'Nothing was deleted. Your account may not be allowed to delete posts.' };

  revalidatePosts(deleted.map((p) => p.slug));
  return { count: deleted.length };
}

/** Publish, unpublish (back to draft) or archive several posts at once. */
export async function setPostsStatus(ids: string[], status: BulkStatus): Promise<ActionResult> {
  const parsed = IdsSchema.safeParse(ids);
  if (!parsed.success) return { error: 'Select between 1 and 100 posts.' };
  if (!BULK_STATUSES.includes(status)) return { error: 'Unknown status.' };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated' };

  const { data: updated, error } = await supabase
    .from('posts').update({ status }).in('id', parsed.data).select('slug');
  if (error) return { error: describeDbError(error) };
  if (!updated?.length) return { error: 'Nothing was changed. Your account may not be allowed to edit these posts.' };

  if (status === 'published') {
    // Posts published for the first time get a publish date of now.
    const { error: dateErr } = await supabase
      .from('posts')
      .update({ published_at: new Date().toISOString() })
      .in('id', parsed.data)
      .is('published_at', null);
    if (dateErr) return { error: describeDbError(dateErr) };
  }

  revalidatePosts(updated.map((p) => p.slug));
  return { count: updated.length };
}
