import { useId } from "react";
import { Globe, HelpCircle, Link2, Mail, MessageSquare, Repeat, Search, Sparkles, Users, type LucideIcon } from "lucide-react";
import { ORDER_SOURCE_CHANNEL_LABELS, orderSourceLabel, type OrderSource, type OrderSourceChannel } from "@clothing-brand/shared";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/*
 * Where an order came from, as the platform's own logo (2026-12-08). Brand marks keep the platform's colours — the same
 * exception as components/social-icon.tsx — because a recognisable logo is the whole point; every other surface here
 * uses the design tokens.
 */

type MarkProps = { size: number };

function FacebookMark({ size }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#0866FF"
        d="M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978.401 0 .955.042 1.468.103a8.68 8.68 0 0 1 1.141.195v3.325a8.623 8.623 0 0 0-.653-.036 26.805 26.805 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.686 1.686 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647Z"
      />
    </svg>
  );
}

function WhatsAppMark({ size }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#25D366"
        d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"
      />
    </svg>
  );
}

function MessengerMark({ size }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#0099FF"
        d="M.001 11.639C.001 4.949 5.241 0 12.001 0S24 4.95 24 11.639c0 6.689-5.24 11.638-12 11.638-1.21 0-2.38-.16-3.47-.46a.96.96 0 0 0-.64.05l-2.39 1.05a.96.96 0 0 1-1.35-.85l-.07-2.14a.97.97 0 0 0-.32-.68A11.39 11.389 0 0 1 .002 11.64zm8.32-2.19l-3.52 5.6c-.35.53.32 1.139.82.75l3.79-2.87c.26-.2.6-.2.87 0l2.8 2.1c.84.63 2.04.4 2.6-.48l3.52-5.6c.35-.53-.32-1.13-.82-.75l-3.79 2.87c-.25.2-.6.2-.86 0l-2.8-2.1a1.8 1.8 0 0 0-2.61.48z"
      />
    </svg>
  );
}

function TikTokMark({ size }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#25F4EE"
        transform="translate(-0.6 -0.4) scale(0.8) translate(3 3)"
        d="M16.6 5.82c-1.02-.88-1.66-2.18-1.66-3.62h-3.09v12.4a2.59 2.59 0 1 1-2.59-2.6c.19 0 .38.02.56.05V8.96a5.7 5.7 0 0 0-.56-.03A5.69 5.69 0 0 0 3.57 14.6a5.69 5.69 0 0 0 5.69 5.7 5.69 5.69 0 0 0 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3a4.28 4.28 0 0 1-2.65-1.48z"
      />
      <path
        fill="#FE2C55"
        transform="translate(0.6 0.4) scale(0.8) translate(3 3)"
        d="M16.6 5.82c-1.02-.88-1.66-2.18-1.66-3.62h-3.09v12.4a2.59 2.59 0 1 1-2.59-2.6c.19 0 .38.02.56.05V8.96a5.7 5.7 0 0 0-.56-.03A5.69 5.69 0 0 0 3.57 14.6a5.69 5.69 0 0 0 5.69 5.7 5.69 5.69 0 0 0 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3a4.28 4.28 0 0 1-2.65-1.48z"
      />
      <path
        fill="#000000"
        transform="scale(0.8) translate(3 3)"
        d="M16.6 5.82c-1.02-.88-1.66-2.18-1.66-3.62h-3.09v12.4a2.59 2.59 0 1 1-2.59-2.6c.19 0 .38.02.56.05V8.96a5.7 5.7 0 0 0-.56-.03A5.69 5.69 0 0 0 3.57 14.6a5.69 5.69 0 0 0 5.69 5.7 5.69 5.69 0 0 0 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3a4.28 4.28 0 0 1-2.65-1.48z"
      />
    </svg>
  );
}

function YouTubeMark({ size }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#FF0000"
        d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
      />
      <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
    </svg>
  );
}

