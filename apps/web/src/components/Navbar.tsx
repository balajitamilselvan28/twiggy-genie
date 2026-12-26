'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Sparkles, Package, User, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/lib/auth';

export function Navbar() {
  const pathname = usePathname();
  const { user, logout } = useAuth();

  const linkClass = (path: string) =>
    `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition ${
      pathname === path
        ? 'bg-orange-50 text-orange-700'
        : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2 font-bold text-stone-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-sm">
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="text-base tracking-tight">Twiggy Genie</span>
          <span className="hidden rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-600 sm:inline-flex items-center gap-1">
            <ShieldCheck className="h-3 w-3 text-emerald-600" /> MCP
          </span>
        </Link>

        <nav className="flex items-center gap-1">
          <Link href="/" className={linkClass('/')}>
            <Sparkles className="h-4 w-4" />
            <span className="hidden sm:inline">Genie</span>
          </Link>
          <Link href="/orders" className={linkClass('/orders')}>
            <Package className="h-4 w-4" />
            <span className="hidden sm:inline">Orders</span>
          </Link>
          <Link href="/profile" className={linkClass('/profile')}>
            <User className="h-4 w-4" />
            <span className="hidden sm:inline">Profile</span>
          </Link>

          {user ? (
            <div className="ml-2 flex items-center gap-2 border-l border-stone-200 pl-3">
              <div className="hidden text-right leading-tight md:block">
                <div className="text-xs font-semibold text-stone-800">{user.name}</div>
                <div className="text-[11px] text-stone-500">
                  {user.profile.city} · {user.profile.diet}
                  {user.profile.allergens.length > 0 ? ` · no ${user.profile.allergens.join(', ')}` : ''}
                </div>
              </div>
              <button
                onClick={logout}
                title="Log out"
                className="rounded-lg p-1.5 text-stone-500 transition hover:bg-stone-100 hover:text-stone-800"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="ml-2 rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-orange-700"
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
