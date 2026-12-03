"use client";

import { useState } from "react";
import { Headset, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useSoftphone } from "./softphone-provider";

/** Call now: work the queue back to back in the browser — each order opens and is called after a short countdown. */
export function StartCallingButton() {
  const softphone = useSoftphone();
  const [checking, setChecking] = useState(false);
  if (!softphone) return null;
  if (softphone.dialer.active) {
    return (
      <Button variant="outline" className="min-h-[44px]" onClick={softphone.dialer.stop}>
        <Square size={14} aria-hidden="true" /> Stop calling
      </Button>
    );
  }
  return (
    <Button
      variant="outline"
      className="min-h-[44px]"
      loading={checking}
      data-testid="start-calling"
      onClick={() => {
        setChecking(true);
        softphone
          .resolveLine()
          .then((line) => {
            if (line.configured) softphone.dialer.start();
            else toast.info("Set up IP Call BD in Settings › Integrations to call from the browser.");
          })
          .catch(() => toast.error("Couldn't check the phone line"))
          .finally(() => setChecking(false));
      }}
    >
      {!checking && <Headset size={16} aria-hidden="true" />} Start calling
    </Button>
  );
}
