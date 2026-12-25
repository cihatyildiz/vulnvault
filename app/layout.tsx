import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CalendarClock,
  FileText,
  LayoutDashboard,
  Search,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import './globals.css';

export const metadata: Metadata = {
  title: 'VulnVault',
  description: 'Local-first security assessment findings and report management',
};

/**
 * System font stack rather than `next/font/google`: this app must build and run with
 * no network access, and a webfont fetch at build time breaks that.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <div className="flex min-h-screen flex-col">
          <header className="border-b bg-card print:hidden">
            <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
              <Link href="/" className="flex items-center gap-2 font-semibold">
                <ShieldCheck className="size-5" />
                VulnVault
              </Link>
              {/* Labels collapse to icons on phones: three named links plus the brand
                  overflow a 375px viewport. The text stays in the accessibility tree. */}
              <nav className="flex items-center gap-1 text-sm">
                <Link
                  href="/"
                  title="Dashboard"
                  className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:px-3"
                >
                  <LayoutDashboard className="size-4" />
                  <span className="sr-only sm:not-sr-only">Dashboard</span>
                </Link>
                <Link
                  href="/search"
                  title="Search"
                  className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:px-3"
                >
                  <Search className="size-4" />
                  <span className="sr-only sm:not-sr-only">Search</span>
                </Link>
                <Link
                  href="/knowledge-base"
                  title="Knowledge Base"
                  className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:px-3"
                >
                  <FileText className="size-4" />
                  <span className="sr-only sm:not-sr-only">Knowledge Base</span>
                </Link>
                <Link
                  href="/retention"
                  title="Retention"
                  className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:px-3"
                >
                  <CalendarClock className="size-4" />
                  <span className="sr-only sm:not-sr-only">Retention</span>
                </Link>
                <Link
                  href="/settings"
                  title="Settings"
                  className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:bg-accent hover:text-foreground sm:px-3"
                >
                  <Settings className="size-4" />
                  <span className="sr-only sm:not-sr-only">Settings</span>
                </Link>
              </nav>
              {/* Reassurance, not information — dropped first when space is tight. */}
              <span className="ml-auto hidden text-xs text-muted-foreground lg:inline">
                Local install · no authentication
              </span>
            </div>
          </header>
          <main className="flex-1">{children}</main>
        </div>
      </body>
    </html>
  );
}
