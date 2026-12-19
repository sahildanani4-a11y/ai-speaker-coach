import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI Speaking & Knowledge Coach',
  description: 'Practice real-time speaking and get instant feedback on clarity, filler words, and subject accuracy with Gemini 3.8 Flash.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#050814] text-slate-100 antialiased selection:bg-indigo-500 selection:text-white">
        {children}
      </body>
    </html>
  );
}
