'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search, Loader2, X } from 'lucide-react';
import { Input, Select } from '@/components/ui/input';

type Option = { id: string; name: string };

/** Search box plus category / author / sort selects. All state lives in the URL. */
export function PostsToolbar({
  q,
  category,
  author,
  sort,
  categories,
  authors,
}: {
  q: string;
  category: string;
  author: string;
  sort: string;
  categories: Option[];
  authors: Option[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [term, setTerm] = useState(q);
  const lastSent = useRef(q);

  const update = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    params.delete('page');
    const qs = params.toString();
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  // Debounce typing so each keystroke doesn't hit the database.
  useEffect(() => {
    const next = term.trim();
    if (next === lastSent.current) return;
    const timer = setTimeout(() => {
      lastSent.current = next;
      update('q', next);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const hasFilters = Boolean(term || category || author);

  return (
    <div className="flex flex-col gap-2 border-b border-mist px-3 py-2.5 lg:flex-row lg:items-center">
      <div className="relative min-w-0 flex-1">
        {isPending ? (
          <Loader2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-stone" aria-hidden />
        ) : (
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone" aria-hidden />
        )}
        <Input
          type="search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search posts by title…"
          aria-label="Search posts by title"
          className="h-9 pl-9"
        />
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
        <Select
          value={category}
          onChange={(e) => update('category', e.target.value)}
          aria-label="Filter by category"
          className="h-9 lg:w-44"
        >
          <option value="">All categories</option>
          <option value="none">Uncategorized</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </Select>
        <Select
          value={author}
          onChange={(e) => update('author', e.target.value)}
          aria-label="Filter by author"
          className="h-9 lg:w-40"
        >
          <option value="">All authors</option>
          {authors.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </Select>
        <Select
          value={sort}
          onChange={(e) => update('sort', e.target.value === 'updated_desc' ? '' : e.target.value)}
          aria-label="Sort posts"
          className="col-span-2 h-9 sm:col-span-1 lg:w-44"
        >
          <option value="updated_desc">Recently updated</option>
          <option value="updated_asc">Oldest updated</option>
          <option value="published_desc">Recently published</option>
          <option value="title_asc">Title A–Z</option>
        </Select>
      </div>

      {hasFilters && (
        <button
          type="button"
          onClick={() => {
            setTerm('');
            lastSent.current = '';
            const params = new URLSearchParams(searchParams.toString());
            ['q', 'category', 'author', 'page'].forEach((k) => params.delete(k));
            const qs = params.toString();
            startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
          }}
          className="inline-flex items-center gap-1 self-start rounded-md px-2 py-1.5 text-xs text-stone hover:bg-warm hover:text-ink lg:self-auto"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
          Clear
        </button>
      )}
    </div>
  );
}
