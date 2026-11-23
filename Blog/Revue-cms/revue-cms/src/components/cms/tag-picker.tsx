'use client';

import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import type { Tag } from '@/lib/supabase/database.types';

const MAX_SUGGESTIONS = 30;

/** Selected tags as removable chips, plus a search box for adding more. */
export function TagPicker({
  tags,
  value,
  onChange,
}: {
  tags: Tag[];
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState('');

  const byId = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const selected = value.map((id) => byId.get(id)).filter((t): t is Tag => Boolean(t));

  const term = search.trim().toLowerCase();
  const matches = useMemo(() => {
    const chosen = new Set(value);
    return tags.filter((t) => !chosen.has(t.id) && (!term || t.name.toLowerCase().includes(term)));
  }, [tags, value, term]);
  const shown = matches.slice(0, MAX_SUGGESTIONS);

  return (
    <div className="space-y-3">
      {selected.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((t) => (
            <span
              key={t.id}
              className="inline-flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-xs text-white"
            >
              {t.name}
              <button
                type="button"
                onClick={() => onChange(value.filter((id) => id !== t.id))}
                aria-label={`Remove tag ${t.name}`}
                className="rounded-full opacity-80 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-xs text-stone">No tags yet.</p>
      )}

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone" aria-hidden />
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Search ${tags.length.toLocaleString('en-US')} tags…`}
          aria-label="Search tags"
          className="h-9 pl-9"
        />
      </div>

      {(term || tags.length <= MAX_SUGGESTIONS) && (
        <div>
          {shown.length === 0 ? (
            <p className="text-xs text-stone">
              {term ? 'No matching tags. Create new ones on the Tags page.' : 'All tags are selected.'}
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {shown.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onChange([...value, t.id])}
                  className="rounded-full border border-mist px-2.5 py-1 text-xs text-stone transition-colors hover:border-brand hover:text-brand"
                >
                  + {t.name}
                </button>
              ))}
            </div>
          )}
          {matches.length > shown.length && (
            <p className="mt-2 text-xs text-stone">
              {(matches.length - shown.length).toLocaleString('en-US')} more — keep typing to narrow down.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
