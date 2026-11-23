'use client';

import { useEffect, useState, type ComponentType } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as Dialog from '@radix-ui/react-dialog';
import {
  LayoutDashboard, FileText, FolderTree, Tags, Image as ImageIcon, Settings, Plus, Menu, X,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { BrandMark } from '@/components/site/brand-mark';
import { SignOutButton } from '@/components/cms/sign-out-button';

type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  count?: number;
  section?: string;
  exact?: boolean;
};

type SidebarProps = {
  userName: string | null;
  userEmail: string | null;
  userRole: string | null;
  counts: { posts: number; categories: number; tags: number };
};

function Brand() {
  return (
    <div className="flex items-center gap-2">
      <BrandMark />
      <span className="text-sm font-medium">Revue CMS</span>
    </div>
  );
}

function SidebarBody({ userName, userEmail, userRole, counts }: SidebarProps) {
  const pathname = usePathname();

  const nav: NavItem[] = [
    { href: '/cms', label: 'Dashboard', icon: LayoutDashboard, exact: true, section: 'Workspace' },
    { href: '/cms/posts', label: 'Posts', icon: FileText, count: counts.posts },
    { href: '/cms/categories', label: 'Categories', icon: FolderTree, count: counts.categories },
    { href: '/cms/tags', label: 'Tags', icon: Tags, count: counts.tags },
    { href: '/cms/media', label: 'Media', icon: ImageIcon },
    { href: '/cms/settings', label: 'Settings', icon: Settings, section: 'Configure' },
  ];

  const isActive = (item: NavItem) => {
    if (item.exact) return pathname === item.href;
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  const initials = (userName || userEmail || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  let lastSection: string | undefined;

  return (
    <>
      <Link
        href="/cms/posts/new"
        className="mb-[18px] flex items-center justify-center gap-1.5 rounded-lg bg-ink px-3 py-2 text-[13px] font-medium text-white transition-colors hover:bg-ink/90"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden />
        New post
      </Link>

      <nav className="flex-1 overflow-y-auto" aria-label="CMS">
        {nav.map((item) => {
          const showSection = item.section && item.section !== lastSection;
          if (item.section) lastSection = item.section;
          const active = isActive(item);
          return (
            <div key={item.href}>
              {showSection && (
                <p className="px-2.5 pb-1.5 pt-3 text-[10px] font-medium uppercase tracking-[0.14em] text-faint">
                  {item.section}
                </p>
              )}
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'mb-px flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] text-slate transition-colors',
                  active ? 'bg-mist font-medium text-ink' : 'hover:bg-warm',
                )}
              >
                <item.icon className="h-4 w-4 shrink-0 opacity-70" aria-hidden />
                {item.label}
                {item.count != null && item.count > 0 && (
                  <span className="ml-auto rounded-full bg-warm px-1.5 text-[11px] text-stone">
                    {item.count.toLocaleString('en-US')}
                  </span>
                )}
              </Link>
            </div>
          );
        })}
      </nav>

      <div className="mt-3 flex items-center gap-2.5 rounded-lg border border-mist p-2.5">
        <span className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full bg-brand text-[11px] font-medium text-white">
          {initials}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium">{userName || userEmail}</p>
          {userRole && <p className="text-[10px] capitalize text-stone">{userRole}</p>}
        </div>
        <SignOutButton />
      </div>
    </>
  );
}

/** Desktop: fixed left rail. Mobile: top bar with a slide-in drawer. */
export function CmsSidebar(props: SidebarProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Close the drawer after navigating.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <>
      <header className="flex items-center justify-between border-b border-mist bg-paper px-4 py-2.5 md:hidden">
        <Brand />
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger
            className="rounded-md p-2 text-slate hover:bg-warm"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40 md:hidden" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 z-50 flex w-[260px] max-w-[85vw] flex-col bg-paper px-3.5 py-4 shadow-lg focus:outline-none md:hidden"
            >
              <div className="mb-4 flex items-center justify-between px-1">
                <Dialog.Title asChild>
                  <div>
                    <Brand />
                  </div>
                </Dialog.Title>
                <Dialog.Close
                  className="rounded-md p-1.5 text-stone hover:bg-warm hover:text-ink"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </Dialog.Close>
              </div>
              <SidebarBody {...props} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </header>

      <aside className="sticky top-0 hidden h-screen w-[220px] shrink-0 flex-col border-r border-mist bg-paper px-3.5 py-5 md:flex">
        <div className="px-2.5 pb-[18px] pt-1.5">
          <Brand />
        </div>
        <SidebarBody {...props} />
      </aside>
    </>
  );
}
