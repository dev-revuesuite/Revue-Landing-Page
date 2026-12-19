import Image from 'next/image';
import Link from 'next/link';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { createAnonClient } from '@/lib/supabase/server';
import { buildMetadata, articleJsonLd, faqJsonLd, breadcrumbJsonLd } from '@/lib/seo';
import { absoluteUrl, featuredImageAlt, formatDate } from '@/lib/utils';
import { ReadingProgress } from '@/components/site/reading-progress';
import { ShareButtons } from '@/components/site/share-buttons';
import { TableOfContents } from '@/components/site/toc';
import { InlineCTA, NewsletterCTA } from '@/components/site/cta';

// One day. Saving a post in the CMS and the automation both revalidate its page straight away,
// so this only limits how often crawlers can make the page query Supabase again.
export const revalidate = 86400;

// Only the columns this page renders. `content_json` (the editor's copy of the body) is left
// out on purpose: it doubles the size of every response and the public page never uses it.
// Keep this as one string literal: Supabase works out the row type from it.
const POST_COLUMNS =
  'id,title,slug,excerpt,content_html,featured_image,published_at,updated_at,author_id,category_id,meta_title,meta_description,focus_keyword,canonical_url,og_image,robots,schema_type,faqs,reading_time';

// ---------- Static params (ISR) ----------
// Nothing is pre-built at deploy time: each article is rendered on its first visit and then
// served from cache, refreshed at most every `revalidate` seconds or when a save revalidates it.
export async function generateStaticParams() {
  return [];
}

/**
 * One query per request, shared by generateMetadata and the page.
 * Uses the cookie-free client on purpose: reading cookies here would make the page
 * dynamic and switch caching off for every visitor.
 */
const getPublishedPost = cache(async (slug: string) => {
  const supabase = createAnonClient();
  const { data } = await supabase
    .from('posts').select(POST_COLUMNS).eq('slug', slug).eq('status', 'published').maybeSingle();
  return data;
});

// ---------- Metadata ----------
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) return {};

  return buildMetadata({
    title: post.meta_title || post.title,
    description: post.meta_description || post.excerpt || undefined,
    path: `/blog/${post.slug}`,
    image: post.og_image || post.featured_image,
    type: 'article',
    publishedTime: post.published_at,
    canonical: post.canonical_url,
    robots: post.robots,
    keywords: post.focus_keyword,
  });
}

