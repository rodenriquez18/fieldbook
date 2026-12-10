import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';

// Self-hosted at build by next/font (ADR 0004): browsers never contact Google.
export const plexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  variable: '--font-plex-sans',
});

export const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  display: 'swap',
  variable: '--font-plex-mono',
});
