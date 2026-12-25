// Small, consistent 14px-16px inline SVG icons (zero external icon fonts or emojis).

interface IconProps {
  className?: string;
}

/** Lightning bolt brand mark for Tripwire. */
export function BoltIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M11.3 1.7a.75.75 0 0 1 .66.96l-1.5 5.09h4.79a.75.75 0 0 1 .6 1.2l-6.75 9a.75.75 0 0 1-1.32-.66l1.5-5.04H4.75a.75.75 0 0 1-.6-1.2l6.75-9a.75.75 0 0 1 .4-.35Z" />
    </svg>
  );
}

/** Privacy shield indicating local redaction is active. */
export function ShieldIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 2.5 4 5v4.6c0 3.7 2.55 6.85 6 7.9 3.45-1.05 6-4.2 6-7.9V5l-6-2.5Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 10 1.7 1.7L12.7 8.2" />
    </svg>
  );
}

/** Gear icon for the Settings popover. */
export function SettingsIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
      <circle cx="10" cy="10" r="2.75" />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M10 2.75v1.6m0 11.3v1.6m5.13-12.38-1.13 1.13m-8 8-1.13 1.13m12.38-5.13h-1.6m-11.3 0h-1.6m12.38 5.13-1.13-1.13m-8-8L4.87 4.87"
      />
    </svg>
  );
}

/** Question mark icon for the quick help guide. */
export function HelpIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={className}>
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M7.9 7.8a2.2 2.2 0 1 1 3.55 1.74c-.6.47-1.45.88-1.45 1.81v.35" />
      <circle cx="10" cy="14.2" r="0.65" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Magnifying glass icon for the endpoint search input. */
export function SearchIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" className={className}>
      <circle cx="9" cy="9" r="5.5" />
      <path strokeLinecap="round" d="m13.2 13.2 3.3 3.3" />
    </svg>
  );
}

/** Small chevron indicating an expandable drawer. */
export function ChevronIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true" className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m7.5 5 5 5-5 5" />
    </svg>
  );
}

/** Checkmark icon for pinned and copied states. */
export function CheckIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 10.5 3.5 3.5 7.5-8" />
    </svg>
  );
}

/** Clipboard copy icon for copying an AI prompt. */
export function CopyIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className={className}>
      <rect x="7" y="7" width="9" height="10" rx="1.75" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M13 7V4.75A1.75 1.75 0 0 0 11.25 3h-6.5A1.75 1.75 0 0 0 3 4.75v7.5C3 13.22 3.78 14 4.75 14H7" />
    </svg>
  );
}

/** Warning triangle for app errors and alerts. */
export function AlertIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 3.2 2.8 16h14.4L10 3.2Z" />
      <path strokeLinecap="round" d="M10 8.2v3.6" />
      <circle cx="10" cy="14" r="0.65" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Plus icon for adding a custom fault rule. */
export function PlusIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className={className}>
      <path strokeLinecap="round" d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}

/** Trash icon for deleting a fault rule. */
export function TrashIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 6h11M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6m-6 0 .6 9.2a1.25 1.25 0 0 0 1.25 1.15h4.3a1.25 1.25 0 0 0 1.25-1.15L14 6" />
    </svg>
  );
}

/** Refresh arrows for reconnecting the bridge. */
export function RefreshIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className={className}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.8 9.2A5.8 5.8 0 1 0 14 14.3" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M16 4.8v4.4h-4.4" />
    </svg>
  );
}

/** Sliders icon indicating custom fault overrides. */
export function SlidersIcon({ className = "h-3.5 w-3.5" }: IconProps) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true" className={className}>
      <path strokeLinecap="round" d="M4 6h12M4 10h12M4 14h12" />
      <circle cx="8" cy="6" r="1.5" fill="currentColor" />
      <circle cx="13" cy="10" r="1.5" fill="currentColor" />
      <circle cx="7" cy="14" r="1.5" fill="currentColor" />
    </svg>
  );
}
