"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Controller } from "react-hook-form";
import { AlertTriangle, Check, ExternalLink, ImageIcon, Layers, LayoutTemplate, MonitorSmartphone, Ruler, Search, Share2, Sparkles } from "lucide-react";
import { boughtToOrder, isBlankAttributeValue, slugify, type Category, type SectionOverrideInput } from "@clothing-brand/shared";
import { TagInput } from "@/components/admin/tag-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Field, FieldError } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { ProgressRing } from "@/components/ui/progress-ring";
import { FormSection } from "@/components/ui/form-section";
import { VariantEditor } from "@/components/admin/variant-editor";
import { SizeGuideEditor } from "@/components/admin/size-guide-editor";
import { AttributeFields } from "@/components/admin/attribute-fields";
import { CareMaterialSection } from "@/components/admin/care-material-section";
import { SectionSettingsEditor, layerOf } from "@/components/admin/section-settings-editor";
import { FaqEditor, RelatedProductsEditor } from "@/components/admin/product-content-editors";
import { ImageUploader } from "@/components/admin/image-uploader";
import { AiGenerateButton } from "@/components/admin/ai-generate-button";
import { buildCategoryOptions } from "@/components/admin/product-form-state";
import { CourierNotePicker, inheritedCourierNoteIds } from "@/components/admin/courier-note-picker";
import { FreeDeliveryField } from "@/components/admin/free-delivery-field";
import { SoldOutField } from "@/components/admin/sold-out-field";
import { StockingField } from "@/components/admin/stock/stocking-field";
import { CostSheetField } from "@/components/admin/cost-sheet/cost-sheet-field";
import { KitPanel } from "@/components/admin/stock/kit-panel";
import * as aiApi from "@/lib/api/ai";
import { uploadEditorImage } from "@/lib/api/uploads";
import { storeCurrencyCode, stripHtml } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { WizardActions, WizardState } from "./types";
import { UiText, useUiWords } from "@/components/ui/ui-text";

// Tiptap is large and admin-only — loaded when the Basics step first renders, not with the page.
const RichTextEditor = dynamic(() => import("@/components/admin/rich-text-editor").then((m) => m.RichTextEditor), {
  ssr: false,
  loading: () => <div className="ui-skeleton h-40 rounded-lg" />,
});

/** Every step pane needs the shared form state; some add step-specific props on top. */
interface StepProps {
  state: WizardState;
}

/* ───────────────────────────────────────── Basics ───────────────────────────────────────── */

/** "Also show in": extra categories the product is listed under besides its home category — e.g. a unisex item that
 * lives in Men but should also appear when browsing Women. The home category is left out of the choices. */
function AlsoShowIn({ state, categories }: StepProps & { categories: Category[] }) {
  const { control, watch } = state.form;
  const homeId = watch("categoryId");
  const byId = new Map(categories.map((c) => [c.id, c]));
  // Full path ("Men › Panjabi"), so same-named subcategories under different parents stay distinguishable.
  const pathOf = (c: Category): string => {
    const parent = c.parentId ? byId.get(c.parentId) : undefined;
    return parent ? `${pathOf(parent)} › ${c.name}` : c.name;
  };
  const choices = buildCategoryOptions(categories).filter((c) => c.id !== homeId);
  return (
    <Controller
      control={control}
      name="additionalCategoryIds"
      render={({ field }) => {
        const selected = new Set((field.value ?? []).filter((id) => id !== homeId));
        const toggle = (id: string) => {
          const next = new Set(selected);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          field.onChange([...next]);
        };
        return (
          <fieldset>
            <legend className="text-sm font-medium text-fg"><UiText>Also show in</UiText></legend>
            <p className="mt-0.5 text-xs text-fg-muted">
              <UiText>Optional. List the product under more categories too — e.g. a unisex item in Men that should also appear in Women.</UiText>
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {choices.map((c) => {
                  const on = selected.has(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(c.id)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs transition-colors",
                        on ? "border-brass-500 bg-surface-muted text-fg" : "border-line text-fg-muted hover:border-line-strong",
                      )}
                    >
                      {on && <Check size={12} aria-hidden="true" />}
                      {pathOf(byId.get(c.id)!)}
                    </button>
                  );
                })}
            </div>
          </fieldset>
        );
      }}
    />
  );
}

