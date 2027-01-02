"use client";

import { Badge } from "@/components/ui/badge";
import { Controller } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { IntegrationsHint } from "@/components/admin/settings/settings-helpers";
import type { SettingsPaneContext } from "@/components/admin/settings/settings-context";
import { UiText } from "@/components/ui/ui-text";

/** Settings › Payments — sections of the page's one form; each section saves on its own (the page's sectionFooter). */
export function PaymentsPane({ ctx }: { ctx: SettingsPaneContext }) {
  const { register, control, errors, gateways, sectionFooter, taxEnabled, codEnabled, onlinePaymentEnabled, epsPaymentEnabled, isLastPaymentMethodEnabled, currencyCode } = ctx;
  return (
    <>
      <section id="settings-section-payments" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Payment methods at checkout</UiText></h2>
            <p className="ui-settings-card-desc">
              <UiText>Toggle Cash on Delivery or online payment anytime — at least one method must remain active.</UiText>
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="ui-setting-row" data-enabled={codEnabled ? "true" : undefined}>
            <div className="ui-setting-row-head">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-fg"><UiText>Cash on Delivery</UiText></p>
                  <Badge variant={codEnabled ? "success" : "neutral"}><UiText>{codEnabled ? "Active" : "Off"}</UiText></Badge>
                </div>
                <p className="ui-field-hint"><UiText>Customers pay in cash when the parcel arrives.</UiText></p>
              </div>
              <Controller
                control={control}
                name="codEnabled"
                render={({ field }) => (
                  <Switch
                    ref={field.ref}
                    aria-label="Cash on Delivery"
                    checked={Boolean(field.value)}
                    onChange={field.onChange}
                    disabled={Boolean(codEnabled && isLastPaymentMethodEnabled)}
                  />
                )}
              />
            </div>
          </div>

          <div className="ui-setting-row" data-enabled={onlinePaymentEnabled ? "true" : undefined}>
            <div className="ui-setting-row-head">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-fg"><UiText>Online Payment (SSLCommerz)</UiText></p>
                  <Badge variant={onlinePaymentEnabled ? "success" : gateways.loaded && !gateways.payments.SSLCOMMERZ ? "warning" : "neutral"}>
                    <UiText>{onlinePaymentEnabled ? "Active" : gateways.loaded && !gateways.payments.SSLCOMMERZ ? "Not connected" : "Off"}</UiText>
                  </Badge>
                </div>
                <p className="ui-field-hint"><UiText>bKash, Nagad &amp; Card via SSLCommerz.</UiText></p>
                {gateways.loaded && !gateways.payments.SSLCOMMERZ && <IntegrationsHint />}
              </div>
              <Controller
                control={control}
                name="onlinePaymentEnabled"
                render={({ field }) => (
                  <Switch
                    ref={field.ref}
                    aria-label="Online Payment (SSLCommerz)"
                    checked={Boolean(field.value)}
                    onChange={field.onChange}
                    disabled={Boolean((onlinePaymentEnabled && isLastPaymentMethodEnabled) || (!onlinePaymentEnabled && !gateways.payments.SSLCOMMERZ))}
                  />
                )}
              />
            </div>
          </div>

          <div className="ui-setting-row" data-enabled={epsPaymentEnabled ? "true" : undefined}>
            <div className="ui-setting-row-head">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-fg"><UiText>Online Payment (EPS-PG)</UiText></p>
                  <Badge variant={epsPaymentEnabled ? "success" : gateways.loaded && !gateways.payments.EPS_PG ? "warning" : "neutral"}>
                    <UiText>{epsPaymentEnabled ? "Active" : gateways.loaded && !gateways.payments.EPS_PG ? "Not connected" : "Off"}</UiText>
                  </Badge>
                </div>
                <p className="ui-field-hint"><UiText>bKash, Nagad &amp; Card via EPS.</UiText></p>
                {gateways.loaded && !gateways.payments.EPS_PG && <IntegrationsHint />}
              </div>
              <Controller
                control={control}
                name="epsPaymentEnabled"
                render={({ field }) => (
                  <Switch
                    ref={field.ref}
                    aria-label="Online Payment (EPS-PG)"
                    checked={Boolean(field.value)}
                    onChange={field.onChange}
                    disabled={Boolean((epsPaymentEnabled && isLastPaymentMethodEnabled) || (!epsPaymentEnabled && !gateways.payments.EPS_PG))}
                  />
                )}
              />
            </div>
          </div>

          {!codEnabled && !onlinePaymentEnabled && !epsPaymentEnabled && (
            <p className="ui-field-error"><UiText>At least one payment method must stay enabled.</UiText></p>
          )}
        </div>
        {sectionFooter("payments")}
      </section>

      <section id="settings-section-tax" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Tax &amp; VAT</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Applied live at checkout by the central tax engine.</UiText></p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="ui-setting-row" data-enabled={taxEnabled ? "true" : undefined}>
            <div className="ui-setting-row-head">
              <div>
                <p className="text-sm font-semibold text-fg"><UiText>Enable tax on new products by default</UiText></p>
                <p className="ui-field-hint"><UiText>Applies the default VAT rate below unless a product overrides it.</UiText></p>
              </div>
              <Controller
                control={control}
                name="taxEnabled"
                render={({ field }) => (
                  <Switch
                    ref={field.ref}
                    aria-label="Enable tax on new products by default"
                    checked={Boolean(field.value)}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>

            <div className="mt-4 grid grid-cols-1 items-end gap-4 border-t border-line-subtle pt-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="defaultTaxRate">Default tax rate (%)</Label>
                <Input
                  id="defaultTaxRate"
                  type="number"
                  step="0.01"
                  disabled={!taxEnabled}
                  {...register("defaultTaxRate", { valueAsNumber: true })}
                />
                {errors.defaultTaxRate && <p className="ui-field-error">{errors.defaultTaxRate.message}</p>}
              </div>

              {/* D10: stored on the central tax config (TaxSetting), applied by the tax engine — shipping is VAT-inclusive. */}
              <div className="ui-card flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-sm text-fg"><UiText>Shipping fee includes VAT</UiText></span>
                <Controller
                  control={control}
                  name="shippingTaxable"
                  render={({ field }) => (
                    <Switch
                      ref={field.ref}
                      aria-label="Shipping fee includes VAT"
                      checked={Boolean(field.value)}
                      onChange={field.onChange}
                      disabled={!taxEnabled}
                    />
                  )}
                />
              </div>
            </div>
          </div>
        </div>
        {sectionFooter("tax")}
      </section>

      <section id="settings-section-rewards" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Customer rewards</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Loyalty points earned automatically on completed orders.</UiText></p>
          </div>
        </div>

        <div className="sm:max-w-sm">
          <Label htmlFor="rewardPointsPerCurrency">Reward points per 1 {currencyCode} spent</Label>
          <Input
            id="rewardPointsPerCurrency"
            type="number"
            step="0.0001"
            placeholder="0 disables rewards"
            {...register("rewardPointsPerCurrency", { valueAsNumber: true })}
          />
          <p className="ui-field-hint"><UiText>Set to 0 to turn off customer reward points.</UiText></p>
          {errors.rewardPointsPerCurrency && <p className="ui-field-error">{errors.rewardPointsPerCurrency.message}</p>}
        </div>
        {sectionFooter("rewards")}
      </section>
    </>
  );
}
