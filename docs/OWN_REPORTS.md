# Own reports

**Reports › Custom**: choose up to 8 figures, a period and what to split them by, then save it for yourself or for the team. The figures and their
meaning are in [METRICS_REGISTRY.md](METRICS_REGISTRY.md).

**Send it to me**, on a saved report: every morning, every Saturday morning, or the morning of the 1st, around 9:30 store time.

- It comes to your bell, and as a notification on a phone or computer where you switched on call alerts. Only you see it.
- Without a split it lists each figure; with one, the first five rows. It links to the full report.
- Each person sets their own, up to 5 reports. A report a teammate shared works too, until they stop sharing or delete it.
- The report needs its own period, such as Yesterday. "The dates at the top" can't be sent.
- Nothing is sent to someone who was switched off or may no longer see reports.
- It is sent once a day even when the job has to run again.

Code: `packages/shared/src/report-query.ts` (how a saved report is read, used by the page and the server),
`apps/api/src/modules/metrics/report-schedules.service.ts`, `apps/api/src/jobs/report-schedules-cron.ts`,
`apps/web/components/admin/analytics/report-schedule-row.tsx`. Tables: `ReportSchedule`; `Notification.adminId` makes a bell row one person's own.
