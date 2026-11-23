'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreVertical, Eye, Copy, Trash2, ExternalLink, Pencil, Loader2 } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/cms/status-badge';
import {
  deletePosts, duplicatePost, setPostsStatus,
  type ActionResult, type BulkStatus,
} from '@/app/cms/posts/actions';
import type { PostListItem } from '@/lib/post-list';

type PendingConfirm =
  | { kind: 'delete'; ids: string[] }
  | { kind: 'status'; ids: string[]; status: BulkStatus };

const STATUS_VERB: Record<BulkStatus, string> = {
  published: 'Publish',
  draft: 'Move to draft',
  archived: 'Archive',
};

const menuItem =
  'flex w-full cursor-pointer select-none items-center gap-2 rounded px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-mist';

/**
 * The CMS post list. With `selectable` it adds checkboxes, bulk actions and a row menu;
 * without it (dashboard) it is a plain read-only list.
 */
export function PostsTable({
  posts,
  selectable = false,
  canDelete = false,
  emptyMessage = 'No posts here yet.',
}: {
  posts: PostListItem[];
  selectable?: boolean;
  canDelete?: boolean;
  emptyMessage?: React.ReactNode;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [message, setMessage] = useState<{ variant: 'error' | 'success'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Drop selections for rows that are no longer on this page (after a filter, page or delete).
  useEffect(() => {
    setSelected((prev) => {
      const visible = new Set(posts.map((p) => p.id));
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [posts]);

  const allSelected = posts.length > 0 && selected.size === posts.length;
  const plural = (n: number) => `${n} post${n === 1 ? '' : 's'}`;

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const run = (action: () => Promise<ActionResult>, done: (count: number) => string) => {
    setMessage(null);
    startTransition(async () => {
      const res = await action();
      setConfirm(null);
      if (res.error !== undefined) {
        setMessage({ variant: 'error', text: res.error });
        return;
      }
      setSelected(new Set());
      setMessage({ variant: 'success', text: done(res.count) });
      router.refresh();
    });
  };

  const onConfirm = () => {
    if (!confirm) return;
    if (confirm.kind === 'delete') {
      run(() => deletePosts(confirm.ids), (n) => `Deleted ${plural(n)}.`);
    } else {
      const { status } = confirm;
      run(
        () => setPostsStatus(confirm.ids, status),
        (n) =>
          status === 'published' ? `Published ${plural(n)}.`
          : status === 'draft' ? `Moved ${plural(n)} to draft.`
          : `Archived ${plural(n)}.`,
      );
    }
  };

  const grid = selectable
    ? 'md:grid-cols-[18px_minmax(0,1fr)_110px_130px_110px_32px]'
    : 'md:grid-cols-[minmax(0,1fr)_110px_130px_110px]';

  return (
    <div>
      {message && (
        <div className="px-3 pt-3">
          <Alert variant={message.variant} onDismiss={() => setMessage(null)}>
            {message.text}
          </Alert>
        </div>
      )}

      {isPending && !confirm && (
        <p
          role="status"
          className="flex items-center gap-2 border-b border-mist bg-journal px-[18px] py-2 text-xs text-stone"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
          Working…
        </p>
      )}

      {selectable && selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-mist bg-brand-50 px-[18px] py-2">
          <span className="mr-1 text-xs font-medium text-ink">{selected.size} selected</span>
          {(['published', 'draft', 'archived'] as const).map((status) => (
            <Button
              key={status}
              variant="outline"
              size="sm"
              className="h-8 bg-paper"
              disabled={isPending}
              onClick={() => setConfirm({ kind: 'status', ids: [...selected], status })}
            >
              {STATUS_VERB[status]}
            </Button>
          ))}
          {canDelete && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 bg-paper text-destructive hover:bg-destructive/10"
              disabled={isPending}
              onClick={() => setConfirm({ kind: 'delete', ids: [...selected] })}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          )}
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="ml-auto text-xs text-stone hover:text-ink"
          >
            Clear selection
          </button>
        </div>
      )}

      {posts.length > 0 && (
        <div
          className={cn(
            'flex items-center gap-3 border-b border-warm bg-journal px-[18px] py-2 text-[10px] font-medium uppercase tracking-[0.08em] text-faint md:grid md:gap-4',
            grid,
            !selectable && 'max-md:hidden',
          )}
        >
          {selectable && (
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(posts.map((p) => p.id)))}
              aria-label="Select all posts on this page"
              className="h-4 w-4 accent-brand"
            />
          )}
          <div>
            <span className="max-md:hidden">Title</span>
            {selectable && <span className="md:hidden">Select all</span>}
          </div>
          <div className="max-md:hidden">Status</div>
          <div className="max-md:hidden">Author</div>
          <div className="max-md:hidden">Updated</div>
          {selectable && <div className="max-md:hidden" />}
        </div>
      )}

      {posts.length === 0 ? (
        <p className="px-[18px] py-12 text-center text-sm text-stone">{emptyMessage}</p>
      ) : (
        posts.map((p) => (
          <div
            key={p.id}
            className={cn(
              'flex items-start gap-3 border-b border-warm px-[18px] py-3 last:border-0 md:grid md:items-center md:gap-4',
              grid,
              selected.has(p.id) && 'bg-brand-50/60',
            )}
          >
            {selectable && (
              <input
                type="checkbox"
                checked={selected.has(p.id)}
                onChange={() => toggle(p.id)}
                aria-label={`Select “${p.title}”`}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand md:mt-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <Link
                href={`/cms/posts/${p.id}/edit`}
                className="block truncate text-[13px] font-medium text-ink hover:text-brand"
              >
                {p.title || 'Untitled'}
              </Link>
              <p className="mt-0.5 truncate text-[11px] text-stone">
                {p.categoryName ?? 'Uncategorized'} · /{p.slug}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-stone md:hidden">
                <StatusBadge status={p.status} />
                <span>{p.dateLabel}</span>
                {p.authorName && <span>· {p.authorName}</span>}
              </div>
            </div>
            <div className="max-md:hidden">
              <StatusBadge status={p.status} />
            </div>
            <div className="truncate text-[13px] text-stone max-md:hidden">{p.authorName ?? '—'}</div>
            <div className="text-[13px] text-stone max-md:hidden">{p.dateLabel}</div>
            {selectable && (
              <RowMenu
                post={p}
                canDelete={canDelete}
                disabled={isPending}
                onDuplicate={() => run(() => duplicatePost(p.id), () => 'Duplicated as a new draft.')}
                onDelete={() => setConfirm({ kind: 'delete', ids: [p.id] })}
              />
            )}
          </div>
        ))
      )}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => { if (!open && !isPending) setConfirm(null); }}
        pending={isPending}
        destructive={confirm?.kind === 'delete'}
        title={
          confirm?.kind === 'delete'
            ? `Delete ${plural(confirm.ids.length)}?`
            : confirm
              ? `${STATUS_VERB[confirm.status]} ${plural(confirm.ids.length)}?`
              : ''
        }
        description={
          confirm?.kind === 'delete'
            ? 'This cannot be undone. Published posts are removed from the blog immediately.'
            : confirm?.status === 'published'
              ? 'They go live on the blog immediately.'
              : confirm
                ? 'Any that are live are removed from the blog immediately.'
                : undefined
        }
        confirmLabel={confirm?.kind === 'delete' ? 'Delete' : confirm ? STATUS_VERB[confirm.status] : 'Confirm'}
        onConfirm={onConfirm}
      />
    </div>
  );
}

function RowMenu({
  post,
  canDelete,
  disabled,
  onDuplicate,
  onDelete,
}: {
  post: PostListItem;
  canDelete: boolean;
  disabled: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        disabled={disabled}
        className="shrink-0 rounded-md p-1.5 text-stone hover:bg-mist hover:text-ink disabled:opacity-50"
        aria-label={`Actions for “${post.title}”`}
      >
        <MoreVertical className="h-4 w-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-40 w-44 rounded-md border border-mist bg-paper p-1 shadow-lg"
        >
          <DropdownMenu.Item asChild>
            <Link href={`/cms/posts/${post.id}/edit`} className={menuItem}>
              <Pencil className="h-4 w-4" /> Edit
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item asChild>
            <Link href={`/cms/posts/${post.id}/preview`} className={menuItem}>
              <Eye className="h-4 w-4" /> Preview
            </Link>
          </DropdownMenu.Item>
          {post.status === 'published' && (
            <DropdownMenu.Item asChild>
              <a href={`/blog/${post.slug}`} target="_blank" rel="noopener noreferrer" className={menuItem}>
                <ExternalLink className="h-4 w-4" /> View live
              </a>
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item className={menuItem} onSelect={onDuplicate}>
            <Copy className="h-4 w-4" /> Duplicate
          </DropdownMenu.Item>
          {canDelete && (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-mist" />
              <DropdownMenu.Item
                className={cn(menuItem, 'text-destructive data-[highlighted]:bg-destructive/10')}
                onSelect={onDelete}
              >
                <Trash2 className="h-4 w-4" /> Delete
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
