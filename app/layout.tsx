import type { Metadata } from 'next';
import { Nunito, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

const nunito = Nunito({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800', '900'],
  variable: '--font-display',
  display: 'swap',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Articulate — Daily Speaking Practice',
  description:
    'Build confident speaking habits with bite-sized daily prompts, streaks, XP, instant pause coaching, and interactive transcripts.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      style={{ '--font-sans': 'var(--font-display)' } as React.CSSProperties}
      className={`${nunito.variable} ${ibmPlexMono.variable}`}
    >
      <body className="min-h-screen bg-duo-bg font-sans text-duo-ink antialiased selection:bg-duo-blue/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
