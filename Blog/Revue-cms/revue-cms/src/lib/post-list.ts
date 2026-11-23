import { formatRelativeTime } from '@/lib/utils';
import type { PostStatus } from '@/lib/supabase/database.types';

/** One row in a CMS post list, with names and date labels already resolved on the server. */
export type PostListItem = {
  id: string;
  title: string;
  slug: string;
  status: PostStatus;
  authorName: string | null;
  categoryName: string | null;
  /** "3h ago", or the go-live date for scheduled posts. */
  dateLabel: string;
};

type PostListRow = {
  id: string;
  title: string;
  slug: string;
  status: PostStatus;
  published_at: string | null;
  updated_at: string;
  author_id: string | null;
  category_id: string | null;
};

type Named = { id: string; name: string };

export function toPostListItems(
  rows: PostListRow[],
  authors: Named[],
  categories: Named[],
): PostListItem[] {
  const authorNames = new Map(authors.map((a) => [a.id, a.name]));
  const categoryNames = new Map(categories.map((c) => [c.id, c.name]));

  return rows.map((p) => ({
    id: p.id,
    title: p.title,
    slug: p.slug,
    status: p.status,
    authorName: p.author_id ? authorNames.get(p.author_id) ?? null : null,
    categoryName: p.category_id ? categoryNames.get(p.category_id) ?? null : null,
    dateLabel:
      p.status === 'scheduled' && p.published_at
        ? new Date(p.published_at).toLocaleString('en-US', {
            month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
          })
        : formatRelativeTime(p.updated_at),
  }));
}
