import Image from 'next/image';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { getHeaderCategories } from '@/lib/blog-nav';

export async function SiteHeader() {
  const categories = await getHeaderCategories();

  return (
    <header className="border-b border-mist bg-paper">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between px-7 py-3.5">
        <div className="flex items-center gap-7">
          <a href="https://www.revuesuite.com/" className="flex items-center text-ink no-underline">
            <Image
              src="/Artboard_5-welcome-140.png"
              alt="Revue"
              width={140}
              height={40}
              className="h-7 w-auto"
              priority
            />
          </a>
          <nav className="hidden items-center gap-5 text-[13px] text-slate md:flex">
            {categories.map((c) => (
              <Link key={c.slug} href={`/blog?category=${c.slug}`} className="hover:text-ink">
                {c.name}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2.5">
          <Link href="/blog" className="btn-mock-light hidden sm:inline-flex">
            <Search className="mr-1 h-3.5 w-3.5" aria-hidden />
            Search
          </Link>
          <a href="https://revuesuite.com/join-beta.html" className="btn-mock-dark">
            Join the beta
          </a>
        </div>
      </div>
    </header>
  );
}
