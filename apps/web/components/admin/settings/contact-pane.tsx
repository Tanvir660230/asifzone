"use client";

import { Controller } from "react-hook-form";

import { Input } from "@/components/ui/input";

import { Label } from "@/components/ui/label";

import { Switch } from "@/components/ui/switch";

import { WhatsAppQuickConfig } from "@/components/admin/settings/settings-helpers";

import type { SettingsPaneContext } from "@/components/admin/settings/settings-context";
import { UiText } from "@/components/ui/ui-text";

/** Settings › Contact — sections of the page's one form; each section saves on its own (the page's sectionFooter). */
export function ContactPane({ ctx }: { ctx: SettingsPaneContext }) {
  const { register, control, errors, sectionFooter, callEnabled, liveChatEnabled } = ctx;
  return (
    <>
      <section id="settings-section-contact" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Contact details</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Shown in the storefront footer, contact page, and Direct Call button.</UiText></p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="contactEmail">Contact email</Label>
            <Input id="contactEmail" type="email" {...register("contactEmail")} />
            {errors.contactEmail && <p className="ui-field-error">{errors.contactEmail.message}</p>}
          </div>
          <div>
            <Label htmlFor="contactPhone">Contact phone</Label>
            <Input id="contactPhone" {...register("contactPhone")} />
          </div>
        </div>
        {sectionFooter("contact")}
      </section>

      <section id="settings-section-contactOptions" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Floating contact widget</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Choose which quick-contact channels appear in the storefront&rsquo;s floating button.</UiText></p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="ui-setting-row">
            <p className="text-sm font-semibold text-fg"><UiText>WhatsApp</UiText></p>
            <WhatsAppQuickConfig />
            <div className="mt-4 grid grid-cols-1 gap-4 border-t border-line-subtle pt-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="whatsappLabel">Button label</Label>
                <Input id="whatsappLabel" placeholder="WhatsApp" {...register("whatsappLabel")} />
              </div>
              <div>
                <Label htmlFor="whatsappMessage">Prefilled message</Label>
                <Input id="whatsappMessage" placeholder="Hi! I have a question about…" {...register("whatsappMessage")} />
              </div>
            </div>
          </div>

          <div className="ui-setting-row" data-enabled={callEnabled ? "true" : undefined}>
            <div className="ui-setting-row-head">
              <div>
                <p className="text-sm font-semibold text-fg"><UiText>Direct Call</UiText></p>
                <p className="ui-field-hint"><UiText>Uses the contact phone number set above.</UiText></p>
              </div>
              <Controller
                control={control}
                name="callEnabled"
                render={({ field }) => (
                  <Switch
                    ref={field.ref}
                    aria-label="Enable Direct Call"
                    checked={Boolean(field.value)}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>
            <div className="mt-3 sm:max-w-xs">
              <Label htmlFor="callLabel">Button label</Label>
              <Input id="callLabel" placeholder="Call Us" disabled={!callEnabled} {...register("callLabel")} />
            </div>
          </div>

          <div className="ui-setting-row" data-enabled={liveChatEnabled ? "true" : undefined}>
            <div className="ui-setting-row-head">
              <div>
                <p className="text-sm font-semibold text-fg"><UiText>Live Chat (Tawk.to)</UiText></p>
                <p className="ui-field-hint"><UiText>Powered by Tawk.to — free to sign up at tawk.to.</UiText></p>
              </div>
              <Controller
                control={control}
                name="liveChatEnabled"
                render={({ field }) => (
                  <Switch
                    ref={field.ref}
                    aria-label="Enable Live Chat"
                    checked={Boolean(field.value)}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Label htmlFor="liveChatLabel">Button label</Label>
                <Input id="liveChatLabel" placeholder="Live Chat" disabled={!liveChatEnabled} {...register("liveChatLabel")} />
              </div>
              <div>
                <Label htmlFor="tawkPropertyId">Tawk.to property ID</Label>
                <Input id="tawkPropertyId" disabled={!liveChatEnabled} {...register("tawkPropertyId")} />
              </div>
              <div>
                <Label htmlFor="tawkWidgetId">Tawk.to widget ID</Label>
                <Input id="tawkWidgetId" disabled={!liveChatEnabled} {...register("tawkWidgetId")} />
              </div>
            </div>
          </div>
        </div>
        {sectionFooter("contactOptions")}
      </section>

      <section id="settings-section-identity" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Business identity &amp; address</UiText></h2>
            <p className="ui-settings-card-desc">
              <UiText>Registered business details shown in the footer, terms pages, and search-engine schema. Leave blank to hide.</UiText>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="legalName">Legal business name</Label>
            <Input id="legalName" {...register("legalName")} />
          </div>
          <div>
            <Label htmlFor="legalJurisdiction">Governing law (country or region)</Label>
            <Input id="legalJurisdiction" placeholder="e.g. Bangladesh" {...register("legalJurisdiction")} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="addressLine">Street address</Label>
            <Input id="addressLine" {...register("addressLine")} />
          </div>
          <div>
            <Label htmlFor="addressCity">City</Label>
            <Input id="addressCity" {...register("addressCity")} />
          </div>
          <div>
            <Label htmlFor="addressRegion">Region / division</Label>
            <Input id="addressRegion" {...register("addressRegion")} />
          </div>
          <div>
            <Label htmlFor="addressPostalCode">Postal code</Label>
            <Input id="addressPostalCode" {...register("addressPostalCode")} />
          </div>
          <div>
            <Label htmlFor="addressCountry">Country code</Label>
            <Input id="addressCountry" placeholder="e.g. BD" maxLength={2} {...register("addressCountry")} />
            {errors.addressCountry && <p className="ui-field-error">{errors.addressCountry.message}</p>}
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="supportHours">Support hours</Label>
            <Input id="supportHours" placeholder="e.g. Sat–Thu, 10am–8pm" {...register("supportHours")} />
          </div>
        </div>
        {sectionFooter("identity")}
      </section>
    </>
  );
}
