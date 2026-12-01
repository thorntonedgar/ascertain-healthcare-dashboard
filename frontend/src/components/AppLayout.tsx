import {
  Activity,
  BookOpen,
  Bot,
  LayoutDashboard,
  Menu,
  Moon,
  Network,
  Plus,
  Scale,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import { type FormEvent, Suspense, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { useTheme } from '../context/ThemeContext';
import { ExtraBadge } from './Extra';
import { RouteErrorBoundary } from './RouteErrorBoundary';
import { RouteFallback } from './RouteFallback';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Sheet, SheetContent, SheetTitle } from './ui/sheet';

const navGroups = [
  {
    heading: 'Take-home brief',
    extra: false,
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/patients', label: 'Patients', icon: Users, end: false },
    ],
  },
  {
    heading: 'Extras',
    extra: true,
    items: [
      { to: '/agents', label: 'Prior Auth Agent', icon: Bot, end: false },
      { to: '/compare', label: 'Model Arena', icon: Scale, end: false },
      { to: '/architecture', label: 'Architecture', icon: Network, end: false },
      { to: '/how-i-built-this', label: 'How I Built This', icon: BookOpen, end: false },
    ],
  },
];

export function AppLayout() {
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const navigate = useNavigate();
  const location = useLocation();

  const handleQuickSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickSearch.trim();
    navigate(trimmed ? `/patients?q=${encodeURIComponent(trimmed)}` : '/patients');
    setMobileOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-card)] lg:flex">
        <SidebarBody onNavigate={() => undefined} />
      </aside>

      {/* Mobile sidebar: shadcn Sheet handles focus trapping, Escape and the backdrop */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-60 gap-0 bg-[var(--surface-card)] p-0 lg:hidden">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarBody onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 px-4 backdrop-blur-sm sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="lg:hidden"
          >
            <Menu className="size-5" />
          </Button>

          <form onSubmit={handleQuickSearch} className="relative max-w-md flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              placeholder="Jump to patient by name, MRN, or email..."
              aria-label="Global patient search"
              className="h-9 bg-[var(--surface-canvas)] pl-9"
            />
          </form>

          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              size="icon-lg"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? <Sun /> : <Moon />}
            </Button>

            <Link
              to="/patients/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add Patient</span>
            </Link>
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {/* Page-level loading and errors stay inside the shell, so the sidebar and
              header never disappear while a page's code loads or if it fails. */}
          <RouteErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </RouteErrorBoundary>
        </main>
      </div>
    </div>
  );
}

function SidebarBody({ onNavigate }: { onNavigate: () => void }) {
  return (
    <>
      <div className="flex h-16 items-center border-b border-[var(--border-subtle)] px-5">
        <Link to="/" className="flex items-center gap-2.5" onClick={onNavigate}>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950">
            <Activity className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <span className="text-[15px] font-semibold tracking-[-0.02em]">Ascertain Health</span>
        </Link>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-4 overflow-y-auto p-3">
        {navGroups.map((group) => (
          <div key={group.heading} className="space-y-1">
            <div className="flex items-center gap-2 px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
              {group.heading}
              {group.extra && <ExtraBadge />}
            </div>
            {group.items.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-teal-50 text-teal-800 dark:bg-teal-500/15 dark:text-teal-300'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
                {label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="border-t border-[var(--border-subtle)] p-4">
        <div className="rounded-lg bg-[var(--surface-subtle)] px-3 py-2.5 text-xs text-[var(--ink-secondary)]">
          <div className="font-medium text-[var(--ink-primary)]">Items marked Extra</div>
          <div className="mt-0.5 text-[var(--ink-muted)]">go beyond the take-home brief.</div>
        </div>
      </div>
    </>
  );
}
