/** Styles partagés des liens de navigation (barre, menu compte, menu mobile, admin). */

export const navPillClasses = ({ isActive }: { isActive: boolean }) =>
  [
    "inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
    isActive
      ? "bg-brand-100 text-brand-700"
      : "text-ink-muted hover:text-ink hover:bg-gray-100",
  ].join(" ");

export const navRowClasses = ({ isActive }: { isActive: boolean }) =>
  [
    "flex items-center gap-3 w-full px-3 py-2.5 rounded-xl text-sm font-medium transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500",
    isActive
      ? "bg-brand-100 text-brand-700"
      : "text-ink-muted hover:text-ink hover:bg-gray-100",
  ].join(" ");
