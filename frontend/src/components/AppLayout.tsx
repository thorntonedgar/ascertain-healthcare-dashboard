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
  X,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';

import { useTheme } from '../context/ThemeContext';
import { ExtraBadge } from './Extra';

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

  const handleQuickSearch = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = quickSearch.trim();
    navigate(trimmed ? `/patients?q=${encodeURIComponent(trimmed)}` : '/patients');
    setMobileOpen(false);
  };

  return (
    <div className="flex min-h-screen bg-[var(--surface-canvas)] text-[var(--ink-primary)]">
      {/* Mobile Sidebar Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px] lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-card)] transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-[var(--border-subtle)] px-5">
          <Link to="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950">
              <Activity className="h-4 w-4" strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.02em]">Ascertain Health</span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 space-y-4 p-3">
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
                  onClick={() => setMobileOpen(false)}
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
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 px-4 backdrop-blur-sm sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="rounded-lg p-2 text-[var(--ink-secondary)] hover:bg-[var(--surface-subtle)] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>

          <form onSubmit={handleQuickSearch} className="relative max-w-md flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              placeholder="Jump to patient by name, MRN, or email..."
              aria-label="Global patient search"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-canvas)] py-1.5 pr-3 pl-9 text-sm text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-teal-600 dark:focus:border-teal-400"
            />
          </form>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--ink-secondary)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink-primary)]"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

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
          <Outlet />
        </main>
      </div>
    </div>
  );
}
