import type { ButtonHTMLAttributes, ReactNode } from "react";
import { buttonClasses, type ButtonSize, type ButtonVariant } from "./button.styles";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  /** Affiche un spinner, désactive le bouton et annonce l'état aux lecteurs d'écran */
  loading?: boolean;
  /** Icône placée avant le libellé */
  icon?: ReactNode;
}

/**
 * Bouton du Design System. `type="button"` par défaut pour éviter
 * les soumissions de formulaire accidentelles.
 */
const Button = ({
  variant,
  size,
  fullWidth,
  loading = false,
  icon,
  disabled,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) => (
  <button
    type={type}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    className={buttonClasses({ variant, size, fullWidth, className })}
    {...rest}
  >
    {loading ? (
      <span className="loading loading-spinner loading-xs" aria-hidden="true" />
    ) : (
      icon
    )}
    {children}
  </button>
);

export default Button;
