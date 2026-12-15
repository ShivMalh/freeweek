'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { supabase, supabaseConfigured } from '../lib/supabase';

// undefined = still checking, null = signed out, object = signed in
export function useSession() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    if (!supabase) {
      setSession(null);
      return undefined;
    }
    supabase.auth.getSession().then(({ data }) => setSession(data.session ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);
  return session;
}

const icons = {
  today: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  ),
  week: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  ),
  add: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  ),
  you: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </svg>
  ),
};

const NAV = [
  { href: '/today', label: 'Today', icon: icons.today },
  { href: '/week', label: 'Week', icon: icons.week },
  { href: '/inputs', label: 'Add', icon: icons.add },
  { href: '/settings', label: 'You', icon: icons.you },
];

export function SetupNeeded() {
  return (
    <div className="center-screen">
      <div className="card setup-needed">
        <h2>Almost there</h2>
        <p>
          FreeWeek can&apos;t find its Supabase keys. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to your environment variables (in Vercel: Settings → Environment
          Variables), then redeploy.
        </p>
      </div>
    </div>
  );
}

export default function AppShell({ title, eyebrow, action, children }) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (session === null && supabaseConfigured) router.replace('/');
  }, [session, router]);

  if (!supabaseConfigured) return <SetupNeeded />;
  if (!session) {
    return (
      <div className="center-screen">
        <div className="spinner" aria-label="Loading" />
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1>{title}</h1>
        </div>
        {action}
      </header>
      <main className="content">{typeof children === 'function' ? children(session) : children}</main>
      <nav className="tabbar" aria-label="Main">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={pathname === n.href ? 'active' : ''}>
            {n.icon}
            <span>{n.label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
