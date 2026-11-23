import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Plus } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { isCmsAgentEmail } from '@/lib/cms-auth';
import { cn } from '@/lib/cn';
import { Button } from '@/components/ui/button';
import { CmsPage, PageHeader, Panel } from '@/components/cms/page';
import { PostsTable } from '@/components/cms/posts-table';
import { LinkPending } from '@/components/cms/link-pending';
import { toPostListItems } from '@/lib/post-list';
import { PostsToolbar } from './toolbar';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;

const SORTS = {
  updated_desc: { column: 'updated_at', ascending: false },
  updated_asc: { column: 'updated_at', ascending: true },
  published_desc: { column: 'published_at', ascending: false },
  title_asc: { column: 'title', ascending: true },
} as const;
type SortKey = keyof typeof SORTS;

const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'draft', label: 'Drafts' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'published', label: 'Published' },
  { value: 'archived', label: 'Archived' },
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SearchParams = {
  status?: string;
  q?: string;
  category?: string;
  author?: string;
  sort?: string;
  page?: string;
};

/** Escape LIKE wildcards so a search for "50%" matches literally. */
function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export default async function PostsList({
  searchParams,
}: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  const status = STATUS_TABS.some((t) => t.value === sp.status) ? sp.status! : '';
  const q = (sp.q ?? '').trim().slice(0, 100);
  const category = sp.category === 'none' || UUID.test(sp.category ?? '') ? sp.category! : '';
  const author = UUID.test(sp.author ?? '') ? sp.author! : '';
  const sort: SortKey = sp.sort && sp.sort in SORTS ? (sp.sort as SortKey) : 'updated_desc';
  const page = Math.max(1, Number.parseInt(sp.page ?? '1', 10) || 1);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyFilters = (query: any, withStatus: string) => {
    if (q) query = query.ilike('title', `%${escapeLike(q)}%`);
    if (category === 'none') query = query.is('category_id', null);
    else if (category) query = query.eq('category_id', category);
    if (author) query = query.eq('author_id', author);
    if (withStatus) query = query.eq('status', withStatus);
    return query;
  };

  const from = (page - 1) * PAGE_SIZE;
  const { column, ascending } = SORTS[sort];

  const [listRes, categoriesRes, authorsRes, ...countRes] = await Promise.all([
    applyFilters(
      supabase
        .from('posts')
        .select('id,title,slug,status,published_at,updated_at,author_id,category_id', { count: 'exact' }),
      status,
    )
      .order(column, { ascending, nullsFirst: false })
      .range(from, from + PAGE_SIZE - 1),
    supabase.from('categories').select('id,name').order('name'),
    supabase.from('authors').select('id,name').order('name'),
    ...STATUS_TABS.map((t) =>
      applyFilters(supabase.from('posts').select('id', { count: 'exact', head: true }), t.value),
    ),
  ]);

  const categories: { id: string; name: string }[] = categoriesRes.data ?? [];
  const authors: { id: string; name: string }[] = authorsRes.data ?? [];
  const total: number = listRes.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const posts = toPostListItems(listRes.data ?? [], authors, categories);

  const hrefWith = (overrides: Partial<SearchParams>) => {
    const next: SearchParams = { status, q, category, author, sort, page: String(page), ...overrides };
    const params = new URLSearchParams();
    if (next.status) params.set('status', next.status);
    if (next.q) params.set('q', next.q);
    if (next.category) params.set('category', next.category);
    if (next.author) params.set('author', next.author);
    if (next.sort && next.sort !== 'updated_desc') params.set('sort', next.sort);
    if (next.page && next.page !== '1') params.set('page', next.page);
    const qs = params.toString();
    return qs ? `/cms/posts?${qs}` : '/cms/posts';
  };

  // A page past the end (e.g. after deleting the last rows) falls back to the first page.
  if (page > 1 && (listRes.error || (listRes.data ?? []).length === 0)) {
    redirect(hrefWith({ page: '1' }));
  }

  const filtered = Boolean(q || category || author || status);
  const showingFrom = total === 0 ? 0 : from + 1;
  const showingTo = Math.min(from + PAGE_SIZE, total);

  return (
    <CmsPage>
      <PageHeader
        title="Posts"
        actions={
          <Button asChild size="sm">
            <Link href="/cms/posts/new">
              <Plus className="h-4 w-4" />
              New post
            </Link>
          </Button>
        }
      />

      <Panel>
        <div className="flex flex-wrap gap-1 border-b border-mist px-3 py-2.5" role="tablist" aria-label="Status">
          {STATUS_TABS.map((t, i) => {
            const active = status === t.value;
            return (
              <Link
                key={t.value}
                role="tab"
                aria-selected={active}
                href={hrefWith({ status: t.value, page: '1' })}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors',
                  active ? 'bg-ink text-white' : 'text-stone hover:bg-warm',
                )}
              >
                {t.label}
                <span className={cn('tabular-nums', active ? 'text-white/70' : 'text-faint')}>
                  {(countRes[i]?.count ?? 0).toLocaleString('en-US')}
                </span>
                <LinkPending className="h-3 w-3" />
              </Link>
            );
          })}
        </div>

        <PostsToolbar
          q={q}
          category={category}
          author={author}
          sort={sort}
          categories={categories}
          authors={authors}
        />

        <PostsTable
          posts={posts}
          selectable
          canDelete={!isCmsAgentEmail(user?.email)}
          emptyMessage={
            filtered ? 'No posts match these filters.' : 'No posts yet. Create the first one.'
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-mist px-[18px] py-3 text-xs text-stone">
          <p>
            Showing {showingFrom.toLocaleString('en-US')}–{showingTo.toLocaleString('en-US')} of{' '}
            {total.toLocaleString('en-US')}
          </p>
          <div className="flex items-center gap-2">
            <span>
              Page {Math.min(page, pageCount)} of {pageCount}
            </span>
            {page > 1 ? (
              <Button asChild variant="outline" size="sm">
                <Link href={hrefWith({ page: String(page - 1) })}>
                  <LinkPending />
                  Previous
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>Previous</Button>
            )}
            {page < pageCount ? (
              <Button asChild variant="outline" size="sm">
                <Link href={hrefWith({ page: String(page + 1) })}>
                  Next
                  <LinkPending />
                </Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>Next</Button>
            )}
          </div>
        </div>
      </Panel>
    </CmsPage>
  );
}
