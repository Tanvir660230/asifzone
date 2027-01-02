"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Bot, Copy, Sparkles } from "lucide-react";
import type { AiContentType } from "@clothing-brand/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/admin/page-header";
import { RankedBarList } from "@/components/admin/ranked-bar-list";
import { AssistantChat } from "@/components/admin/ai/assistant-chat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import * as analyticsApi from "@/lib/api/admin-analytics";
import * as aiApi from "@/lib/api/ai";
import { ApiError } from "@/lib/api-client";
import { toast } from "@/components/ui/toast";
import { useCapability } from "@/hooks/use-capability";
import { UiText } from "@/components/ui/ui-text";

const CONTENT_TYPES: Array<{ value: AiContentType; label: string }> = [
  { value: "product_description", label: "Product description" },
  { value: "seo_title", label: "SEO title" },
  { value: "meta_description", label: "Meta description" },
  { value: "seo_keywords", label: "SEO keywords" },
  { value: "marketing_copy", label: "Marketing copy" },
  { value: "email_copy", label: "Email copy" },
  { value: "campaign_suggestion", label: "Campaign suggestion" },
];

const PRODUCT_TYPES = new Set<AiContentType>(["product_description", "seo_title", "meta_description", "seo_keywords"]);

export default function AiAssistantPage() {
  const { data: aiStatus } = useQuery({ queryKey: ["ai-status"], queryFn: aiApi.getAiStatus });
  const canUseAi = useCapability("ai.use");
  const { data: slowMoving } = useQuery({ queryKey: ["ai-slow-moving"], queryFn: () => analyticsApi.getSlowMovingProducts(30, 8) });
  const { data: bestSelling } = useQuery({ queryKey: ["ai-best-selling"], queryFn: () => analyticsApi.getBestSellingPrediction(8) });
  const { data: demandForecast } = useQuery({ queryKey: ["ai-demand-forecast"], queryFn: () => analyticsApi.getDemandForecast(14, 8) });

  const [type, setType] = useState<AiContentType>("product_description");
  const [productName, setProductName] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [keyPoints, setKeyPoints] = useState("");
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("");
  const [tone, setTone] = useState("");
  const [result, setResult] = useState("");

  const generateMutation = useMutation({
    mutationFn: () =>
      aiApi.generateAiContent({
        type,
        productName: productName || undefined,
        category: category || undefined,
        brand: brand || undefined,
        keyPoints: keyPoints || undefined,
        topic: topic || undefined,
        audience: audience || undefined,
        tone: tone || undefined,
      }),
    onSuccess: (data) => setResult(data.text),
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Generation failed"),
  });

  const isProductType = PRODUCT_TYPES.has(type);
  const configured = aiStatus?.configured ?? false;
  // Not switched on for this store: the insight cards below work without AI, so they lead and the AI parts stay out of
  // the way (one quiet line instead of two "not configured" boxes).
  const aiOff = Boolean(aiStatus) && !configured;

  return (
    <div className="space-y-6 max-sm:space-y-4">
      <PageHeader title="AI assistant" description="Ask about your store, get alerts, and write store content." />

      {aiOff ? (
        <p className="flex items-center gap-2 text-sm text-fg-muted" data-testid="ai-off">
          <Bot size={16} className="shrink-0" aria-hidden />
          <UiText>The AI assistant isn&rsquo;t switched on for this store yet. The insights below work without it.</UiText>
        </p>
      ) : (
        canUseAi && <AssistantChat configured={configured} />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Not selling (last 30 days)</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {slowMoving && (
              <RankedBarList
                emptyLabel="Nothing sitting idle right now."
                items={slowMoving.products.map((p) => ({
                  key: p.id,
                  label: p.name,
                  value: p.totalStock,
                  valueLabel: `${p.unitsSold} sold`,
                  subLabel: `${p.totalStock} in stock`,
                }))}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle><UiText>Selling faster this week</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {bestSelling && (
              <RankedBarList
                emptyLabel="Nothing is selling faster than last week."
                // Bars are this week's pieces, so the strongest seller is longest. A product with no sales the week
                // before has no meaningful % (it always reads +100%), so it says "New" instead.
                items={bestSelling.products
                  .filter((p) => p.recentUnits > 0 && p.recentUnits > p.priorUnits)
                  .sort((a, b) => b.recentUnits - a.recentUnits)
                  .map((p) => ({
                    key: p.name,
                    label: p.name,
                    value: p.recentUnits,
                    valueLabel: p.priorUnits === 0 ? "New" : `+${p.growthPct.toFixed(0)}%`,
                    subLabel: `${p.recentUnits} sold this week · ${p.priorUnits} the week before`,
                  }))}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle><UiText>Running out soon</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {demandForecast && (
              <RankedBarList
                emptyLabel="No variants selling fast enough to project a stockout."
                items={demandForecast.variants.map((v) => ({
                  key: v.variantId,
                  label: `${v.productName} (${v.sku})`,
                  value: v.projected7d,
                  valueLabel:
                    v.daysUntilStockout < 999 ? `~${Math.round(v.daysUntilStockout)}d left` : "stable",
                  subLabel: `${v.stock} in stock · ~${v.projected7d.toFixed(1)} projected to sell in 7d`,
                }))}
              />
            )}
          </CardContent>
        </Card>
      </div>

      {!aiOff && (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles size={18} className="text-fg-muted" />
            <UiText>AI content generator</UiText>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!configured ? (
            <div className="ui-card flex items-center gap-3 p-4 text-sm text-fg-muted">
              <Bot size={18} className="shrink-0 text-fg-muted" />
              <span>
                <UiText>AI content generation is wired up but not turned on — set{" "}
                <code className="rounded bg-surface-hover px-1 py-0.5 text-xs">ANTHROPIC_API_KEY</code> on the API server to
                enable product descriptions, SEO copy, marketing copy, emails, and campaign ideas.</UiText>
              </span>
            </div>
          ) : !canUseAi ? (
            <div className="ui-card flex items-center gap-3 p-4 text-sm text-fg-muted">
              <Bot size={18} className="shrink-0 text-fg-muted" />
              <span><UiText>AI generation uses billed API usage, so it&rsquo;s restricted to store owners.</UiText></span>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="ai-type">What do you want to generate?</Label>
                  <Select id="ai-type" value={type} onChange={(e) => setType(e.target.value as AiContentType)}>
                    {CONTENT_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="ai-tone">Tone (optional)</Label>
                  <Input id="ai-tone" placeholder="e.g. warm and premium" value={tone} onChange={(e) => setTone(e.target.value)} />
                </div>

                {isProductType ? (
                  <>
                    <div>
                      <Label htmlFor="ai-product-name">Product name</Label>
                      <Input id="ai-product-name" value={productName} onChange={(e) => setProductName(e.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="ai-category">Category (optional)</Label>
                      <Input id="ai-category" value={category} onChange={(e) => setCategory(e.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="ai-brand">Brand (optional)</Label>
                      <Input id="ai-brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
                    </div>
                    <div className="sm:col-span-2">
                      <Label htmlFor="ai-key-points">Key points (optional)</Label>
                      <Textarea
                        id="ai-key-points"
                        rows={2}
                        placeholder="Fabric, fit, care instructions — anything real to work in"
                        value={keyPoints}
                        onChange={(e) => setKeyPoints(e.target.value)}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="sm:col-span-2">
                      <Label htmlFor="ai-topic">
                        {type === "campaign_suggestion" ? "Topic (optional)" : "Topic"}
                      </Label>
                      <Textarea
                        id="ai-topic"
                        rows={2}
                        placeholder="e.g. Eid collection launch, 20% off this weekend"
                        value={topic}
                        onChange={(e) => setTopic(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="ai-audience">Audience (optional)</Label>
                      <Input id="ai-audience" placeholder="e.g. returning customers" value={audience} onChange={(e) => setAudience(e.target.value)} />
                    </div>
                  </>
                )}
              </div>

              <Button type="button" variant="brass" onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}>
                <Sparkles size={14} /> {generateMutation.isPending ? "Generating…" : "Generate"}
              </Button>

              {result && (
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <Label>Result</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(result);
                        toast.success("Copied");
                      }}
                    >
                      <Copy size={12} /> Copy
                    </Button>
                  </div>
                  <Textarea rows={6} value={result} readOnly />
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      )}
    </div>
  );
}
