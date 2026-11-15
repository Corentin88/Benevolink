import { useId } from "react";
import { Search } from "lucide-react";

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** Libellé accessible (masqué visuellement) */
  label: string;
  placeholder?: string;
  className?: string;
}

/** Champ de recherche du Design System, avec libellé associé. */
const SearchField = ({ value, onChange, label, placeholder, className = "" }: SearchFieldProps) => {
  const id = useId();
  return (
    <div className={`relative ${className}`}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-subtle pointer-events-none" aria-hidden="true" />
      <input
        id={id}
        type="search"
        value={value}
        placeholder={placeholder ?? label}
        onChange={(event) => onChange(event.target.value)}
        className="w-full h-10 bg-surface border border-line-strong rounded-xl pl-9 pr-3 text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 transition"
      />
    </div>
  );
};

export default SearchField;
