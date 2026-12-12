import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

type AlertTone = "error" | "success" | "warning" | "info";

const tones: Record<AlertTone, string> = {
  error: "text-red-700 bg-red-50 border-red-200",
  success: "text-brand-700 bg-brand-50 border-brand-200",
  warning: "text-amber-800 bg-amber-50 border-amber-200",
  info: "text-sky-800 bg-sky-50 border-sky-200",
};

const icons: Record<AlertTone, ReactNode> = {
  error: <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />,
  success: <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />,
  warning: <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />,
  info: <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />,
};

interface AlertProps {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  className?: string;
}

/**
 * Message en ligne du Design System (erreur d'API, confirmation d'action, avertissement).
 * Erreur : role="alert" (annonce immédiate) ; autres tons : role="status".
 */
const Alert = ({ tone = "error", title, children, className = "" }: AlertProps) => (
  <div
    role={tone === "error" ? "alert" : "status"}
    className={`flex items-start gap-2 text-sm border rounded-xl p-3 ${tones[tone]} ${className}`}
  >
    {icons[tone]}
    <div className="min-w-0">
      {title && <p className="font-semibold">{title}</p>}
      {children}
    </div>
  </div>
);

export default Alert;
