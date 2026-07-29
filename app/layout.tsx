import type {Metadata} from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Cloud 9: Countdown to I/O 2026',
  description: 'An interactive WebGL countdown experience for Google I/O 2026.',
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="en">
      <body suppressHydrationWarning className="antialiased">
        {children}
      </body>
    </html>
  );
}
