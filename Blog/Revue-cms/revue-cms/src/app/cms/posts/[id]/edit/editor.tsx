'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft, Eye, ExternalLink, ImagePlus, Images, Loader2, Plus, Trash2,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { TiptapEditor } from '@/components/editor/tiptap';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input, Label, Select, Textarea } from '@/components/ui/input';
import { Panel } from '@/components/cms/page';
import { MediaPicker } from '@/components/cms/media-picker';
import { StatusBadge } from '@/components/cms/status-badge';
import { TagPicker } from '@/components/cms/tag-picker';
import { uploadImage } from '@/lib/upload-image';
import { savePost } from '../../actions';
import type { Post, Category, Tag, Author, PostStatus } from '@/lib/supabase/database.types';

const META_TITLE_MAX = 70;
const META_DESCRIPTION_MAX = 160;
const SITE_HOST = (process.env.NEXT_PUBLIC_SITE_URL || 'https://revuesuite.com')
  .replace(/^https?:\/\//, '')
  .replace(/\/$/, '');

type TabKey = 'content' | 'seo' | 'faqs';
const TABS: { key: TabKey; label: string }[] = [
  { key: 'content', label: 'Content' },
  { key: 'seo', label: 'SEO' },
  { key: 'faqs', label: 'FAQs' },
];

/** Client-safe slug (do not import `slugify` npm package in client components). */
function toSlug(str: string) {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

/** ISO timestamp → value for <input type="datetime-local">, in the browser's own timezone. */
function toLocalInputValue(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function countWords(html: string) {
  return html.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
}

interface Props {
  post: Partial<Post> & { id?: string };
  categories: Category[];
  tags: Tag[];
  authors: Author[];
  selectedTagIds: string[];
}

export function PostEditor({ post, categories, tags, authors, selectedTagIds: initialTagIds }: Props) {
  const router = useRouter();

  const [title, setTitle] = useState(post.title || '');
  const [slug, setSlug] = useState(post.slug || '');
  const [slugTouched, setSlugTouched] = useState(!!post.slug);
  const [excerpt, setExcerpt] = useState(post.excerpt || '');
  const [contentJson, setContentJson] = useState<any>(post.content_json || null);
  const [contentHtml, setContentHtml] = useState(post.content_html || '');
  // Automation-published posts have no content_json, only content_html. Seed the editor
  // from the HTML then, or it opens empty and the first edit replaces the whole article.
  const [initialContent] = useState<any>(() => post.content_json || post.content_html || null);
  const [featuredImage, setFeaturedImage] = useState(post.featured_image || '');
  const [status, setStatus] = useState<PostStatus>(post.status || 'draft');
  /** Status as last saved — what the badge and "View live" reflect. */
  const [savedStatus, setSavedStatus] = useState<PostStatus>(post.status || 'draft');
  /** Publish date as stored; sent back untouched unless the date field is edited. */
  const [storedPublishedAt, setStoredPublishedAt] = useState<string | null>(post.published_at ?? null);
  const [publishedAt, setPublishedAt] = useState(() => toLocalInputValue(post.published_at));
  const [publishedAtTouched, setPublishedAtTouched] = useState(false);
  const [authorId, setAuthorId] = useState(post.author_id || '');
  const [categoryId, setCategoryId] = useState(post.category_id || '');
  const [tagIds, setTagIds] = useState<string[]>(initialTagIds);

  // SEO
  const [metaTitle, setMetaTitle] = useState(post.meta_title || '');
  const [metaDescription, setMetaDescription] = useState(post.meta_description || '');
  const [focusKeyword, setFocusKeyword] = useState(post.focus_keyword || '');
  const [canonicalUrl, setCanonicalUrl] = useState(post.canonical_url || '');
  const [ogImage, setOgImage] = useState(post.og_image || '');
  const [robots, setRobots] = useState(post.robots || 'index,follow');
  const [schemaType, setSchemaType] = useState(post.schema_type || 'Article');

  // FAQs
  const [faqs, setFaqs] = useState<Array<{ question: string; answer: string }>>(
    Array.isArray(post.faqs) ? post.faqs : []
  );

  const [isPending, start] = useTransition();
  const [tab, setTab] = useState<TabKey>('content');
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  // Auto-slug from title until manually edited
  useEffect(() => {
    if (!slugTouched && title) setSlug(toSlug(title));
  }, [title, slugTouched]);

  // ----- Unsaved-changes tracking -----
  const fields = useMemo(
    () => ({
      title, slug, excerpt, contentHtml, featuredImage, status, publishedAt, authorId, categoryId,
      tagIds, metaTitle, metaDescription, focusKeyword, canonicalUrl, ogImage, robots, schemaType, faqs,
    }),
    [
      title, slug, excerpt, contentHtml, featuredImage, status, publishedAt, authorId, categoryId,
      tagIds, metaTitle, metaDescription, focusKeyword, canonicalUrl, ogImage, robots, schemaType, faqs,
    ],
  );
  const snapshot = useMemo(() => JSON.stringify(fields), [fields]);
  const [baseline, setBaseline] = useState(snapshot);
  const dirty = snapshot !== baseline;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const submit = (overrideStatus?: PostStatus) => {
    if (isPending) return;
    if (!title.trim()) {
      setError('Add a title before saving.');
      setTab('content');
      return;
    }

    const nextStatus = overrideStatus || status;
    const sent = fields;

    const fd = new FormData();
    if (post.id) fd.set('id', post.id);
    fd.set('title', title);
    fd.set('slug', slug);
    fd.set('excerpt', excerpt);
    fd.set('content_json', JSON.stringify(contentJson));
    fd.set('content_html', contentHtml);
    fd.set('featured_image', featuredImage);
    fd.set('status', nextStatus);
    if (publishedAtTouched) {
      if (publishedAt) fd.set('published_at', new Date(publishedAt).toISOString());
    } else if (storedPublishedAt) {
      fd.set('published_at', new Date(storedPublishedAt).toISOString());
    }
    fd.set('author_id', authorId);
    fd.set('category_id', categoryId);
    fd.set('tag_ids', JSON.stringify(tagIds));
    fd.set('meta_title', metaTitle);
    fd.set('meta_description', metaDescription);
    fd.set('focus_keyword', focusKeyword);
    fd.set('canonical_url', canonicalUrl);
    fd.set('og_image', ogImage);
    fd.set('robots', robots);
    fd.set('schema_type', schemaType);
    fd.set('faqs', JSON.stringify(faqs));

    setError(null);
    start(async () => {
      let res: Awaited<ReturnType<typeof savePost>>;
      try {
        res = await savePost(fd);
      } catch {
        setError('Could not reach the server. Check your connection and try again.');
        return;
      }
      if (res.error !== undefined) {
        setError(res.error);
        return;
      }

      const savedDate = toLocalInputValue(res.publishedAt);
      setStatus(res.status);
      setSavedStatus(res.status);
      setSlug(res.slug);
      setSlugTouched(true);
      setStoredPublishedAt(res.publishedAt);
      setPublishedAt(savedDate);
      setPublishedAtTouched(false);
      setSavedAt(new Date());
      // Mark exactly what was sent as saved; anything typed during the save stays "unsaved".
      setBaseline(JSON.stringify({ ...sent, status: res.status, slug: res.slug, publishedAt: savedDate }));

      if (!post.id) router.replace(`/cms/posts/${res.id}/edit`);
      else router.refresh();
    });
  };

  // Ctrl/Cmd+S saves with the current status.
  const submitRef = useRef(submit);
  submitRef.current = submit;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        submitRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Grow the title box with its text.
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [title, tab]);

  const words = useMemo(() => countWords(contentHtml), [contentHtml]);
  const isLive = savedStatus === 'published';

  const saveState = isPending
    ? 'Saving…'
    : dirty
      ? 'Unsaved changes'
      : savedAt
        ? `Saved at ${savedAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
        : post.id
          ? 'All changes saved'
          : 'Not saved yet';

  return (
    <div>
      {/* Sticky header: where you are, what state the post is in, and the save actions */}
      <div className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-mist bg-paper/95 px-4 py-2 backdrop-blur md:px-8">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/cms/posts"
            onClick={(e) => {
              if (dirty && !window.confirm('You have unsaved changes. Leave without saving?')) {
                e.preventDefault();
              }
            }}
            className="inline-flex items-center gap-1.5 text-sm text-stone hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Posts
          </Link>
          <span className="h-5 w-px bg-mist" aria-hidden />
          <StatusBadge status={savedStatus} />
          <span
            className={cn('truncate text-xs', dirty && !isPending ? 'text-amber-700' : 'text-stone')}
            aria-live="polite"
          >
            {saveState}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {post.id && (
            <Button asChild variant="ghost" size="sm">
              <Link href={`/cms/posts/${post.id}/preview`} target="_blank">
                <Eye className="h-4 w-4" /> Preview
              </Link>
            </Button>
          )}
          {post.id && isLive && (
            <Button asChild variant="ghost" size="sm">
              <a href={`/blog/${post.slug ?? slug}`} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" /> View live
              </a>
            </Button>
          )}
          {status === 'published' ? (
            <Button size="sm" disabled={isPending} onClick={() => submit()}>
              {isPending ? 'Saving…' : isLive ? 'Save changes' : 'Publish'}
            </Button>
          ) : (
            <>
              <Button variant="outline" size="sm" disabled={isPending} onClick={() => submit()}>
                {isLive ? 'Unpublish and save' : status === 'draft' ? 'Save draft' : `Save as ${status}`}
              </Button>
              <Button size="sm" disabled={isPending} onClick={() => submit('published')}>
                {isPending ? 'Saving…' : 'Publish'}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 px-4 py-6 md:px-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* MAIN */}
        <div className="min-w-0">
          {error && (
            <Alert className="mb-5" onDismiss={() => setError(null)}>
              {error}
            </Alert>
          )}

          <div className="mb-6 flex gap-1 border-b border-border" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  'relative px-4 py-2 text-sm transition-colors',
                  tab === t.key ? 'text-ink' : 'text-muted-foreground hover:text-ink',
                )}
              >
                {t.label}
                {t.key === 'faqs' && faqs.length > 0 && (
                  <span className="ml-1.5 text-xs text-stone">{faqs.length}</span>
                )}
                {tab === t.key && <span className="absolute bottom-[-1px] left-0 right-0 h-0.5 bg-ink" />}
              </button>
            ))}
          </div>

          {/* Content stays mounted while other tabs are open so the editor keeps its state. */}
          <div className={cn('space-y-5', tab !== 'content' && 'hidden')}>
            <textarea
              ref={titleRef}
              rows={1}
              value={title}
              onChange={(e) => setTitle(e.target.value.replace(/\n/g, ' '))}
              placeholder="Title"
              aria-label="Title"
              className="w-full resize-none overflow-hidden bg-transparent font-display text-3xl font-bold leading-tight tracking-tight outline-none placeholder:text-faint md:text-4xl"
            />
            <Textarea
              rows={2}
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              placeholder="One-sentence summary shown on the blog list and in search results…"
              aria-label="Excerpt"
              className="min-h-0 resize-none border-0 px-0 font-serif text-lg text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0"
            />

            <div className="border-t border-border pt-2">
              <TiptapEditor
                initialContent={initialContent}
                onChange={(json, html) => { setContentJson(json); setContentHtml(html); }}
                toolbarClassName="top-14"
              />
            </div>
            <p className="text-xs text-stone">
              {words.toLocaleString('en-US')} words · about {Math.max(1, Math.ceil(words / 225))} min read
            </p>
          </div>

          {tab === 'seo' && (
            <div className="space-y-5">
              <Panel className="p-5">
                <p className="mb-3 text-[11px] font-medium uppercase tracking-wide text-stone">
                  Search result preview
                </p>
                <p className="truncate text-xs text-stone">
                  {SITE_HOST} › blog › {slug || 'your-slug'}
                </p>
                <p className="mt-1 truncate text-lg text-brand">
                  {metaTitle || title || 'Post title'}
                </p>
                <p className="mt-1 line-clamp-2 text-sm text-slate">
                  {metaDescription || excerpt || 'Add a meta description so search engines show the summary you choose.'}
                </p>
              </Panel>

              <Panel className="space-y-5 p-5">
                <Field
                  label="Meta title"
                  htmlFor="meta-title"
                  hint={<Counter value={metaTitle.length} max={META_TITLE_MAX} />}
                >
                  <Input
                    id="meta-title"
                    value={metaTitle}
                    onChange={(e) => setMetaTitle(e.target.value)}
                    maxLength={META_TITLE_MAX}
                    placeholder={title || 'Defaults to the post title'}
                  />
                </Field>
                <Field
                  label="Meta description"
                  htmlFor="meta-description"
                  hint={<Counter value={metaDescription.length} max={META_DESCRIPTION_MAX} />}
                >
                  <Textarea
                    id="meta-description"
                    value={metaDescription}
                    onChange={(e) => setMetaDescription(e.target.value)}
                    maxLength={META_DESCRIPTION_MAX}
                    rows={3}
                    placeholder="Defaults to the excerpt"
                  />
                </Field>
                <Field label="Focus keyword" htmlFor="focus-keyword">
                  <Input id="focus-keyword" value={focusKeyword} onChange={(e) => setFocusKeyword(e.target.value)} />
                </Field>
                <Field
                  label="Canonical URL"
                  htmlFor="canonical-url"
                  hint="Leave empty unless this article was first published elsewhere."
                >
                  <Input
                    id="canonical-url"
                    type="url"
                    value={canonicalUrl}
                    onChange={(e) => setCanonicalUrl(e.target.value)}
                    placeholder="https://…"
                  />
                </Field>
                <Field label="Social sharing image" hint="Shown when the post is shared. Defaults to the featured image.">
                  <ImageField value={ogImage} onChange={setOgImage} label="social image" compact />
                </Field>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Robots" htmlFor="robots">
                    <Select id="robots" value={robots} onChange={(e) => setRobots(e.target.value)}>
                      <option>index,follow</option>
                      <option>noindex,follow</option>
                      <option>index,nofollow</option>
                      <option>noindex,nofollow</option>
                    </Select>
                  </Field>
                  <Field label="Schema type" htmlFor="schema-type">
                    <Select id="schema-type" value={schemaType} onChange={(e) => setSchemaType(e.target.value)}>
                      <option>Article</option>
                      <option>BlogPosting</option>
                      <option>NewsArticle</option>
                      <option>TechArticle</option>
                    </Select>
                  </Field>
                </div>
              </Panel>
            </div>
          )}

          {tab === 'faqs' && (
            <Panel className="space-y-4 p-5">
              <p className="text-sm text-stone">
                Questions and answers shown on the post and sent to search engines as FAQ data.
              </p>
              {faqs.map((f, i) => (
                <div key={i} className="rounded-md border border-border p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                      FAQ #{i + 1}
                    </p>
                    <button
                      type="button"
                      onClick={() => setFaqs(faqs.filter((_, ix) => ix !== i))}
                      aria-label={`Remove FAQ ${i + 1}`}
                      className="rounded p-1 text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <Input
                    className="mt-3"
                    placeholder="Question"
                    aria-label={`Question ${i + 1}`}
                    value={f.question}
                    onChange={(e) => {
                      const next = [...faqs]; next[i] = { ...f, question: e.target.value }; setFaqs(next);
                    }}
                  />
                  <Textarea
                    className="mt-2"
                    placeholder="Answer"
                    aria-label={`Answer ${i + 1}`}
                    rows={3}
                    value={f.answer}
                    onChange={(e) => {
                      const next = [...faqs]; next[i] = { ...f, answer: e.target.value }; setFaqs(next);
                    }}
                  />
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setFaqs([...faqs, { question: '', answer: '' }])}
              >
                <Plus className="h-4 w-4" /> Add FAQ
              </Button>
            </Panel>
          )}
        </div>

        {/* SIDEBAR */}
        <aside className="space-y-5">
          <SidePanel title="Publish">
            <Field label="Status" htmlFor="post-status">
              <Select
                id="post-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PostStatus)}
              >
                <option value="draft">Draft</option>
                <option value="scheduled">Scheduled</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </Select>
            </Field>
            <Field
              label="Publish date"
              htmlFor="publish-date"
              hint={publishedAt ? 'Shown in your local time.' : 'Set automatically when you publish.'}
            >
              <Input
                id="publish-date"
                type="datetime-local"
                value={publishedAt}
                onChange={(e) => { setPublishedAt(e.target.value); setPublishedAtTouched(true); }}
              />
            </Field>
            <Field label="Slug" htmlFor="post-slug" hint={`/blog/${slug || 'your-slug'}`}>
              <Input
                id="post-slug"
                className="font-mono text-xs"
                value={slug}
                onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }}
              />
            </Field>
            {isLive && slug !== (post.slug ?? slug) && (
              <p className="text-xs text-amber-700">
                Changing the slug of a live post breaks existing links to it.
              </p>
            )}
            <Field label="Author" htmlFor="post-author">
              <Select id="post-author" value={authorId} onChange={(e) => setAuthorId(e.target.value)}>
                <option value="">— Select author —</option>
                {authors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </Field>
            <Field label="Category" htmlFor="post-category">
              <Select id="post-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">— Uncategorized —</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </SidePanel>

          <SidePanel title="Featured image">
            <ImageField value={featuredImage} onChange={setFeaturedImage} label="featured image" />
          </SidePanel>

          <SidePanel title="Tags">
            <TagPicker tags={tags} value={tagIds} onChange={setTagIds} />
          </SidePanel>
        </aside>
      </div>
    </div>
  );
}

function SidePanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Panel className="p-4">
      <h2 className="mb-3 text-sm font-semibold text-ink">{title}</h2>
      <div className="space-y-4">{children}</div>
    </Panel>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label htmlFor={htmlFor}>{label}</Label>
      <div className="mt-1.5">{children}</div>
      {hint && <div className="mt-1 text-xs text-stone">{hint}</div>}
    </div>
  );
}

function Counter({ value, max }: { value: number; max: number }) {
  return (
    <span className={cn(value >= max && 'text-amber-700')}>
      {value}/{max}
    </span>
  );
}

/** Image slot with upload, pick-from-library and remove. `compact` shows a URL field instead of a large preview. */
function ImageField({
  value,
  onChange,
  label,
  compact = false,
}: {
  value: string;
  onChange: (url: string) => void;
  label: string;
  compact?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    const res = await uploadImage(file);
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
    if (res.error !== undefined) setError(res.error);
    else onChange(res.row.url);
  };

  return (
    <div className="space-y-2">
      {compact ? (
        <Input
          type="url"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://…"
          aria-label={`URL of the ${label}`}
        />
      ) : (
        value && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="" className="aspect-video w-full rounded-md border border-mist object-cover" />
        )
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => onFile(e.target.files?.[0])}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
          {uploading ? 'Uploading…' : value ? 'Replace' : 'Upload'}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)} disabled={uploading}>
          <Images className="h-4 w-4" /> Library
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
            Remove
          </Button>
        )}
      </div>

      {error && <Alert onDismiss={() => setError(null)}>{error}</Alert>}

      <MediaPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onSelect={onChange}
        title={`Choose a ${label}`}
      />
    </div>
  );
}
