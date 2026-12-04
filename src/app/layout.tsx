import type { Metadata, Viewport } from 'next'
import { Bricolage_Grotesque, Inter_Tight } from 'next/font/google'
import './globals.css'

/**
 * Two faces, two jobs.
 *
 * Bricolage Grotesque has enough character to carry the things you read once
 * and remember — the room code, a rent figure, the winner's name. Inter Tight
 * does the rest, because most of this interface is 10-12px labels crammed onto
 * a phone and it stays legible where a display face would not.
 *
 * next/font self-hosts both, so there is no external request and no layout shift.
 */
const display = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
})

const body = Inter_Tight({
  subsets: ['latin'],
  variable: '--font-body',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Deal Cards',
  description: 'A fast property-set card game for 2-5 players, built for phones.',
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // A game board should not zoom or pan when you tap quickly.
  maximumScale: 1,
  userScalable: false,
  // Matches the rail, which is what sits against the device chrome.
  themeColor: '#2E1A14',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body className="antialiased">{children}</body>
    </html>
  )
}
