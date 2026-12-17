import type { Metadata } from 'next';
import './globals.css';
import { HubShell } from '../components/HubShell';

export const metadata: Metadata = {
  title: 'AdhocX Hub — Shared Trip & Driver Detail Console',
  description: 'Unified detail hub for AdhocX Admin, Ops, Corporate, and Fleet portals.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var t = localStorage.getItem('adhocx_theme');
                var isDark = t === 'dark';
                if (isDark) {
                  document.documentElement.setAttribute('data-theme', 'dark');
                  document.documentElement.classList.add('dark');
                  document.documentElement.classList.remove('light');
                } else {
                  document.documentElement.setAttribute('data-theme', 'light');
                  document.documentElement.classList.add('light');
                  document.documentElement.classList.remove('dark');
                }
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body suppressHydrationWarning>
        <HubShell>{children}</HubShell>
      </body>
    </html>
  );
}
