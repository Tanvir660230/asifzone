"use client";

import { useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Headset, Smartphone } from "lucide-react";
import { DropdownMenu } from "@/components/ui/dropdown-menu";
import { useSoftphone } from "./softphone-provider";
import { useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

interface CallLinkProps {
  phone: string;
  /** The customer's name, shown on the call card. */
  name?: string;
  /** The order this call is about: logged with the call, and its confirmation panel records no-answer / busy. */
  orderId?: string;
  className?: string;
  title?: string;
  "aria-label"?: string;
  children: ReactNode;
}

/**
 * A tap-to-call link. Without an IP Call BD line (or outside the admin) it is a plain `tel:` link, exactly as before.
 * With one, a click offers both ways: "Call in browser" through the line, or "Call from phone" (`tel:`).
 */
export function CallLink({ phone, name, orderId, className, title, children, ...rest }: CallLinkProps) {
  const t = useUiWords();
  const softphone = useSoftphone();
  const ref = useRef<HTMLAnchorElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const href = `tel:${phone}`;

  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!softphone || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    softphone
      .resolveLine()
      .then((line) => {
        if (line.configured) setMenuOpen(true);
        else window.location.href = href;
      })
      .catch(() => {
        window.location.href = href;
      });
  };

  return (
    <>
      <a ref={ref} href={href} onClick={onClick} className={className} title={title} aria-label={rest["aria-label"]} aria-haspopup={softphone ? "menu" : undefined}>
        {children}
      </a>
      {softphone && (
        <DropdownMenu
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          anchorRef={ref}
          align="start"
          label={fill(t("Call {name}"), { name: name ?? phone })}
          items={[
            { label: "Call in browser", icon: Headset, onClick: () => softphone.call(phone, { name, orderId }), disabled: softphone.busy },
            { label: "Call from phone", icon: Smartphone, onClick: () => (window.location.href = href) },
          ]}
        />
      )}
    </>
  );
}
