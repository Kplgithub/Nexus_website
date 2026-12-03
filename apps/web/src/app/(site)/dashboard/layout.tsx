import type { Metadata } from 'next';
import { DashboardShell } from '@/components/dashboard/DashboardShell';

// Signed-in pages are never cached. With the site's ISR header (stale-while-revalidate for a
// year) the browser kept serving the page data of the previous deploy, which pointed at old
// script files and showed "Something went wrong" after every deploy.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My dashboard',
  robots: { index: false, follow: false },
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <DashboardShell>{children}</DashboardShell>;
}