export function BasicsStep({ state, categories }: StepProps & { categories: Category[] }) {
  const { form, selectedConfig, canUseAi, typeId, types } = state;
  const { register, control, watch, setValue, formState: { errors } } = form;
  const categoryOptions = buildCategoryOptions(categories);
  const productName = watch("name");
  const aiContext = { productName: productName || undefined, category: categories.find((c) => c.id === watch("categoryId"))?.name, brand: watch("brand") ?? undefined };

  return (
    <>
      <FormSection title="Product identity" description="The essentials every product needs.">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field htmlFor="name" label="Product name" required error={errors.name?.message}>
            <Input id="name" autoComplete="off" {...register("name")} />
          </Field>

          <Field htmlFor="categoryId" label="Category" required error={errors.categoryId?.message}>
            <Select id="categoryId" {...register("categoryId")}>
              <option value=""><UiText>Select a category…</UiText></option>
              {categoryOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  <UiText>{c.label}</UiText>
                </option>
              ))}
            </Select>
          </Field>

          <div className="sm:col-span-2">
            <AlsoShowIn state={state} categories={categories} />
          </div>

          <div className="sm:col-span-2">
            <Field htmlFor="typeId" label="Product type" required error={errors.typeId?.message} hint={selectedConfig?.description ?? undefined}>
              <Controller
                control={control}
                name="typeId"
                render={({ field }) => (
                  // Controlled on purpose: the options arrive after mount, and an uncontrolled select would keep the
                  // browser's "first option" instead of the product's saved type.
                  <Select id="typeId" ref={field.ref} value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value)} onBlur={field.onBlur}>
                    {types.length === 0 && <option value=""><UiText>Loading types…</UiText></option>}
                    {types
                      .filter((t) => t.isActive || t.typeId === typeId)
                      .map((t) => (
                        <option key={t.typeId} value={t.typeId}>
                          <UiText>{t.name}
                          {t.isActive ? "" : " (archived)"}</UiText>
                        </option>
                      ))}
                  </Select>
                )}
              />
            </Field>
            <TypeSummary state={state} />
            <TypeChangeImpact state={state} />
          </div>

          <Field htmlFor="brand" label="Brand" hint="Shown on the product page and used in brand reports.">
            <Input id="brand" placeholder="e.g. House label" {...register("brand")} />
          </Field>
        </div>
      </FormSection>

      <FormSection title="Merchandising" description="How the product is positioned and ordered in the store.">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field htmlFor="brandTier" label="Tier">
            <Select id="brandTier" {...register("brandTier")}>
              <option value="PREMIUM"><UiText>Premium</UiText></option>
              <option value="PLATINUM"><UiText>Platinum</UiText></option>
              <option value="LUXURY"><UiText>Luxury</UiText></option>
            </Select>
          </Field>
          <Field htmlFor="sortOrder" label="Sort order" hint="Lower numbers appear first within their category." error={errors.sortOrder?.message}>
            <Input id="sortOrder" type="number" inputMode="numeric" {...register("sortOrder", { valueAsNumber: true })} />
          </Field>
          <label className="ui-inset flex items-center gap-2.5 self-start px-3 py-2.5 text-sm text-fg sm:mt-6">
            <Checkbox {...register("isFeatured")} />
            <span>
              <UiText>Featured</UiText>
              <span className="block text-xs text-fg-muted"><UiText>Eligible for featured carousels</UiText></span>
            </span>
          </label>
        </div>
      </FormSection>

      <FormSection
        title="Search tags"
        description="Other words customers might search for this product — spellings, Bangla, nicknames. They aren't shown on the store; they only help search find it."
      >
        <Field htmlFor="tags" label="Tags" hint="Press Enter or comma after each tag. e.g. attar, ator, আতর, fragrance" error={errors.tags?.message}>
          <Controller control={control} name="tags" render={({ field }) => <TagInput id="tags" value={field.value ?? []} onChange={field.onChange} />} />
        </Field>
      </FormSection>

      <FormSection
        title="Product sticker"
        description="What the stock sticker prints (Orders › Product labels). Leave empty to print the product name."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field htmlFor="labelName" label="Sticker name" hint="The big name, e.g. Haven Jacket" error={errors.labelName?.message}>
            <Input id="labelName" maxLength={60} {...register("labelName")} />
          </Field>
          <Field htmlFor="labelTag" label="Sticker tag" hint="The dark tag under it, e.g. Sleeveless" error={errors.labelTag?.message}>
            <Input id="labelTag" maxLength={30} {...register("labelTag")} />
          </Field>
        </div>
      </FormSection>

      <FormSection title="Description" description="Short copy for listings; the full description for the product page.">
        <Field htmlFor="shortDescription" label="Short description" hint="One or two lines shown in listings and previews.">
          <Textarea id="shortDescription" rows={2} {...register("shortDescription")} />
        </Field>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <Label>Description</Label>
            {canUseAi && (
              <AiGenerateButton
                disabled={!productName}
                onGenerate={async () => {
                  const { text } = await aiApi.generateAiContent({ type: "product_description", ...aiContext });
                  setValue("description", text.split(/\n{2,}/).map((p) => `<p>${p.trim()}</p>`).join(""), { shouldDirty: true });
                }}
              />
            )}
          </div>
          <Controller control={control} name="description" render={({ field }) => <RichTextEditor value={field.value ?? ""} onChange={field.onChange} uploadImage={uploadEditorImage} />} />
        </div>
      </FormSection>

      {selectedConfig && (
        <AttributeFields fields={selectedConfig.fields} control={control} errors={errors} title={`${selectedConfig.name} details`} description={selectedConfig.description ?? undefined} />
      )}
    </>
  );
}

/** What the chosen type brings to the builder — so the admin sees why steps appear or disappear. Read from the type's
 * resolved template config; nothing here is product-type specific. */
