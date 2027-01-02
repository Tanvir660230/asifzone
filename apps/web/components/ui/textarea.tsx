"use client";

import { type TextareaHTMLAttributes, forwardRef } from "react";
import { useUiWords } from "@/components/ui/ui-text";
import { cn } from "@/lib/utils";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, placeholder, ...props }, ref) => {
    const t = useUiWords();
    return <textarea ref={ref} className={cn("ui-control h-auto py-2 leading-relaxed", className)} placeholder={placeholder === undefined ? undefined : t(placeholder)} {...props} />;
  },
);
Textarea.displayName = "Textarea";
