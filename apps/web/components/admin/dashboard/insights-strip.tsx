"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, Info, OctagonAlert, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import * as biApi from "@/lib/api/bi";
import type { AutomatedInsight } from "@/lib/api/bi";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

const SEVERITY_RANK: Record<AutomatedInsight["severity"], number> = { critical: 0, warning: 1, info: 2 };

const SEVERITY_STYLE: Record<AutomatedInsight["severity"], { icon: typeof Info; tone: string }> = {
  critical: { icon: OctagonAlert, tone: "bg-danger-soft text-danger-fg" },
  warning: { icon: AlertTriangle, tone: "bg-warning-soft text-warning-fg" },
  info: { icon: Info, tone: "bg-info-soft text-info-fg" },
};

const SHOWN = 3;

/** The BI engine's top rule-based insights, most severe first — a pointer into BI rather than a copy of it. Renders
 * nothing when there's nothing to say, so a quiet store doesn't get an empty box. */
export function InsightsStrip({ enabled = true }: { enabled?: boolean }) {
  const { data } = useQuery({ queryKey: ["bi-ai-insights"], queryFn: biApi.getAutomatedInsights, enabled, staleTime: 5 * 60_000 });

  const insights = [...(data?.insights ?? [])].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  if (insights.length === 0) return null;

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-line-subtle px-5 py-4 sm:px-6">
        <h2 className="ui-heading flex items-center gap-2">
          <Sparkles size={17} className="text-fg-muted" />
          <UiText>Insights</UiText>
        </h2>
        <Link
          href="/admin/analytics/overview?view=insights"
          className="ui-hit flex shrink-0 items-center gap-1 text-sm font-medium text-fg-muted transition-colors duration-150 ease-smooth hover:text-fg"
        >
          <UiText>{insights.length > SHOWN ? `All ${insights.length}` : "Business Intelligence"}</UiText> <ArrowUpRight size={14} />
        </Link>
      </div>
      <ul className="grid grid-cols-1 gap-px bg-line-subtle md:grid-cols-3">
        {insights.slice(0, SHOWN).map((insight) => {
          const style = SEVERITY_STYLE[insight.severity];
          const Icon = style.icon;
          return (
            <li key={insight.id} className="flex gap-3 bg-surface px-5 py-4 sm:px-6">
              <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", style.tone)}>
                <Icon size={15} />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-fg"><UiText>{insight.title}</UiText></p>
                <p className="mt-0.5 line-clamp-2 text-xs text-fg-muted"><UiText>{insight.detail}</UiText></p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