function TypeSummary({ state }: StepProps) {
  const { selectedConfig } = state;
  if (!selectedConfig) return null;
  const items = [
    selectedConfig.variantDimensions.length
      ? { icon: Layers, text: `Options: ${selectedConfig.variantDimensions.map((d) => d.label).join(" & ")}` }
      : { icon: Layers, text: "Single option (simple product)" },
    selectedConfig.fields.length > 0 && { icon: LayoutTemplate, text: `${selectedConfig.fields.length} detail field${selectedConfig.fields.length === 1 ? "" : "s"}` },
    selectedConfig.sizeGuide.mode !== "NOT_APPLICABLE" && { icon: Ruler, text: "Size guide" },
  ].filter(Boolean) as { icon: typeof Layers; text: string }[];
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`What ${selectedConfig.name} includes`}>
      {items.map(({ icon: Icon, text }) => (
        <li key={text} className="inline-flex items-center gap-1.5 rounded-full bg-surface-muted px-2.5 py-1 text-xs text-fg-muted ring-1 ring-inset ring-line-subtle">
          <Icon size={12} aria-hidden="true" /> <UiText>{text}</UiText>
        </li>
      ))}
    </ul>
  );
}

/** Changing a saved product's type must never silently destroy data — say exactly what the switch does before it's
 * saved. Attribute values the new type doesn't use are kept (hidden) by the API and come back on switching back;
 * variant values are never touched, but a newly required option has to be filled before the next save succeeds. */
function TypeChangeImpact({ state }: StepProps) {
  const { initial, types, selectedConfig, form } = state;
  const previous = initial ? types.find((t) => t.typeId === initial.typeId) : undefined;
  if (!previous || !selectedConfig || previous.typeId === selectedConfig.typeId) return null;

  const attributes = (form.watch("attributes") ?? {}) as Record<string, unknown>;
  const hidden = previous.fields.filter((f) => !selectedConfig.fields.some((n) => n.key === f.key) && !isBlankAttributeValue(attributes[f.key]));
  const newlyRequired = selectedConfig.fields.filter((f) => f.required && isBlankAttributeValue(attributes[f.key]));
  const dims = (c: typeof selectedConfig) => new Map(c.variantDimensions.map((d) => [d.targetField, d.label]));
  const before = dims(previous);
  const after = dims(selectedConfig);
  const added = [...after].filter(([field]) => !before.has(field)).map(([, label]) => label);
  const removed = [...before].filter(([field]) => !after.has(field)).map(([, label]) => label);

  return (
    <div className="mt-3" data-testid="type-change-impact">
      <Alert variant="warning" title={`Switching from ${previous.name} to ${selectedConfig.name}`}>
        <ul className="list-disc space-y-0.5 pl-4">
          {hidden.length > 0 && (
            <li>
              <UiText>Kept but hidden: {hidden.map((f) => f.label).join(", ")} — {selectedConfig.name} doesn&rsquo;t use {hidden.length === 1 ? "it" : "them"}, and{" "}
              {hidden.length === 1 ? "it comes" : "they come"} back if you switch back.</UiText>
            </li>
          )}
          {added.map((label) => (
            <li key={label}>
              <UiText>{selectedConfig.name} asks for a {label} on every variant — add one to each before the next save can go through.</UiText>
            </li>
          ))}
          {removed.map((label) => (
            <li key={label}>
              <UiText>{label} is no longer an option for {selectedConfig.name}; variants keep the values they have.</UiText>
            </li>
          ))}
          {newlyRequired.length > 0 && <li><UiText>Required for {selectedConfig.name}: {newlyRequired.map((f) => f.label).join(", ")}.</UiText></li>}
          {hidden.length + added.length + removed.length + newlyRequired.length === 0 && <li><UiText>Nothing you&rsquo;ve entered is affected.</UiText></li>}
        </ul>
      </Alert>
    </div>
  );
}

/* ───────────────────────────────────────── Media ───────────────────────────────────────── */

export function MediaStep({ state }: StepProps) {
  const { initial, stagedImages, onStagedChange } = state;
  const count = initial ? initial.images.length : stagedImages.length;
  return (
    <>
      {count === 0 && (
        <Alert variant="neutral" icon={false} title="At least one photo is needed to publish">
          <UiText>{initial
            ? "Uploads start straight away; each is stored in several sizes for fast loading."
            : "Photos added now are uploaded as soon as the draft is created — you can keep going in the meantime."}</UiText>
        </Alert>
      )}
      <ImageUploader productId={initial?.id} images={initial?.images} staged={initial ? undefined : stagedImages} onStagedChange={onStagedChange} />
    </>
  );
}

/* ──────────────────────────────────── Pricing & Inventory ───────────────────────────────── */

