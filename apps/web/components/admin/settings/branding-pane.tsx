"use client";

import * as settingsApi from "@/lib/api/settings";
import { ImageUploadField } from "@/components/admin/image-upload-field";

import { Input } from "@/components/ui/input";

import { Label } from "@/components/ui/label";

import { Textarea } from "@/components/ui/textarea";

import type { SettingsPaneContext } from "@/components/admin/settings/settings-context";
import { UiText } from "@/components/ui/ui-text";

/** Settings › Branding — sections of the page's one form; each section saves on its own (the page's sectionFooter). */
export function BrandingPane({ ctx }: { ctx: SettingsPaneContext }) {
  const { register, errors, setValue, sectionFooter, logoUrl, logoOnDarkUrl, faviconUrl, ogImageUrl, currencyCode } = ctx;
  return (
    <>
      <section id="settings-section-store" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Store information</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Name, currency, tagline, and logos shown across the storefront.</UiText></p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="storeName">Store name</Label>
            <Input id="storeName" {...register("storeName")} />
            {errors.storeName && <p className="ui-field-error">{errors.storeName.message}</p>}
          </div>
          <div>
            <Label htmlFor="currency">Currency code</Label>
            <Input id="currency" placeholder={currencyCode} {...register("currency")} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="tagline">Tagline</Label>
            <Input id="tagline" placeholder="Considered clothing, made to last" {...register("tagline")} />
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 border-t border-line-subtle pt-5 sm:grid-cols-3">
          <div>
            <input type="hidden" {...register("logoUrl")} />
            <ImageUploadField
              label="Logo (light backgrounds)"
              hint="Shown in the header and light sections. Transparent PNG works best."
              value={logoUrl}
              upload={settingsApi.uploadLogo}
              onChange={(url) => setValue("logoUrl", url, { shouldValidate: true, shouldDirty: true })}
              frame="logo"
              uploadLabel="Upload logo"
            />
          </div>
          <div>
            <input type="hidden" {...register("logoOnDarkUrl")} />
            <ImageUploadField
              label="Logo (dark backgrounds)"
              hint="Light-colored version for dark sections. Falls back to the light logo if empty."
              value={logoOnDarkUrl}
              upload={settingsApi.uploadLogo}
              onChange={(url) => setValue("logoOnDarkUrl", url, { shouldValidate: true, shouldDirty: true })}
              frame="logo-dark"
              uploadLabel="Upload logo"
            />
          </div>
          <div>
            <input type="hidden" {...register("faviconUrl")} />
            <ImageUploadField
              label="Favicon"
              hint="Small icon shown in the browser tab. Square images work best."
              value={faviconUrl}
              upload={settingsApi.uploadFavicon}
              onChange={(url) => setValue("faviconUrl", url, { shouldValidate: true, shouldDirty: true })}
              frame="logo"
              uploadLabel="Upload favicon"
            />
          </div>
        </div>
        {sectionFooter("store")}
      </section>

      <section id="settings-section-seo" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Search engines (SEO)</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Helps Google and social previews display your store accurately.</UiText></p>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <Label htmlFor="googleSiteVerification">Google Search Console verification code</Label>
            <Input id="googleSiteVerification" placeholder="abc123XYZ..." {...register("googleSiteVerification")} />
            <p className="ui-field-hint">
              <UiText>From Search Console&rsquo;s HTML tag method — paste just the{" "}
              <code className="rounded bg-surface-muted px-1 py-0.5 text-fg">content=&quot;...&quot;</code> value, not the full tag.</UiText>
            </p>
          </div>
          <div>
            <Label htmlFor="seoTitle">Homepage title</Label>
            <Input id="seoTitle" maxLength={70} {...register("seoTitle")} />
            <p className="ui-field-hint"><UiText>Title shown in search results. Empty uses the store name.</UiText></p>
            {errors.seoTitle && <p className="ui-field-error">{errors.seoTitle.message}</p>}
          </div>
          <div>
            <Label htmlFor="seoDescription">Homepage description</Label>
            <Textarea id="seoDescription" rows={2} maxLength={300} {...register("seoDescription")} />
            <p className="ui-field-hint"><UiText>Short summary under the title in search results. Empty uses the tagline.</UiText></p>
            {errors.seoDescription && <p className="ui-field-error">{errors.seoDescription.message}</p>}
          </div>
          <div className="sm:max-w-md">
            <input type="hidden" {...register("ogImageUrl")} />
            <ImageUploadField
              label="Social sharing image"
              spec="shareImage"
              hint="Pages with their own image (products, categories) use theirs. Empty uses the logo."
              value={ogImageUrl}
              upload={settingsApi.uploadSocialImage}
              onChange={(url) => setValue("ogImageUrl", url, { shouldValidate: true, shouldDirty: true })}
              uploadLabel="Upload image"
            />
          </div>
        </div>
        {sectionFooter("seo")}
      </section>

      <section id="settings-section-newsletter" className="ui-settings-card">
        <div className="ui-settings-card-head">
          <div>
            <h2 className="ui-settings-card-title"><UiText>Newsletter</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Copy shown in the footer email sign-up block.</UiText></p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4">
          <div>
            <Label htmlFor="newsletterHeading">Heading</Label>
            <Input id="newsletterHeading" maxLength={80} {...register("newsletterHeading")} />
            <p className="ui-field-hint"><UiText>Empty uses &quot;Get in Touch&quot;.</UiText></p>
          </div>
          <div>
            <Label htmlFor="newsletterText">Supporting line</Label>
            <Input id="newsletterText" maxLength={300} {...register("newsletterText")} />
            <p className="ui-field-hint"><UiText>Empty uses &quot;New arrivals, offers and news — no spam, unsubscribe any time.&quot;</UiText></p>
          </div>
        </div>
        {sectionFooter("newsletter")}
      </section>
    </>
  );
}
