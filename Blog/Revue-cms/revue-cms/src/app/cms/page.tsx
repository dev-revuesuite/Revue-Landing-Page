import Link from 'next/link';
import { Plus, Search } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CmsPage, PageHeader, Panel } from '@/components/cms/page';
import { PostsTable } from '@/components/cms/posts-table';
import { toPostListItems } from '@/lib/post-list';
import { firstName } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const STALE_DRAFT_DAYS = 14;

export default async function Dashboard() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase.from('users').select('full_name').eq('id', user.id).maybeSingle()
    : { data: null };

  const now = new Date().toISOString();
  const staleBefore = new Date(Date.now() - STALE_DRAFT_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const count = () => supabase.from('posts').select('id', { count: 'exact', head: true });

  const [
    { count: total },
    { count: published },
    { count: drafts },
    { count: scheduled },
    { data: recent },
    { count: staleDrafts },
    { count: overdueScheduled },
    { data: nextScheduled },
  ] = await Promise.all([
    count(),
    count().eq('status', 'published'),
    count().eq('status', 'draft'),
    count().eq('status', 'scheduled'),
    supabase
      .from('posts')
      .select('id,title,slug,status,updated_at,published_at,author_id,category_id')
      .order('updated_at', { ascending: false })
      .limit(8),
    count().eq('status', 'draft').lt('updated_at', staleBefore),
    count().eq('status', 'scheduled').lte('published_at', now),
    supabase
      .from('posts')
      .select('published_at')
      .eq('status', 'scheduled')
      .gt('published_at', now)
      .order('published_at', { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const authorIds = [...new Set((recent ?? []).map((p) => p.author_id).filter(Boolean))] as string[];
  const categoryIds = [...new Set((recent ?? []).map((p) => p.category_id).filter(Boolean))] as string[];

  const [{ data: authors }, { data: categories }] = await Promise.all([
    authorIds.length
      ? supabase.from('authors').select('id,name').in('id', authorIds)
      : Promise.resolve({ data: [] }),
    categoryIds.length
      ? supabase.from('categories').select('id,name').in('id', categoryIds)
      : Promise.resolve({ data: [] }),
  ]);

  const nextDate = nextScheduled?.published_at
    ? new Date(nextScheduled.published_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    : null;

  const stats = [
    { label: 'Total posts', value: total ?? 0, href: '/cms/posts', note: null as string | null },
    { label: 'Published', value: published ?? 0, href: '/cms/posts?status=published', note: null },
    {
      label: 'Drafts',
      value: drafts ?? 0,
      href: '/cms/posts?status=draft',
      note: staleDrafts ? `${staleDrafts} untouched for ${STALE_DRAFT_DAYS}+ days` : null,
      warn: Boolean(staleDrafts),
    },
    {
      label: 'Scheduled',
      value: scheduled ?? 0,
      href: '/cms/posts?status=scheduled',
      note: nextDate ? `Next: ${nextDate}` : null,
    },
  ];

  const attention = [
    staleDrafts
      ? {
          text: `${staleDrafts} draft${staleDrafts === 1 ? ' has' : 's have'} not been touched in ${STALE_DRAFT_DAYS} days.`,
          href: '/cms/posts?status=draft&sort=updated_asc',
          action: 'Review oldest drafts',
        }
      : null,
    overdueScheduled
      ? {
          text: `${overdueScheduled} scheduled post${overdueScheduled === 1 ? ' is' : 's are'} past the publish date and still not live.`,
          href: '/cms/posts?status=scheduled',
          action: 'Open scheduled posts',
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <CmsPage>
      <PageHeader
        title="Dashboard"
        heading={`Welcome back, ${firstName(profile?.full_name, 'there')}`}
        description="Here's what's happening across The Revue Journal."
        actions={
          <Button asChild size="sm">
            <Link href="/cms/posts/new">
              <Plus className="h-4 w-4" />
              New post
            </Link>
          </Button>
        }
      />

      <form action="/cms/posts" method="get" role="search" className="relative mb-6 max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone" aria-hidden />
        <Input
          type="search"
          name="q"
          placeholder="Search posts by title…"
          aria-label="Search posts by title"
          className="h-9 bg-paper pl-9"
        />
      </form>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="rounded-[10px] border border-mist bg-paper p-4 transition-colors hover:border-brand/40"
          >
            <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-stone">{s.label}</p>
            <p className="text-[26px] font-medium tabular-nums tracking-tight">
              {s.value.toLocaleString('en-US')}
            </p>
            {s.note && (
              <p className={cn('mt-1 text-[11px]', 'warn' in s && s.warn ? 'text-amber-700' : 'text-positive')}>
                {s.note}
              </p>
            )}
          </Link>
        ))}
      </div>

      {attention.length > 0 && (
        <Panel className="mb-6">
          <h2 className="border-b border-mist px-[18px] py-3 text-sm font-medium">Needs attention</h2>
          <ul>
            {attention.map((item) => (
              <li
                key={item.href}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-warm px-[18px] py-3 text-[13px] last:border-0"
              >
                <span className="text-slate">{item.text}</span>
                <Link href={item.href} className="font-medium text-brand hover:underline">
                  {item.action} →
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-mist px-[18px] py-3">
          <h2 className="text-sm font-medium">Recently updated</h2>
          <Link href="/cms/posts" className="text-xs font-medium text-brand hover:underline">
            View all posts →
          </Link>
        </div>
        <PostsTable
          posts={toPostListItems(recent ?? [], authors ?? [], categories ?? [])}
          emptyMessage={
            <>
              No posts yet.{' '}
              <Link href="/cms/posts/new" className="font-medium text-brand underline">
                Write your first one →
              </Link>
            </>
          }
        />
      </Panel>
    </CmsPage>
  );
}
