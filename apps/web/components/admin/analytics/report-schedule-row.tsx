"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { REPORT_LIST_KEY, type ReportTime } from "@clothing-brand/shared";
import { currentViewQuery, useSavedViews } from "@/components/admin/filters/view-bar";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api-client";
import { listReportSchedules, setReportSchedule } from "@/lib/api/metrics";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const KEY = ["metrics", "report-schedules"] as const;
const TIMES: Record<ReportTime, string> = { day: "Every morning", week: "Every Saturday morning", month: "The morning of the 1st" };

/** "Send it to me" on Reports › Custom (docs/OWN_REPORTS.md). Only a saved report with its own period can be sent. */
export function ReportScheduleRow({ search, hasPeriod }: { search: string; hasPeriod: boolean }) {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const { views, ready } = useSavedViews(REPORT_LIST_KEY);
  const query = currentViewQuery(search);
  const saved = views.find((v) => currentViewQuery(v.query) === query);
  const schedules = useQuery({ queryKey: KEY, queryFn: listReportSchedules, staleTime: 5 * 60_000 });
  const every = schedules.data?.items.find((s) => s.viewId === saved?.id)?.every ?? null;

  const change = useMutation({
    mutationFn: (next: ReportTime | null) => setReportSchedule(saved!.id, next),
    onSuccess: (data, next) => {
      queryClient.setQueryData(KEY, data);
      toast.success(next ? t("{report} comes to your bell: {when}").replace("{when}", t(TIMES[next]).toLowerCase()).replace("{report}", () => saved?.label ?? "") : "Stopped");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  if (!ready || schedules.isLoading || schedules.isError) return null;
  const why = !hasPeriod ? "Choose a period such as Yesterday, then save the report, to get it by itself." : !saved ? "Save the report to get it by itself in the morning." : null;
  return (
    <div className="border-t border-line-subtle pt-4" data-testid="report-schedule">
      <div className="space-y-1.5 sm:max-w-xs">
        <Label htmlFor="report-schedule">Send it to me</Label>
        <Select id="report-schedule" value={every ?? ""} disabled={Boolean(why) || change.isPending} aria-describedby="report-schedule-hint" onChange={(e) => change.mutate((e.target.value || null) as ReportTime | null)}>
          <option value="">{t("Don't send")}</option>
          {(Object.keys(TIMES) as ReportTime[]).map((time) => <option key={time} value={time}>{t(TIMES[time])}</option>)}
        </Select>
      </div>
      <p id="report-schedule-hint" className="ui-field-hint"><UiText>{why ?? "Around 9:30, in your bell, and on your phone if it gets call alerts. Only you get it."}</UiText></p>
    </div>
  );
}
