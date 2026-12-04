'use client'

import type { ReactNode } from 'react'

/** Bottom sheet. Thumb-reachable on a phone; nothing important sits up top. */
export function Sheet({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: string
  subtitle?: string
  onClose?: () => void
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end">
      {onClose ? (
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute inset-0 bg-black/55"
        />
      ) : (
        <div className="absolute inset-0 bg-black/55" aria-hidden="true" />
      )}
      <div
        /*
          Sheets are dark panels that can open over either surface, so they set
          their own text colour rather than inheriting. This said `text-cream`,
          a token that no longer exists after the palette change — so the class
          did nothing and every unstyled row inherited the table's dark ink,
          landing dark-on-dark.
        */
        className="sheet-up relative max-h-[82vh] overflow-y-auto rounded-t-2xl bg-[#101a14] px-4 pt-3 text-paper shadow-2xl"
        style={{ paddingBottom: 'calc(16px + var(--safe-b))' }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/25" />
        <div className="mb-1 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-white/70">{subtitle}</p>}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="-mt-1 rounded-lg px-2 py-1 text-sm font-bold text-white/70 active:bg-white/10"
            >
              Close
            </button>
          )}
        </div>
        <div className="py-2">{children}</div>
        {footer && <div className="sticky bottom-0 -mx-4 mt-2 bg-[#101a14] px-4 pt-2">{footer}</div>}
      </div>
    </div>
  )
}

export function BigButton({
  children,
  onClick,
  disabled,
  tone = 'gold',
}: {
  children: ReactNode
  onClick?: () => void
  disabled?: boolean
  tone?: 'gold' | 'plain' | 'rail' | 'danger'
}) {
  const tones = {
    // The primary action, in the game's box red.
    gold: 'bg-boxred text-paper shadow-[0_3px_12px_rgba(0,0,0,.35)]',
    // Inside sheets, which are dark.
    plain: 'bg-white/22 text-white ring-1 ring-inset ring-white/25',
    // On the wooden rail, where a translucent white wash just reads as brown.
    // A pale outline on dark wood has contrast without competing with the cards.
    rail: 'bg-black/30 text-paper ring-1 ring-inset ring-white/35',
    danger: 'bg-boxred-dim text-white',
  }
  /*
   * A disabled button gets its own quiet surface rather than a faded version of
   * the live one. Fading the box red to 40% over dark wood produced dark red on
   * dark brown, and "Waiting for 1 more…" was unreadable — the state most in
   * need of explaining was the hardest to read.
   */
  const off = 'bg-black/35 text-paper/55 ring-1 ring-inset ring-white/15'

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full rounded-xl px-4 py-3 text-sm font-extrabold transition active:scale-[.98] ${
        disabled ? off : tones[tone]
      }`}
    >
      {children}
    </button>
  )
}

export function Row({
  label,
  hint,
  onClick,
  disabled,
}: {
  label: string
  hint?: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="mb-2 flex w-full items-center justify-between gap-3 rounded-xl bg-white/8 px-3 py-3 text-left active:bg-white/14 disabled:opacity-35"
    >
      <span className="text-sm font-bold">{label}</span>
      {hint && <span className="shrink-0 text-xs text-white/60">{hint}</span>}
    </button>
  )
}