// ---------- Page ----------
export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) notFound();

  const supabase = createAnonClient();

  const [{ data: author }, { data: category }, { data: tags }, { data: related }] = await Promise.all([
    post.author_id ? supabase.from('authors').select('name,slug,avatar_url,bio').eq('id', post.author_id).single() : Promise.resolve({ data: null }),
    post.category_id ? supabase.from('categories').select('name,slug').eq('id', post.category_id).single() : Promise.resolve({ data: null }),
    supabase
      .from('post_tags')
      .select('tags(name,slug)')
      .eq('post_id', post.id),
    // Related: same category, exclude current
    supabase
      .from('posts')
      .select('id,title,slug,excerpt,featured_image,published_at,reading_time')
      .eq('status', 'published')
      .eq('category_id', post.category_id)
      .neq('id', post.id)
      .order('published_at', { ascending: false })
      .limit(3),
  ]);

  const url = absoluteUrl(`/blog/${post.slug}`);
  const faqs = Array.isArray(post.faqs) ? post.faqs : [];

  return (
    <>
      <ReadingProgress />

      {/* JSON-LD */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd(post, author, category)) }}
      />
      {faqs.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd(faqs)) }}
        />
      )}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            breadcrumbJsonLd([
              { name: 'Home', url: absoluteUrl('/') },
              { name: 'Blog', url: absoluteUrl('/blog') },
              ...(category ? [{ name: category.name, url: absoluteUrl(`/blog?category=${category.slug}`) }] : []),
              { name: post.title, url },
            ])
          ),
        }}
      />

      {/* Article header */}
      <article>
        <header className="container max-w-3xl pt-16 md:pt-24">
          <div className="text-sm">
            <Link href="/blog" className="text-muted-foreground hover:text-ink">← The Journal</Link>
            {category && (
              <>
                <span className="mx-2 text-muted-foreground">/</span>
                <Link
                  href={`/blog?category=${category.slug}`}
                  className="font-mono text-xs uppercase tracking-[0.18em] text-brand hover:underline"
                >
                  {category.name}
                </Link>
              </>
            )}
          </div>

          <h1 className="mt-6 font-display text-4xl font-bold leading-[1.1] tracking-tight md:text-6xl">
            {post.title}
          </h1>

          {post.excerpt && (
            <p className="mt-6 font-serif text-xl leading-relaxed text-muted-foreground md:text-2xl">
              {post.excerpt}
            </p>
          )}

          <div className="mt-10 flex flex-wrap items-center gap-4 border-y border-border py-4">
            {author && (
              <Link href={`/blog/author/${author.slug}`} className="flex items-center gap-3">
                {author.avatar_url && (
                  <Image
                    src={author.avatar_url}
                    alt={author.name}
                    width={36}
                    height={36}
                    className="rounded-full bg-mist"
                  />
                )}
                <div>
                  <p className="text-sm font-medium text-ink">{author.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {post.published_at && formatDate(post.published_at)} · {post.reading_time} min read
                  </p>
                </div>
              </Link>
            )}
            <div className="ml-auto">
              <ShareButtons url={url} title={post.title} />
            </div>
          </div>
        </header>

        {/* Featured image */}
        {post.featured_image && (
          <div className="container my-12 max-w-5xl">
            <div className="relative aspect-[16/9] overflow-hidden rounded-md bg-mist">
              <Image
                src={post.featured_image}
                alt={featuredImageAlt(post.title, post.excerpt)}
                fill
                priority
                sizes="(min-width: 1024px) 80vw, 100vw"
                className="object-cover"
              />
            </div>
          </div>
        )}

        {/* Body with TOC sidebar */}
        <div className="container max-w-6xl">
          <div className="grid gap-16 lg:grid-cols-[1fr_220px]">
            <div id="article-content" className="prose-article max-w-2xl mx-auto lg:mx-0">
              <div dangerouslySetInnerHTML={{ __html: post.content_html || '' }} />

              {/* Inline CTA halfway through is nice, but at the end works too */}
              <InlineCTA />

              {/* FAQs */}
              {faqs.length > 0 && (
                <section className="mt-16">
                  <h2>Frequently asked questions</h2>
                  <div className="not-prose space-y-4">
                    {faqs.map((f: any, i: number) => (
                      <details key={i} className="rounded-lg border border-border p-4 open:bg-mist/30">
                        <summary className="cursor-pointer font-semibold text-ink">{f.question}</summary>
                        <p className="mt-3 text-muted-foreground">{f.answer}</p>
                      </details>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <aside className="hidden lg:block">
              <TableOfContents />
            </aside>
          </div>
        </div>

        {/* Tags */}
        {tags && tags.length > 0 && (
          <div className="container max-w-3xl mt-16">
            <div className="flex flex-wrap gap-2">
              {tags.map((t: any) => (
                <Link
                  key={t.tags.slug}
                  href={`/blog/tag/${t.tags.slug}`}
                  className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:bg-mist"
                >
                  #{t.tags.name}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Author bio */}
        {author && (
          <section className="container max-w-3xl mt-16 rounded-2xl border border-border bg-mist/30 p-8">
            <div className="flex items-start gap-4">
              {author.avatar_url && (
                <Image
                  src={author.avatar_url}
                  alt={author.name}
                  width={64}
                  height={64}
                  className="rounded-full bg-paper"
                />
              )}
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">Written by</p>
                <h3 className="mt-1 font-display text-xl font-bold">{author.name}</h3>
                {author.bio && <p className="mt-2 text-sm text-muted-foreground">{author.bio}</p>}
                <p className="mt-2 text-sm text-muted-foreground">
                  Revue is the company behind this journal.{' '}
                  <a href="https://www.revuesuite.com/" className="text-ink underline underline-offset-2 hover:no-underline">
                    See Revue
                  </a>
                  .
                </p>
              </div>
            </div>
          </section>
        )}
      </article>

      {/* Related */}
      {related && related.length > 0 && (
        <section className="container mt-32 border-t border-border pt-16">
          <h2 className="font-display text-2xl font-bold tracking-tight">Continue reading</h2>
          <div className="mt-10 grid gap-10 md:grid-cols-3">
            {related.map((r) => (
              <Link key={r.id} href={`/blog/${r.slug}`} className="group">
                {r.featured_image && (
                  <div className="relative aspect-[4/3] overflow-hidden rounded-md bg-mist">
                    <Image
                      src={r.featured_image}
                      alt={featuredImageAlt(r.title, r.excerpt)}
                      fill
                      sizes="(min-width: 768px) 33vw, 100vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </div>
                )}
                <h3 className="mt-4 font-display text-lg font-bold leading-snug group-hover:underline underline-offset-4">
                  {r.title}
                </h3>
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{r.excerpt}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <NewsletterCTA />
    </>
  );
}
