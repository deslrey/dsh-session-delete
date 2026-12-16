/**
 * The two glyphs the plugin draws: the row's trash can and the dialog's close
 * cross. They are inline SVG so the plugin needs no UI package from the host.
 */
import * as React from 'react'

/**
 * Draw the row's destructive glyph.
 * @returns a 14px trash-can icon.
 */
export function TrashIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M2.9 4.3h10.2M6.2 4.3V3.1a1 1 0 0 1 1-1h1.6a1 1 0 0 1 1 1v1.2M4.7 4.3l.6 8.5a1.2 1.2 0 0 0 1.2 1.1h3a1.2 1.2 0 0 0 1.2-1.1l.6-8.5M6.7 6.9v4.3M9.3 6.9v4.3"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Draw the dialog's close glyph.
 * @returns a 14px cross icon.
 */
export function CloseIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" width={14} height={14} aria-hidden="true">
      <path
        d="M3.6 3.6l8.8 8.8M12.4 3.6l-8.8 8.8"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinecap="round"
      />
    </svg>
  )
}
