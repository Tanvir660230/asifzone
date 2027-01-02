"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Controller } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { ALERT_NUMBERS, ALERT_NUMBER_KEYS, readBillUnitsCheck, type BillUnitsCheck } from "@clothing-brand/shared";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SegmentedControl } from "@/components/ui/tabs";
import { FEATURE_FLAGS, FEATURE_GROUPS, OWNER_SWITCHABLE_FLAGS, isFeatureEnabled } from "@/lib/admin/features";
import type { SettingsPaneContext } from "@/components/admin/settings/settings-context";
import { useCapability } from "@/hooks/use-capability";
import { getAdminUsage } from "@/lib/api/admin-usage";
import { usageForFlag, usageLine } from "@/lib/admin/feature-usage";
import { formatStoreDate } from "@/lib/format";

const BILL_UNITS_HINT: Record<BillUnitsCheck, string> = {
  SEVERAL: "Asked when a purchase has more than one item or size. With a single number there is nothing to add up.",
  ALWAYS: "Asked on every purchase, even for one item.",
  OFF: "Shown but never required. When it is typed, it must still match.",
};

/** Settings › Operations — sections of the page's one form; each section saves on its own (the page's sectionFooter). */
export function OperationsPane({ ctx }: { ctx: SettingsPaneContext }) {
  const { register, control, errors, sectionFooter, currencyCode } = ctx;
  // How often each module was opened lately, so a switch is decided on what is really used (owner only).
  const canSeeUsage = useCapability("audit.view");
  const usage = useQuery({ queryKey: ["admin-usage", 30], queryFn: () => getAdminUsage(30), enabled: canSeeUsage, staleTime: 5 * 60_000 });
  return (
    <>
      <section id="settings-section-policy" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Store policy</h2>
            <p className="ui-settings-card-desc">
              Shown on product pages, Shipping &amp; Returns, FAQ, and search metadata. Blank fields make no promise.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Controller
            control={control}
            name="returnPolicyKind"
            render={({ field }) => {
              const kind = field.value === "EXCHANGE" ? "EXCHANGE" : "RETURN";
              return (
                <div className="sm:col-span-2">
                  <p className="ui-label">What you offer</p>
                  <SegmentedControl
                    aria-label="What you offer"
                    size="md"
                    value={kind}
                    onChange={(v) => field.onChange(v)}
                    options={[
                      { value: "RETURN", label: "Returns", testId: "policy-kind-return" },
                      { value: "EXCHANGE", label: "Exchange only", testId: "policy-kind-exchange" },
                    ]}
                  />
                  {/* The hint speaks for the choice made, not the other one. */}
                  <p className="ui-field-hint" data-testid="policy-kind-hint">
                    {kind === "EXCHANGE"
                      ? "The storefront and landing pages promise a size exchange (the customer pays the courier) and a free exchange for a defect, never a refund."
                      : "Customers can return or exchange within the window below; the storefront states it on product pages and in the FAQ."}
                  </p>
                </div>
              );
            }}
          />
          <div>
            <Label htmlFor="returnWindowDays">Return window (days)</Label>
            <Input id="returnWindowDays" type="number" min={1} step={1} placeholder="e.g. 7" {...register("returnWindowDays", { valueAsNumber: true })} />
            <p className="ui-field-hint">Blank: store states no return window.</p>
          </div>
          <div>
            <Label htmlFor="returnConditions">Return conditions</Label>
            <Input id="returnConditions" placeholder="e.g. Unused items in their original packaging" {...register("returnConditions")} />
            <p className="ui-field-hint">Read as “… can be returned or exchanged within N days of delivery.”</p>
          </div>
          <fieldset className="sm:col-span-2">
            <legend className="ui-label">Dispatch time</legend>
            <div className="flex items-center gap-2">
              <Input id="handlingDaysMin" aria-label="Dispatch time, from (business days)" className="w-20" type="number" min={1} step={1} placeholder="1" {...register("handlingDaysMin", { valueAsNumber: true })} />
              <span aria-hidden className="text-fg-muted">–</span>
              <Input id="handlingDaysMax" aria-label="Dispatch time, to (business days)" className="w-20" type="number" min={1} step={1} placeholder="2" {...register("handlingDaysMax", { valueAsNumber: true })} />
              <span className="text-sm text-fg-muted">business days</span>
            </div>
            {errors.handlingDaysMax && <p className="ui-field-error">{errors.handlingDaysMax.message}</p>}
          </fieldset>
        </div>
        <p className="ui-field-hint mt-4">
          “Cash on Delivery available” follows your Cash on Delivery switch under Checkout; delivery times follow your delivery zones.
        </p>
        {sectionFooter("policy")}
      </section>

      <section id="settings-section-exchanges" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Exchanges</h2>
            <p className="ui-settings-card-desc">
              How long after delivery staff can exchange an item from the order page. After that they must write a reason. The website does not show these.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="exchangeDaysCustomer">Customer wants another size or colour (days)</Label>
            <Input id="exchangeDaysCustomer" type="number" min={1} max={90} step={1} {...register("exchangeDaysCustomer", { valueAsNumber: true })} />
            {errors.exchangeDaysCustomer && <p className="ui-field-error">{errors.exchangeDaysCustomer.message}</p>}
          </div>
          <div>
            <Label htmlFor="exchangeDaysOurs">Wrong or faulty item (days)</Label>
            <Input id="exchangeDaysOurs" type="number" min={1} max={90} step={1} {...register("exchangeDaysOurs", { valueAsNumber: true })} />
            {errors.exchangeDaysOurs && <p className="ui-field-error">{errors.exchangeDaysOurs.message}</p>}
          </div>
        </div>
        {sectionFooter("exchanges")}
      </section>

      <section id="settings-section-productOrder" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Product order</h2>
            <p className="ui-settings-card-desc">The order categories and All products open in. Shoppers can still pick another.</p>
          </div>
        </div>
        <Controller
          control={control}
          name="defaultProductSort"
          render={({ field }) => {
            const value = field.value === "best_selling" ? "best_selling" : "newest";
            return (
              <div>
                <SegmentedControl
                  aria-label="Product order"
                  size="md"
                  value={value}
                  onChange={(v) => field.onChange(v)}
                  options={[
                    { value: "newest", label: "Newest first", testId: "product-order-newest" },
                    { value: "best_selling", label: "Best selling first", testId: "product-order-best" },
                  ]}
                />
                <p className="ui-field-hint">
                  {value === "best_selling"
                    ? "Most units ordered in the last 30 days come first, updated every 15 minutes. Products without orders follow, newest first."
                    : "The product added last comes first."}
                </p>
              </div>
            );
          }}
        />
        {sectionFooter("productOrder")}
      </section>

      <section id="settings-section-confirmation" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Confirmation calls</h2>
            <p className="ui-settings-card-desc">
              Follow-up cadence for unconfirmed orders. After the last unanswered call an order moves to Escalated calls for a manager to decide — or is cancelled by itself, if you turn that on below.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="confirmationMaxUnreached">Unanswered calls before giving up</Label>
            <Input id="confirmationMaxUnreached" type="number" min={1} max={10} step={1} {...register("confirmationMaxUnreached", { valueAsNumber: true })} />
            {errors.confirmationMaxUnreached && <p className="ui-field-error">{errors.confirmationMaxUnreached.message}</p>}
          </div>
          <div>
            <Label htmlFor="confirmationEscalateHours">Escalate unconfirmed order after (hours)</Label>
            <Input id="confirmationEscalateHours" type="number" min={12} max={336} step={1} {...register("confirmationEscalateHours", { valueAsNumber: true })} />
            {errors.confirmationEscalateHours && <p className="ui-field-error">{errors.confirmationEscalateHours.message}</p>}
          </div>
          <div>
            <Label htmlFor="confirmationRetryMinutes">Retry after 1st &amp; 2nd missed call (minutes)</Label>
            <Input id="confirmationRetryMinutes" type="number" min={15} max={720} step={5} {...register("confirmationRetryMinutes", { valueAsNumber: true })} />
            {errors.confirmationRetryMinutes && <p className="ui-field-error">{errors.confirmationRetryMinutes.message}</p>}
          </div>
          <div>
            <Label htmlFor="confirmationFreshMinutes">Call new orders first for (minutes)</Label>
            <Input id="confirmationFreshMinutes" type="number" min={0} max={720} step={5} aria-describedby="confirmationFreshMinutes-hint" {...register("confirmationFreshMinutes", { valueAsNumber: true })} />
            <p id="confirmationFreshMinutes-hint" className="ui-field-hint">Take next call gives a new order before all others. 0 turns this off.</p>
            {errors.confirmationFreshMinutes && <p className="ui-field-error">{errors.confirmationFreshMinutes.message}</p>}
          </div>
          <div>
            <Label htmlFor="confirmationLinkWaitMinutes">Wait for the SMS confirm link (minutes)</Label>
            <Input id="confirmationLinkWaitMinutes" type="number" min={0} max={720} step={5} aria-describedby="confirmationLinkWaitMinutes-hint" {...register("confirmationLinkWaitMinutes", { valueAsNumber: true })} />
            <p id="confirmationLinkWaitMinutes-hint" className="ui-field-hint">A new order stays in Call later this long, so the customer can confirm it first.</p>
            {errors.confirmationLinkWaitMinutes && <p className="ui-field-error">{errors.confirmationLinkWaitMinutes.message}</p>}
          </div>
          <div>
            <Label htmlFor="confirmationNextDayHour">Later retries: next day at (hour, store time)</Label>
            <Input id="confirmationNextDayHour" type="number" min={6} max={21} step={1} {...register("confirmationNextDayHour", { valueAsNumber: true })} />
            {errors.confirmationNextDayHour && <p className="ui-field-error">{errors.confirmationNextDayHour.message}</p>}
          </div>
        </div>
        <Controller
          control={control}
          name="confirmationCancelUnreached"
          render={({ field }) => (
            <div className="ui-setting-row mt-4" data-enabled={field.value ? "true" : undefined}>
              <div className="ui-setting-row-head">
                <div>
                  <p className="text-sm font-semibold text-fg">Cancel the order after the last unanswered call</p>
                  <p className="ui-field-hint">
                    Off: the order waits in Escalated calls for an owner or manager. On: it is cancelled by itself and its stock is
                    freed. An order with money already paid or a parcel booked is never cancelled this way.
                  </p>
                </div>
                <Switch ref={field.ref} aria-label="Cancel the order after the last unanswered call" checked={Boolean(field.value)} onChange={field.onChange} />
              </div>
            </div>
          )}
        />
        {sectionFooter("confirmation")}
      </section>

      <section id="settings-section-dispatch" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Dispatch &amp; courier follow-up</h2>
            <p className="ui-settings-card-desc">
              Booking with Steadfast moves an order to Processing. Scanning the parcel out in Dispatch scan marks it Shipped and sends the SMS.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="parcelCheckDays">Ask the customer about a parcel after (days)</Label>
            <Input id="parcelCheckDays" type="number" min={1} max={14} step={1} aria-describedby="parcelCheckDays-hint" {...register("parcelCheckDays", { valueAsNumber: true })} />
            <p id="parcelCheckDays-hint" className="ui-field-hint">Still with the courier by then: it shows in Calls › Parcels.</p>
            {errors.parcelCheckDays && <p className="ui-field-error">{errors.parcelCheckDays.message}</p>}
          </div>
          <div>
            <Label htmlFor="stuckInTransitDays">Flag stuck in transit after (days)</Label>
            <Input id="stuckInTransitDays" type="number" min={2} max={30} step={1} {...register("stuckInTransitDays", { valueAsNumber: true })} />
            {errors.stuckInTransitDays && <p className="ui-field-error">{errors.stuckInTransitDays.message}</p>}
          </div>
          <div>
            <Label htmlFor="returnNotBackDays">Flag return overdue after (days)</Label>
            <Input id="returnNotBackDays" type="number" min={3} max={60} step={1} {...register("returnNotBackDays", { valueAsNumber: true })} />
            {errors.returnNotBackDays && <p className="ui-field-error">{errors.returnNotBackDays.message}</p>}
          </div>
        </div>
        <p className="ui-field-hint mt-3">
          A daily courier check surfaces these for human follow-up — it never alters orders, stock, or money automatically.
        </p>
        {sectionFooter("dispatch")}
      </section>

      <section id="settings-section-alerts" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Warnings</h2>
            <p className="ui-settings-card-desc">How long to wait before the admin points something out. Nothing here changes an order, stock or the books.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {ALERT_NUMBER_KEYS.map((key) => {
            const n = ALERT_NUMBERS[key];
            return (
              <div key={key}>
                <Label htmlFor={key}>{n.label} ({n.unit})</Label>
                <Input id={key} type="number" min={n.min} max={n.max} step={1} aria-describedby={`${key}-hint`} {...register(key, { valueAsNumber: true })} />
                <p id={`${key}-hint`} className="ui-field-hint">{n.hint}</p>
                {errors[key] && <p className="ui-field-error">{errors[key]?.message}</p>}
              </div>
            );
          })}
        </div>
        {sectionFooter("alerts")}
      </section>

      <section id="settings-section-buying" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Buying</h2>
            <p className="ui-settings-card-desc">
              A purchase can ask for the total units printed on the supplier&apos;s bill. The items must add up to it, so a wrong or missing size is caught before stock changes.
            </p>
          </div>
        </div>
        <Controller
          control={control}
          name="billUnitsCheck"
          render={({ field }) => {
            const value = readBillUnitsCheck(field.value);
            return (
              <div>
                <p className="ui-label" aria-hidden="true">Ask for the units on the bill</p>
                <SegmentedControl
                  aria-label="Ask for the units on the bill"
                  size="md"
                  className="max-sm:w-full"
                  value={value}
                  onChange={(v) => field.onChange(v)}
                  options={[
                    { value: "SEVERAL", label: "Several", testId: "bill-units-several" },
                    { value: "ALWAYS", label: "Always", testId: "bill-units-always" },
                    { value: "OFF", label: "Optional", testId: "bill-units-off" },
                  ]}
                />
                <p className="ui-field-hint">{BILL_UNITS_HINT[value]}</p>
              </div>
            );
          }}
        />
        {sectionFooter("buying")}
      </section>

      <section id="settings-section-courierFees" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Delivery zones &amp; courier return fees</h2>
            <p className="ui-settings-card-desc">Area delivery charges and estimated round-trip return fees for reporting.</p>
          </div>
        </div>

        <Link href="/admin/settings/delivery-zones" className="ui-setting-link-row mb-4">
          <div>
            <p className="font-medium text-fg">Delivery zones &amp; shipping fees</p>
            <p className="text-xs text-fg-muted">Set per-area delivery charges and free-delivery thresholds.</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent">
            Manage zones
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </Link>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="courierReturnFeeDhaka">Courier return fee — inside Dhaka ({currencyCode})</Label>
            <Input
              id="courierReturnFeeDhaka"
              type="number"
              step="0.01"
              {...register("courierReturnFeeDhaka", { valueAsNumber: true })}
            />
            {errors.courierReturnFeeDhaka && <p className="ui-field-error">{errors.courierReturnFeeDhaka.message}</p>}
          </div>
          <div>
            <Label htmlFor="courierReturnFeeOutsideDhaka">Courier return fee — outside Dhaka ({currencyCode})</Label>
            <Input
              id="courierReturnFeeOutsideDhaka"
              type="number"
              step="0.01"
              {...register("courierReturnFeeOutsideDhaka", { valueAsNumber: true })}
            />
            {errors.courierReturnFeeOutsideDhaka && <p className="ui-field-error">{errors.courierReturnFeeOutsideDhaka.message}</p>}
          </div>
        </div>
        <p className="ui-field-hint mt-3">
          Estimated round-trip cost when a booked order is cancelled or partially returned — used for the dashboard&rsquo;s cancellation-loss estimate.
        </p>
        {sectionFooter("courierFees")}
      </section>

      <section id="settings-section-production" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Production</h2>
            <p className="ui-settings-card-desc">
              For a store that makes its own products: materials, recipes and production runs under Stock &amp; buying.
            </p>
          </div>
        </div>
        <Controller
          control={control}
          name="productionEnabled"
          render={({ field }) => (
            <div className="ui-setting-row" data-enabled={field.value ? "true" : undefined}>
              <div className="ui-setting-row-head">
                <div>
                  <p className="text-sm font-semibold text-fg">We make our own products</p>
                  <p className="ui-field-hint">
                    Shows Production before there is anything in it. Turning it off only hides the menu: materials,
                    recipes and runs stay, and a store that already has them keeps seeing Production.
                  </p>
                </div>
                <Switch ref={field.ref} aria-label="We make our own products" checked={Boolean(field.value)} onChange={field.onChange} />
              </div>
            </div>
          )}
        />
        {sectionFooter("production")}
      </section>

      <section id="settings-section-features" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title">Admin features</h2>
            <p className="ui-settings-card-desc">
              Turn parts of the admin on or off for everyone. Off hides it from the menu and stops new changes. Nothing it made is deleted, and what the website already shows keeps working.
            </p>
          </div>
        </div>
        <Controller
          control={control}
          name="featureOverrides"
          render={({ field }) => {
            const value = (field.value ?? {}) as Record<string, boolean>;
            return (
              <div className="space-y-5">
                {usage.data?.countingSince && usage.data.countingSince > usage.data.since && (
                  <p className="ui-field-hint">Page opens are counted from {formatStoreDate(usage.data.countingSince)}, so the numbers are still filling in.</p>
                )}
                {FEATURE_GROUPS.map((group) => {
                  const flags = OWNER_SWITCHABLE_FLAGS.filter((flag) => FEATURE_FLAGS[flag].group === group);
                  if (!flags.length) return null;
                  return (
                    <div key={group} className="space-y-3">
                      <h3 className="ui-eyebrow">{group}</h3>
                      {flags.map((flag) => {
                        const on = value[flag] ?? isFeatureEnabled(flag);
                        return (
                          <div key={flag} className="ui-setting-row" data-enabled={on ? "true" : undefined} data-testid={`feature-${flag}`}>
                            <div className="ui-setting-row-head">
                              <div>
                                <p className="text-sm font-semibold text-fg">{FEATURE_FLAGS[flag].label}</p>
                                <p className="ui-field-hint">{FEATURE_FLAGS[flag].description}</p>
                                {usage.data && (
                                  <p className="ui-field-hint mt-1 tabular-nums" data-testid={`feature-usage-${flag}`}>
                                    {usageLine(usageForFlag(flag, usage.data.pages).opens, usage.data.days)}
                                  </p>
                                )}
                              </div>
                              <Switch aria-label={FEATURE_FLAGS[flag].label} checked={on} onChange={(checked) => field.onChange({ ...value, [flag]: checked })} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          }}
        />
        {sectionFooter("features")}
      </section>
    </>
  );
}