export function PricingStep({ state, categories }: StepProps & { categories: Category[] }) {
  const t = useUiWords();
  const { form, initial, selectedConfig } = state;
  const variantRows = (form.watch("variants") ?? []) as unknown[];
  // A product with no size/colour options is a first-class simple product — its SKU and stock belong with its price.
  const simple = Boolean(selectedConfig) && selectedConfig!.variantDimensions.length === 0;
  const { register, formState: { errors } } = form;
  const currency = storeCurrencyCode();
  const basePrice = form.watch("basePrice");
  const costPrice = form.watch("costPrice");
  const categoryId = form.watch("categoryId");
  const category = categories.find((c) => c.id === categoryId);
  // A display hint only — nothing is priced from it (the server's pricing engine decides every charged amount).
  const margin = basePrice && costPrice && basePrice > 0 ? (((basePrice - costPrice) / basePrice) * 100).toFixed(1) : null;
  const money = { leading: currency, type: "number", step: "0.01", inputMode: "decimal" as const, min: 0 };

  return (
    <>
      <FormSection title="Price" description="Variants sell at this price unless they set their own.">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field htmlFor="basePrice" label={`${t("Base price")} (${currency})`} required error={errors.basePrice?.message}>
            <Input id="basePrice" {...money} className="pl-14" {...register("basePrice", { valueAsNumber: true })} />
          </Field>
          <Field htmlFor="compareAtPrice" label="Compare-at price" hint="Shown struck through when higher." error={errors.compareAtPrice?.message}>
            <Input id="compareAtPrice" {...money} className="pl-14" placeholder="Optional" {...register("compareAtPrice", { valueAsNumber: true })} />
          </Field>
          <Field htmlFor="costPrice" label="Cost price" hint="Private — used for margin reports." error={errors.costPrice?.message}>
            <Input id="costPrice" {...money} className="pl-14" placeholder="Optional" {...register("costPrice", { valueAsNumber: true })} />
          </Field>
        </div>
        {margin && (
          <p className="text-sm text-fg-muted">
            <UiText>Estimated margin at base price:</UiText> <span className="font-medium text-fg">{margin}%</span>
          </p>
        )}
      </FormSection>

      {initial && (
        <FormSection title="Cost & profit" description="What one sale of each size costs — making, packing, delivery, fees, returns, ads — and what it earns.">
          <CostSheetField productId={initial.id} />
        </FormSection>
      )}

      <FormSection title="Tax" description="Leave blank to use the store's tax settings.">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field htmlFor="taxRate" label="Tax rate" error={errors.taxRate?.message}>
            <Input id="taxRate" type="number" step="0.01" inputMode="decimal" min={0} trailing="%" placeholder="Store default" {...register("taxRate", { valueAsNumber: true })} />
          </Field>
        </div>
      </FormSection>

      <FormSection title="Free delivery" description="For the whole product, or only some of its variants (e.g. the 12ml ships free, the 6ml doesn't).">
        <FreeDeliveryField form={form} />
      </FormSection>

      <FormSection title="Courier note" description="Instructions printed on the parcel for the rider, e.g. পারফিউম — প্যাকেট খোলা যাবে না.">
        <Controller
          control={form.control}
          name="courierNoteRuleIds"
          render={({ field }) => (
            <CourierNotePicker
              value={field.value ?? []}
              onChange={field.onChange}
              inherited={inheritedCourierNoteIds(categoryId, categories)}
              inheritedFrom={category ? `“${category.name}”` : "its category"}
            />
          )}
        />
      </FormSection>

      <FormSection title="Inventory" description="Stock tracking and the low-stock warning.">
        <label className="flex items-start gap-2.5 text-sm text-fg">
          <Checkbox className="mt-0.5" {...register("trackInventory")} />
          <span>
            <UiText>Track inventory for this product</UiText>
            <span className="block text-xs text-fg-muted"><UiText>Untracked products never sell out.</UiText></span>
          </span>
        </label>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field htmlFor="lowStockThreshold" label="Low stock threshold" hint="Warn when stock falls to this." error={errors.lowStockThreshold?.message}>
            <Input id="lowStockThreshold" type="number" inputMode="numeric" min={0} {...register("lowStockThreshold", { valueAsNumber: true })} />
          </Field>
          <Field htmlFor="restockDate" label="Restock date" hint="Only shown to customers when set.">
            <Input id="restockDate" type="date" defaultValue={initial?.restockDate ? initial.restockDate.slice(0, 10) : undefined} {...register("restockDate", { valueAsDate: true })} />
          </Field>
        </div>
      </FormSection>

      {initial && (
        <FormSection title="What goes out with one sale" description="Its recipe (or the item itself) and the parcel's packing — what is in stock, how many sales that covers, when it runs out.">
          <KitPanel productId={initial.id} />
        </FormSection>
      )}

      {initial && (
        <FormSection title="How it's stocked" description="Ready on the shelf, filled to order from a recipe (attar), or a material used to make other products.">
          <StockingField productId={initial.id} />
        </FormSection>
      )}

      <FormSection title="Show as sold out" description="Take the product, or only some variants (e.g. the 6ml), off sale without changing the stock.">
        <SoldOutField form={form} boughtToOrder={Boolean(initial && boughtToOrder(initial))} />
      </FormSection>

      {simple && (
        <FormSection title="SKU & stock" description="This product has no size or colour options, so its SKU and stock are set here.">
          {variantRows.map((_, i) => (
            <div key={i} className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Field htmlFor={`simple-sku-${i}`} label={variantRows.length > 1 ? `SKU (${i + 1})` : "SKU"} hint={initial ? undefined : "Generated from the SKU pattern when the draft is created."}>
                <Input id={`simple-sku-${i}`} placeholder={initial ? "SKU-001" : "Generated automatically"} {...form.register(`variants.${i}.sku`)} />
              </Field>
              <Field htmlFor={`simple-stock-${i}`} label={variantRows.length > 1 ? `Stock (${i + 1})` : "Stock"}>
                {state.stockLocked ? (
                  <>
                    <Input
                      id={`simple-stock-${i}`}
                      type="number"
                      readOnly
                      tabIndex={-1}
                      aria-describedby={`simple-stock-hub-${i}`}
                      className="bg-surface-muted text-fg-muted"
                      {...form.register(`variants.${i}.stock`, { valueAsNumber: true })}
                    />
                    <Link id={`simple-stock-hub-${i}`} href="/admin/stock" className="mt-1 inline-block text-xs font-medium text-accent hover:underline">
                      <UiText>Change on the Stock page</UiText>
                    </Link>
                  </>
                ) : (
                  <Input id={`simple-stock-${i}`} type="number" inputMode="numeric" min={0} {...form.register(`variants.${i}.stock`, { valueAsNumber: true })} />
                )}
              </Field>
            </div>
          ))}
        </FormSection>
      )}
    </>
  );
}

