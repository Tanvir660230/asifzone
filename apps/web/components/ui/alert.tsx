import { type ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { AlertTriangle, CheckCircle2, Info, XCircle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ErrorPanelMark } from "@/components/ui/error-panel-mark";
import { UiText } from "@/components/ui/ui-text";

/** Inline, persistent message tied to a place on the page (form-level error, warning about a
 * setting, success after a long operation). For transient feedback use `toast`. */
export const alertVariants = cva("flex gap-3 rounded-xl border px-4 py-3 text-sm", {
  variants: {
    variant: {
      info: "border-info-line bg-info-soft text-info-fg",
      success: "border-success-line bg-success-soft text-success-fg",
      warning: "border-warning-line bg-warning-soft text-warning-fg",
      danger: "border-danger-line bg-danger-soft text-danger-fg",
      neutral: "border-line bg-surface-muted text-ink-700",
    },
  },
  defaultVariants: { variant: "info" },
});

const ICONS: Record<NonNullable<VariantProps<typeof alertVariants>["variant"]>, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
  neutral: Info,
};

interface AlertProps extends VariantProps<typeof alertVariants> {
  title?: ReactNode;
  children?: ReactNode;
  /** Trailing action (e.g. a "Retry" button). */
  action?: ReactNode;
  /** It says a part of the page couldn't load, with its own Retry: the admin's page-wide notice then doesn't repeat it. */
  loadFailed?: boolean;
  /** Set false to hide the leading icon. */
  icon?: boolean;
  className?: string;
}

export function Alert({ variant, title, children, action, loadFailed, icon = true, className }: AlertProps) {
  const Icon = ICONS[variant ?? "info"];
  return (
    <div role={variant === "danger" || variant === "warning" ? "alert" : "status"} className={cn(alertVariants({ variant }), className)}>
      {loadFailed && <ErrorPanelMark />}
      {icon && <Icon size={18} className="mt-px shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium"><UiText>{title}</UiText></p>}
        {children && <div className={cn(title && "mt-0.5", "text-ink-700")}><UiText>{children}</UiText></div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}