function GoogleMark({ size }: MarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

function InstagramMark({ size }: MarkProps) {
  // The gradient needs an id; several marks on one page must not share it.
  const id = `ig-${useId().replace(/:/g, "")}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#F58529" />
          <stop offset="0.5" stopColor="#DD2A7B" />
          <stop offset="1" stopColor="#8134AF" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6.5" fill={`url(#${id})`} />
      <rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="#FFFFFF" strokeWidth="1.9" />
      <circle cx="12" cy="12" r="3.1" fill="none" stroke="#FFFFFF" strokeWidth="1.9" />
      <circle cx="16.1" cy="7.9" r="1" fill="#FFFFFF" />
    </svg>
  );
}

const BRAND_MARK: Partial<Record<OrderSourceChannel, (p: MarkProps) => React.JSX.Element>> = {
  facebook: FacebookMark,
  instagram: InstagramMark,
  messenger: MessengerMark,
  whatsapp: WhatsAppMark,
  google: GoogleMark,
  tiktok: TikTokMark,
  youtube: YouTubeMark,
};

/** Channels without a brand: a neutral token-coloured glyph. */
const PLAIN_ICON: Partial<Record<OrderSourceChannel, LucideIcon>> = {
  search_other: Search,
  ai: Sparkles,
  email: Mail,
  sms: MessageSquare,
  referral: Globe,
  direct: Link2,
  friend: Users,
  repeat: Repeat,
  other: HelpCircle,
};

/**
 * Every source sits in the same round tile — white, hairline ring — so a full-bleed mark (Facebook's circle), a square
 * one (TikTok) and a bare glyph (Google's G) line up as one set instead of three sizes.
 */
export function SourceLogo({ channel, size = 20, className }: { channel: OrderSourceChannel; size?: number; className?: string }) {
  const Brand = BRAND_MARK[channel];
  const Icon = PLAIN_ICON[channel] ?? HelpCircle;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-surface ring-1 ring-line-subtle", !Brand && "text-fg-muted", className)}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {Brand ? <Brand size={Math.round(size * 0.7)} /> : <Icon size={Math.round(size * 0.55)} strokeWidth={2.2} />}
    </span>
  );
}

/** utm tags written for machines → words for people: "fs_e2_water" → "FS e2 water", "web_purchase_newvideos" →
 * "Web purchase newvideos". A short word with no vowel is shorthand (FS, SL, BD) and goes to capitals; a word already in
 * capitals stays so; ordinary short words ("to", "in", "my") stay as written. */
export function prettyTag(tag: string): string {
  const words = tag.trim().split(/[_\-+.\s]+/).filter(Boolean);
  return words
    .map((w, i) => (/^[b-df-hj-np-tv-xz]{1,3}$/i.test(w) ? w.toUpperCase() : i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function viaLine(s: OrderSource): string {
  if (s.via === "told") return "Customer told staff";
  if (s.via === "chat") return "Ordered in the chat";
  return s.reattributed ? "Website · came back later to order" : "Website visit";
}

function sourceTitle(s: OrderSource, say: (phrase: string) => string): string {
  return [
    fill(say("Came from {source}"), { source: say(orderSourceLabel(s)) }),
    s.campaign ? `${say("Campaign")}: ${s.campaign}` : null,
    s.content ? `${say("Ad")}: ${s.content}` : null,
    s.landingPath ? `${say("Page")}: ${s.landingPath}` : null,
    s.reattributed ? say("Ordered on a later visit") : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** On the Orders list: the logo alone, beside the order number. The tooltip and screen readers say the rest
 * ("Facebook ad"); the campaign, ad and page are on the order page. */
export function OrderSourceMark({ source, size = 18 }: { source: OrderSource | null | undefined; size?: number }) {
  const say = useUiWords();
  if (!source) return null;
  return (
    <span className="inline-flex shrink-0" title={sourceTitle(source, say)} data-testid="order-source">
      <SourceLogo channel={source.channel} size={size} />
      <span className="sr-only">{fill(say("Came from {source}"), { source: say(orderSourceLabel(source)) })}</span>
    </span>
  );
}

/** "Ad": the visit was an ad click — the design system's info badge, read aloud with the channel's name. */
function AdTag() {
  return (
    <Badge variant="info" className="px-2">
      <UiText>Ad</UiText>
    </Badge>
  );
}

/** Order detail: where the order came from, laid out as a small card — what, how we know, and the ad's details. */
export function OrderSourceLine({ source }: { source: OrderSource | null | undefined }) {
  const say = useUiWords();
  const rows: Array<[string, string, string?]> = source
    ? ([
        source.campaign ? ["Campaign", prettyTag(source.campaign), source.campaign] : null,
        source.content ? ["Ad", prettyTag(source.content), source.content] : null,
        source.landingPath ? ["Page", source.landingPath] : null,
      ].filter(Boolean) as Array<[string, string, string?]>)
    : [];
  return (
    <section className="ui-card p-3" aria-label={say("Order source")} data-testid="order-source-line">
      <div className="flex items-center gap-3">
        <SourceLogo channel={source?.channel ?? "other"} size={36} />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-fg">
            <UiText>{source ? ORDER_SOURCE_CHANNEL_LABELS[source.channel] : "Source not known"}</UiText>
            {source?.paid && <AdTag />}
          </p>
          <p className="text-xs text-fg-subtle"><UiText>{source ? viaLine(source) : "No website visit or chat on record"}</UiText></p>
        </div>
      </div>
      {rows.length > 0 && (
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 border-t border-line-subtle pt-2.5 text-xs">
          {rows.map(([k, v, raw]) => (
            <div key={k} className="contents">
              <dt className="text-fg-subtle">{k}</dt>
              <dd className="truncate font-medium text-fg" title={raw ?? v}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