/* ──────────────────────────────────── Options & Variants ────────────────────────────────── */

export function VariantsStep({ state }: StepProps) {
  const { form, selectedConfig, attributes, initial } = state;
  const { control, register, watch, setValue, formState: { errors } } = form;
  return (
    <>
      <VariantEditor
        control={control}
        register={register}
        watch={watch}
        setValue={setValue}
        attributes={attributes}
        variantDimensions={selectedConfig?.variantDimensions}
        typeName={selectedConfig?.name}
        typeId={selectedConfig?.typeId}
        productImages={initial?.images ?? []}
        stockLocked={state.stockLocked}
        skuPrefix={(initial?.slug ?? watch("name") ?? "SKU").toString()}
      />
      {errors.variants && <FieldError><UiText>{(errors.variants.message as string) ?? "Check the variants above"}</UiText></FieldError>}
    </>
  );
}

/* ─────────────────────────────────── Care, Size guide ───────────────────────────────────── */

export function CareStep({ state }: StepProps) {
  const { form, selectedConfig } = state;
  const { control, register, watch, setValue, formState: { errors } } = form;
  return <CareMaterialSection control={control} register={register} watch={watch} setValue={setValue} errors={errors} config={selectedConfig} />;
}

export function SizeGuideStep({ state }: StepProps) {
  const { form, selectedConfig } = state;
  if (!selectedConfig) return null;
  return <SizeGuideEditor typeName={selectedConfig.name} sizeGuide={selectedConfig.sizeGuide} watch={form.watch} setValue={form.setValue} />;
}

/* ─────────────────────────────────────── Page content ───────────────────────────────────── */

export function ContentStep({ state, relationNames, onRelationNames }: StepProps & { relationNames: Record<string, string>; onRelationNames: (added: Record<string, string>) => void }) {
  const { form, globalSections, selectedConfig } = state;
  const { control, formState: { errors } } = form;
  return (
    <>
      <FormSection
        title="Page sections"
        description={"Turn sections on or off, reorder them and change their wording. Anything left as \"Inherit\" follows the product type template, then the store default — so most products need no changes here."}
      >
        <Controller
          control={control}
          name="sections"
          render={({ field }) => (
            <SectionSettingsEditor
              level="product"
              base={{
                global: layerOf((globalSections?.overrides ?? []) as SectionOverrideInput[]),
                template: layerOf((selectedConfig?.sectionOverrides ?? []) as SectionOverrideInput[]),
              }}
              value={(field.value ?? []) as SectionOverrideInput[]}
              onChange={field.onChange}
            />
          )}
        />
        {errors.sections && <FieldError><UiText>{(errors.sections as { message?: string })?.message ?? "Check the section settings"}</UiText></FieldError>}
      </FormSection>

      <FormSection title="Questions & answers" description="Shown as a FAQ section on the product page (when the FAQ section is on).">
        <Controller control={control} name="faqs" render={({ field }) => <FaqEditor value={field.value ?? []} onChange={field.onChange} />} />
        {errors.faqs && <FieldError><UiText>{(errors.faqs as { message?: string })?.message ?? "Every question needs an answer"}</UiText></FieldError>}
      </FormSection>

      <FormSection title="Recommended products" description="Hand-pick what appears in each recommendation list. Leave a list empty and the store's automatic suggestions are used.">
        <Controller
          control={control}
          name="relations"
          render={({ field }) => (
            <RelatedProductsEditor
              value={(field.value ?? []) as { kind: string; productIds: string[] }[]}
              names={relationNames}
              onNames={onRelationNames}
              onChange={field.onChange as (rows: { kind: string; productIds: string[] }[]) => void}
            />
          )}
        />
      </FormSection>
    </>
  );
}

