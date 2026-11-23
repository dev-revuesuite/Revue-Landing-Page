'use client';

import { useMemo, useState, useTransition } from 'react';
import { Plus, Pencil, Trash2, Search } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Panel } from '@/components/cms/page';

export type TaxonomyItem = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  post_count: number;
};

type SaveResult = { error?: string; success?: boolean };

/** List, create, rename and delete categories or tags. */
export function TaxonomyManager({
  items,
  singular,
  plural,
  withDescription = false,
  namePlaceholder,
  deleteWarning,
  save,
  remove,
}: {
  items: TaxonomyItem[];
  /** e.g. "category" */
  singular: string;
  /** e.g. "categories" */
  plural: string;
  withDescription?: boolean;
  namePlaceholder?: string;
  deleteWarning: string;
  save: (formData: FormData) => Promise<SaveResult>;
  remove: (id: string) => Promise<SaveResult>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [deleting, setDeleting] = useState<TaxonomyItem | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter((i) => i.name.toLowerCase().includes(term) || i.slug.includes(term));
  }, [items, search]);

  function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await save(formData);
      if (res.error) {
        setError(res.error);
      } else {
        setEditingId(null);
        setShowNew(false);
      }
    });
  }

  function handleDelete() {
    if (!deleting) return;
    setError(null);
    startTransition(async () => {
      const res = await remove(deleting.id);
      setDeleting(null);
      if (res.error) setError(res.error);
    });
  }

  const form = (item?: TaxonomyItem) => (
    <form action={handleSubmit} className="space-y-3 rounded-lg border border-brand/30 bg-brand/5 p-4">
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`name-${item?.id ?? 'new'}`}>Name</Label>
          <Input
            id={`name-${item?.id ?? 'new'}`}
            name="name"
            required
            autoFocus
            defaultValue={item?.name ?? ''}
            placeholder={namePlaceholder}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`slug-${item?.id ?? 'new'}`}>Slug (optional)</Label>
          <Input
            id={`slug-${item?.id ?? 'new'}`}
            name="slug"
            defaultValue={item?.slug ?? ''}
            placeholder="Generated from the name"
          />
        </div>
      </div>
      {withDescription && (
        <div className="space-y-1.5">
          <Label htmlFor={`description-${item?.id ?? 'new'}`}>Description</Label>
          <Textarea
            id={`description-${item?.id ?? 'new'}`}
            name="description"
            rows={2}
            defaultValue={item?.description ?? ''}
            placeholder="Short description shown on archive pages"
          />
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={isPending}>
          {isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() => { setEditingId(null); setShowNew(false); }}
        >
          Cancel
        </Button>
      </div>
    </form>
  );

  return (
    <div className="space-y-4">
      {error && <Alert onDismiss={() => setError(null)}>{error}</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone" aria-hidden />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${items.length.toLocaleString('en-US')} ${plural}…`}
            aria-label={`Search ${plural}`}
            className="h-9 bg-paper pl-9"
          />
        </div>
        {!showNew && (
          <Button size="sm" onClick={() => { setShowNew(true); setEditingId(null); }}>
            <Plus className="h-4 w-4" />
            New {singular}
          </Button>
        )}
      </div>

      {showNew && form()}

      <Panel className="divide-y divide-warm">
        {visible.length === 0 && (
          <p className="px-4 py-12 text-center text-sm text-stone">
            {items.length === 0 ? `No ${plural} yet.` : `No ${plural} match “${search}”.`}
          </p>
        )}
        {visible.map((item) =>
          editingId === item.id ? (
            <div key={item.id} className="p-3">
              {form(item)}
            </div>
          ) : (
            <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="text-sm font-medium text-ink">{item.name}</span>
                  <code className="font-mono text-xs text-stone">/{item.slug}</code>
                  <span className="text-xs text-stone">
                    {item.post_count} {item.post_count === 1 ? 'post' : 'posts'}
                  </span>
                </div>
                {item.description && (
                  <p className="mt-1 line-clamp-1 text-sm text-stone">{item.description}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={`Edit ${item.name}`}
                  onClick={() => { setEditingId(item.id); setShowNew(false); }}
                  disabled={isPending}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:bg-destructive/10"
                  aria-label={`Delete ${item.name}`}
                  onClick={() => setDeleting(item)}
                  disabled={isPending}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ),
        )}
      </Panel>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => { if (!open && !isPending) setDeleting(null); }}
        title={`Delete the ${singular} “${deleting?.name ?? ''}”?`}
        description={deleteWarning}
        confirmLabel="Delete"
        destructive
        pending={isPending}
        onConfirm={handleDelete}
      />
    </div>
  );
}