/* ─────────────────────────────────────────── SEO ────────────────────────────────────────── */

/** Recommended-length meter for a search field. */
function LengthMeter({ length, max }: { length: number; max: number }) {
  const over = length > max;
  return (
    <span className="flex items-center gap-2" aria-live="polite">
      <span className="h-1 w-16 overflow-hidden rounded-full bg-surface-hover" aria-hidden="true">
        <span className={cn("block h-full rounded-full transition-[width] duration-base", over ? "bg-warning-solid" : "bg-success-solid")} style={{ width: `${Math.min(100, (length / max) * 100)}%` }} />
      </span>
      <span className={cn("tabular-nums", over && "text-warning-fg")}>
        <UiText>{length}/{max} recommended</UiText>
      </span>
    </span>
  );
}

export function SeoStep({ state, actions }: StepProps & { actions: WizardActions }) {
  const { form, initial, canUseAi } = state;
  const { register, watch, setValue, formState: { errors } } = form;
  const productName = watch("name");
  const siteOrigin = typeof window === "undefined" ? "" : window.location.origin;
  const seoTitleText = watch("seoTitle") || productName || "";
  const defaultMeta = stripHtml(watch("shortDescription") || watch("description") || "").slice(0, 160);
  const metaText = watch("seoDescription") || defaultMeta;
  const slugText = watch("slug") || initial?.slug || slugify(productName ?? "");
  const keyword = (watch("focusKeyword") ?? "").trim().toLowerCase();
  const aiContext = { productName: productName || undefined, brand: watch("brand") ?? undefined };
  const host = siteOrigin.replace(/^https?:\/\//, "");

  return (
    <>
      <FormSection title="Search listing" description="Leave a field blank to use the automatic default shown in grey — nothing here is overwritten for you.">
        <div className="ui-card p-4" data-testid="serp-preview">
          <p className="mb-3 flex items-center gap-1.5 text-caption font-semibold text-fg-subtle">
            <Search size={12} aria-hidden="true" /> <UiText>Search result preview</UiText>
          </p>
          <p className="truncate text-xs text-fg-muted">
            <UiText>{host} › product › {slugText || "…"}</UiText>
          </p>
          <p className="mt-0.5 truncate text-lg leading-snug text-info-fg">{(seoTitleText || "Untitled product").slice(0, 70)}</p>
          <p className="mt-1 line-clamp-2 text-sm text-fg-muted">{metaText || <UiText>No description — search engines will pick text from the page.</UiText>}</p>
        </div>

        <Field htmlFor="slug" label="URL slug" error={errors.slug?.message as string | undefined}>
          <Input id="slug" leading="/product/" className="pl-[4.75rem]" placeholder="auto-generated from the name" {...register("slug")} />
        </Field>
        <LiveSlugChange state={state} actions={actions} />

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <Label htmlFor="seoTitle" className="mb-0">
              SEO title
            </Label>
            {canUseAi && (
              <AiGenerateButton
                disabled={!productName}
                onGenerate={async () => {
                  const { text } = await aiApi.generateAiContent({ type: "seo_title", ...aiContext });
                  setValue("seoTitle", text, { shouldDirty: true });
                }}
              />
            )}
          </div>
          <Input id="seoTitle" placeholder={productName || "Defaults to the product name"} {...register("seoTitle")} />
          <p className="ui-field-hint">
            <LengthMeter length={(watch("seoTitle") ?? "").length} max={60} />
          </p>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <Label htmlFor="seoDescription" className="mb-0">
              Meta description
            </Label>
            {canUseAi && (
              <AiGenerateButton
                disabled={!productName}
                onGenerate={async () => {
                  const { text } = await aiApi.generateAiContent({ type: "meta_description", ...aiContext });
                  setValue("seoDescription", text, { shouldDirty: true });
                }}
              />
            )}
          </div>
          <Textarea id="seoDescription" rows={2} placeholder={defaultMeta || "Shown in search results"} {...register("seoDescription")} />
          <p className="ui-field-hint">
            <LengthMeter length={(watch("seoDescription") ?? "").length} max={160} />
          </p>
        </div>

        <Field htmlFor="focusKeyword" label="Focus keyword" hint={keyword ? undefined : "The phrase you'd like this product to be found by."}>
          <Input id="focusKeyword" placeholder="e.g. black cotton shirt" {...register("focusKeyword")} />
        </Field>
        {keyword && (
          <ul className="-mt-2 space-y-1 text-xs" data-testid="keyword-checks">
            {[
              ["Keyword appears in the SEO title", "Keyword not found in the SEO title", (seoTitleText || "").toLowerCase().includes(keyword)],
              ["Keyword appears in the meta description", "Keyword not found in the meta description", (metaText || "").toLowerCase().includes(keyword)],
              ["Keyword appears in the URL", "Keyword not found in the URL", (slugText || "").includes(keyword.replace(/\s+/g, "-"))],
            ].map(([found, missing, ok]) => (
              <li key={found as string} className={cn("flex items-center gap-1.5", ok ? "text-success-fg" : "text-fg-muted")}>
                {ok ? <Check size={12} aria-hidden="true" /> : <span className="h-3 w-3 rounded-full border border-line-strong" aria-hidden="true" />}
                <UiText>{(ok ? found : missing) as string}</UiText>
              </li>
            ))}
          </ul>
        )}
      </FormSection>

      <FormSection title="Social sharing & canonical" description="Overrides for link previews and the canonical URL. Blank uses the defaults.">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field htmlFor="ogTitle" label="Social title">
            <Input id="ogTitle" placeholder={seoTitleText || "Defaults to the SEO title"} {...register("ogTitle")} />
          </Field>
          <Field htmlFor="ogImageUrl" label="Social image URL" error={errors.ogImageUrl?.message as string | undefined}>
            <Input id="ogImageUrl" placeholder="Defaults to the product images" {...register("ogImageUrl")} />
          </Field>
          <Field htmlFor="ogDescription" label="Social description" className="sm:col-span-2">
            <Textarea id="ogDescription" rows={2} placeholder={metaText || "Defaults to the meta description"} {...register("ogDescription")} />
          </Field>
          <Field
            htmlFor="canonicalUrl"
            label="Canonical URL"
            className="sm:col-span-2"
            error={errors.canonicalUrl?.message as string | undefined}
            hint={'Only set this if another page is the "main" version of this product.'}
          >
            <Input id="canonicalUrl" placeholder={`${siteOrigin}/product/${slugText || "…"}`} {...register("canonicalUrl")} />
          </Field>
        </div>
      </FormSection>
    </>
  );
}

/** A live product's URL isn't autosaved (every keystroke would otherwise become a live URL and a redirect): the new
 * slug is shown with exactly what saving it does, and only changes when the admin confirms. */
function LiveSlugChange({ state, actions }: StepProps & { actions: WizardActions }) {
  const { initial, form } = state;
  if (!initial || initial.status !== "PUBLISHED") return null;
  const typed = slugify(form.watch("slug") || "");
  if (!typed || typed === initial.slug) {
    return <p className="-mt-3 text-xs text-fg-muted"><UiText>This product is live. Its URL only changes when you confirm it here — the old address then redirects to the new one.</UiText></p>;
  }
  return (
    <div data-testid="slug-change-notice">
      <Alert
        variant="warning"
        title="Change this live product's URL?"
        action={
          <span className="flex flex-wrap gap-2">
            <Button type="button" size="sm" loading={actions.applyingSlug} onClick={() => actions.applySlug(typed)}>
              Change URL
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={actions.applyingSlug} onClick={() => form.setValue("slug", initial.slug, { shouldDirty: true })}>
              Keep current URL
            </Button>
          </span>
        }
      >
        <UiText>It&rsquo;s live at <code>/product/{initial.slug}</code>. Changing it to <code>/product/{typed}</code> adds a permanent (301) redirect from the old
        address, so existing links and search results keep working.</UiText>
      </Alert>
    </div>
  );
}

/* ─────────────────────────────────────── Live preview ───────────────────────────────────── */

/** The live preview sits beside every step; this step is the moment to look at it on purpose. */
export function PreviewStep({ state }: StepProps) {
  const { initial } = state;
  const points = [
    { icon: Sparkles, text: "The preview updates as you type — nothing has to be saved first." },
    { icon: MonitorSmartphone, text: "Switch between product page, listing, search, social and Google, on desktop, tablet and mobile." },
    { icon: ImageIcon, text: "Sections you turned off (care, size guide, FAQ…) don't appear, just as they won't on the store." },
    { icon: Share2, text: "Reviews and recommendations come from live store data, so they appear on the full saved page." },
  ];
  return (
    <>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {points.map(({ icon: Icon, text }) => (
          <li key={text} className="ui-inset flex gap-3 bg-surface-muted/60 p-4 text-sm text-fg">
            <Icon size={18} className="mt-0.5 shrink-0 text-fg-subtle" aria-hidden="true" />
            {text}
          </li>
        ))}
      </ul>
      {initial?.id && (
        <Link href={`/preview/${initial.id}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
          <ExternalLink size={14} aria-hidden="true" /> <UiText>Open the full saved page</UiText>
        </Link>
      )}
    </>
  );
}

/* ─────────────────────────────────────── Final review ───────────────────────────────────── */

export function ReviewStep({ state, actions }: StepProps & { actions: WizardActions }) {
  const { completeness } = state;
  // Only what applies to this product: a check that doesn't apply isn't listed at all.
  const checks = completeness.checks.filter((c) => c.status !== "na");
  const blockers = completeness.blockers;
  const suggestions = checks.filter((c) => c.status === "missing" && !c.required);

  return (
    <>
      <div className="ui-inset flex items-center gap-4 bg-surface-muted/60 p-4">
        <ProgressRing value={completeness.score} tone={blockers.length ? "threshold" : "accent"} size={56} label="Product completeness" />
        <div>
          <p className={cn("text-sm font-medium", blockers.length ? "text-danger-fg" : "text-success-fg")} data-testid="review-summary">
            <UiText>{blockers.length ? `${blockers.length} ${blockers.length === 1 ? "thing needs" : "things need"} attention before this can go live` : "Everything required is complete"}</UiText>
            {suggestions.length > 0 && (
              <span className="font-normal text-fg-muted">
                <UiText>{" "}
                · {suggestions.length} optional {suggestions.length === 1 ? "suggestion" : "suggestions"}</UiText>
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-fg-muted"><UiText>The same checks the store runs before publishing.</UiText></p>
        </div>
      </div>
      <ul className="ui-inset divide-y divide-line-subtle overflow-hidden">
        {checks.map((c) => (
          <li key={c.key} className="flex items-center gap-3 bg-surface px-4 py-3 text-sm" data-testid={`review-check-${c.key}`} data-status={c.status}>
            {c.status === "ok" ? (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-fg">
                <Check size={14} aria-label="Complete" />
              </span>
            ) : (
              <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", c.required ? "bg-danger-soft text-danger-fg" : "bg-warning-soft text-warning-fg")}>
                <AlertTriangle size={13} aria-label={c.required ? "Required" : "Suggested"} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-fg">
                <UiText>{c.label}</UiText>
                {c.status === "missing" && (
                  <Badge variant={c.required ? "danger" : "warning"} className="px-2 py-0 text-xs">
                    <UiText>{c.required ? "Required" : "Suggested"}</UiText>
                  </Badge>
                )}
              </p>
              {c.status === "missing" && <p className="text-xs text-fg-muted"><UiText>{c.detail ?? c.hint}</UiText></p>}
            </div>
            {c.status === "missing" && (
              <Button type="button" size="sm" variant="outline" onClick={() => actions.fix(c.key)}>
                Fix
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/* ────────────────────────────────────────── Publish ─────────────────────────────────────── */

export function PublishStep({ state, actions }: StepProps & { actions: WizardActions }) {
  const { completeness, initial, form } = state;
  if (!initial) return null;
  const blockers = completeness.blockers;
  const name = form.watch("name") || initial.name;
  const live = initial.status === "PUBLISHED";
  const viewLink = (
    <a href={`/product/${initial.slug}`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline" })}>
      <ExternalLink size={14} aria-hidden="true" /> <UiText>View product</UiText>
    </a>
  );

  if (live) {
    return (
      <div className="space-y-4 rounded-2xl border border-success-line bg-success-soft p-6 max-sm:px-4 max-sm:py-5" role="status" data-testid="publish-live">
        <p className="flex items-center gap-2 font-display text-xl text-success-fg">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-success-solid text-white">
            <Check size={18} aria-hidden="true" />
          </span>
          <UiText>{actions.justPublished ? "Product published" : "This product is live"}</UiText>
        </p>
        <p className="text-sm text-fg"><UiText>{actions.justPublished ? "Your product is now live on the store." : `${name} is on the store now. Changes save as you make them.`}</UiText></p>
        <div className="flex flex-wrap gap-2">
          {viewLink}
          <Button type="button" variant="outline" onClick={() => actions.goTo("basics")}>
            Continue editing
          </Button>
          {!actions.justPublished && (
            <Button type="button" variant="outline" disabled={actions.busy} onClick={() => void actions.saveWithStatus("UNPUBLISHED")}>
              Unpublish
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (blockers.length) {
    return (
      <div className="space-y-4 rounded-2xl border border-danger-line bg-danger-soft p-6 max-sm:px-4 max-sm:py-5" data-testid="publish-blocked">
        <p className="font-display text-xl text-danger-fg">
          <UiText>{blockers.length} {blockers.length === 1 ? "thing needs" : "things need"} attention</UiText>
        </p>
        <ol className="space-y-2">
          {blockers.map((b, i) => (
            <li key={b.key} className="flex items-center justify-between gap-3 rounded-lg bg-surface/70 px-3 py-2 text-sm text-fg">
              <span>
                {i + 1}. {b.detail ?? b.label}
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => actions.fix(b.key)}>
                Fix
              </Button>
            </li>
          ))}
        </ol>
        <Button type="button" disabled title="Fix the items above first">
          Publish product
        </Button>
      </div>
    );
  }

  return (
    <div className="ui-inset space-y-4 bg-surface-muted/60 p-6 max-sm:px-4 max-sm:py-5" data-testid="publish-ready">
      <p className="font-display text-xl text-fg"><UiText>Ready to publish?</UiText></p>
      <p className="text-sm text-fg">
        <UiText>Product:</UiText> <span className="font-medium text-fg">{name}</span>
      </p>
      <p className="text-sm text-fg-muted"><UiText>All required information is complete. Publishing puts it on the store straight away.</UiText></p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={actions.busy} onClick={() => void actions.saveWithStatus()}>
          Save draft
        </Button>
        <Button type="button" loading={actions.busy} onClick={() => void actions.saveWithStatus("PUBLISHED")}>
          Publish product
        </Button>
      </div>
    </div>
  );
}
