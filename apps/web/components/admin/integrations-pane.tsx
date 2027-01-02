"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound } from "lucide-react";
import {
  INTEGRATIONS,
  INTEGRATION_GROUP_LABELS,
  type IntegrationDefinition,
  type IntegrationFieldState,
  type IntegrationGroup,
  type IntegrationState,
  type IntegrationsView,
} from "@clothing-brand/shared";
import { FormSection } from "@/components/admin/form-section";
import { ConnectWhatsApp } from "@/components/admin/inbox/connect-whatsapp";
import { ImportPastChats } from "@/components/admin/inbox/import-past-chats";
import { ServiceKeysSection } from "@/components/admin/service-keys-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { describeApiError } from "@/lib/api-client";
import * as settingsApi from "@/lib/api/settings";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const QUERY_KEY = ["settings-integrations"];
const GROUPS = Object.keys(INTEGRATION_GROUP_LABELS) as IntegrationGroup[];

/** A random token for a webhook (Steadfast, Meta) — our own shared secret, not issued by them. */
function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function sourceNote(say: (phrase: string) => string, field: IntegrationFieldState, secret: boolean): string | null {
  if (field.unreadable) return say("The saved value can't be read on this server any more — enter it again.");
  if (field.source === "server") return secret ? fill(say("Set on the server ({hint}). A value saved here replaces it."), { hint: field.hint ?? "…" }) : say("Set on the server. A value saved here replaces it.");
  if (field.source === "dashboard" && secret) return fill(say("Saved ({hint}). Enter a new value to replace it."), { hint: field.hint ?? "…" });
  return null;
}

function copy(text: string, done: string) {
  navigator.clipboard.writeText(text).then(
    () => toast.success(done),
    () => toast.error("Couldn't copy"),
  );
}

/** The two values the owner pastes into their Meta app › Webhooks, and the events to subscribe to. */
function MetaWebhookHelp({ url, token, unsaved, onGenerate }: { url: string; token: string | null; unsaved: boolean; onGenerate: () => void }) {
  return (
    <div className="space-y-3 rounded-lg bg-surface-muted p-3 text-xs text-fg-muted">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-fg"><UiText>For your Meta app › Webhooks</UiText></p>
        <Button type="button" size="sm" variant="ghost" onClick={onGenerate}>
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          Generate verify token
        </Button>
      </div>
      <div>
        <p className="text-fg-muted"><UiText>Callback URL</UiText></p>
        <div className="mt-0.5 flex items-start justify-between gap-2">
          <p className="min-w-0 break-all font-mono text-xs text-fg">{url}</p>
          <Button type="button" size="sm" variant="link" className="shrink-0 text-xs" onClick={() => copy(url, "Callback URL copied")}>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            Copy
          </Button>
        </div>
      </div>
      <div>
        <p className="text-fg-muted"><UiText>Verify token</UiText></p>
        {token ? (
          <div className="mt-0.5 flex items-start justify-between gap-2">
            <p className="min-w-0 break-all font-mono text-xs text-fg">{token}</p>
            <Button type="button" size="sm" variant="link" className="shrink-0 text-xs" onClick={() => copy(token, "Verify token copied")}>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {unsaved ? "Copy — save first" : "Copy"}
            </Button>
          </div>
        ) : (
          <p className="mt-0.5"><UiText>The saved token stays hidden. Generate a new one to see it.</UiText></p>
        )}
      </div>
      <p>
        <UiText>Subscribe to</UiText> — Page: <span className="font-mono">messages, message_echoes, feed</span> · Instagram: <span className="font-mono">messages</span> ·
        WhatsApp: <span className="font-mono">messages, smb_message_echoes</span>
      </p>
    </div>
  );
}

function IntegrationCard({ definition, state, view }: { definition: IntegrationDefinition; state: IntegrationState; view: IntegrationsView }) {
  const say = useUiWords();
  const { steadfastWebhookUrl } = view;
  const queryClient = useQueryClient();
  const { confirm, dialog } = useConfirmDialog();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  /** A webhook token generated in this visit stays visible after saving, so its Notify URL can still be copied. */
  const [savedToken, setSavedToken] = useState<string | null>(null);
  const [savedVerifyToken, setSavedVerifyToken] = useState<string | null>(null);
  const fieldState = (key: string) => state.fields.find((f) => f.key === key)!;
  const anyUnreadable = state.fields.some((f) => f.unreadable);

  const onSaved = (view: IntegrationsView) => {
    queryClient.setQueryData(QUERY_KEY, view);
    void queryClient.invalidateQueries({ queryKey: ["provider-capabilities"] });
  };
  const save = useMutation({
    mutationFn: settingsApi.updateIntegrations,
    onSuccess: (view, values) => {
      onSaved(view);
      if (values.STEADFAST_WEBHOOK_TOKEN !== undefined) setSavedToken(values.STEADFAST_WEBHOOK_TOKEN);
      if (values.META_WEBHOOK_VERIFY_TOKEN !== undefined) setSavedVerifyToken(values.META_WEBHOOK_VERIFY_TOKEN);
      setDraft({});
      toast.success(fill(say("{name} saved"), { name: say(definition.name) }));
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save")),
  });
  const generateKeys = useMutation({
    mutationFn: settingsApi.generateWebPushKeys,
    onSuccess: (view) => {
      onSaved(view);
      toast.success("New web-push keys saved");
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't generate keys")),
  });

  const changed = Object.entries(draft).filter(([key, value]) => {
    const current = fieldState(key);
    return definition.fields.find((f) => f.key === key)?.kind === "secret" ? value.trim() !== "" : value.trim() !== (current.value ?? "");
  });

  async function remove(key: string, label: string) {
    const ok = await confirm(fill(say("Remove the {field} saved for {name}?"), { field: say(label), name: say(definition.name) }), {
      title: "Remove saved value",
      confirmLabel: "Remove",
      details: fieldState(key).source === "dashboard" ? <p className="text-xs text-fg-muted"><UiText>If the server has its own value, that one applies again.</UiText></p> : undefined,
    });
    if (ok) save.mutate({ [key]: null });
  }

  async function regenerateKeys() {
    const hasKeys = fieldState("WEB_PUSH_PUBLIC_KEY").source !== "none";
    if (hasKeys) {
      const ok = await confirm("Customers who already turned on notifications will stop receiving them until they turn them on again.", {
        title: "Replace web-push keys?",
        confirmLabel: "Replace keys",
      });
      if (!ok) return;
    }
    generateKeys.mutate();
  }

  const status = anyUnreadable ? (
    <Badge variant="warning" dot><UiText>Needs re-entry</UiText></Badge>
  ) : state.configured ? (
    <Badge variant="success" dot><UiText>Connected</UiText></Badge>
  ) : state.fields.some((f) => f.source !== "none") ? (
    <Badge variant="warning" dot><UiText>Incomplete</UiText></Badge>
  ) : (
    <Badge variant="neutral"><UiText>Not set up</UiText></Badge>
  );

  const webhookToken = draft.STEADFAST_WEBHOOK_TOKEN?.trim() || savedToken;

  return (
    <li className="ui-card">
      {dialog}
      <div className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium text-fg"><UiText>{definition.name}</UiText></p>
            {status}
          </div>
          <p className="mt-0.5 text-xs text-fg-muted"><UiText>{definition.description}</UiText></p>
        </div>
        <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-controls={`integration-${definition.id}`} onClick={() => setOpen((v) => !v)}>
          {open ? "Close" : state.configured ? "Edit" : "Set up"}
        </Button>
      </div>

      {open && (
        <form
          id={`integration-${definition.id}`}
          className="space-y-4 border-t border-line-subtle p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (changed.length) save.mutate(Object.fromEntries(changed.map(([k, v]) => [k, v.trim()])));
          }}
        >
          {/* A path in the other company's own panel stays as that panel writes it. */}
          <p className="text-xs text-fg-muted"><UiText>Where to find these</UiText>: {definition.docsHint.includes(" › ") ? definition.docsHint : say(definition.docsHint)}</p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {definition.fields.filter((field) => !field.ownPage).map((field) => {
              const current = fieldState(field.key);
              const id = `int-${field.key}`;
              const note = sourceNote(say, current, field.kind === "secret");
              const value = draft[field.key] ?? (field.kind === "secret" ? "" : (current.value ?? ""));
              const set = (next: string) => setDraft((d) => ({ ...d, [field.key]: next }));
              return (
                <Field key={field.key} htmlFor={id} label={field.label} required={field.required} hint={[field.help && say(field.help), note].filter(Boolean).join(" ") || undefined}>
                  {field.kind === "select" ? (
                    <Select id={id} value={value || field.options![0]!.value} onChange={(e) => set(e.target.value)}>
                      {field.options!.map((o) => (
                        <option key={o.value} value={o.value}>
                          {say(o.label)}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <Input
                      id={id}
                      type={field.kind === "secret" ? "password" : "text"}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={field.kind === "secret" && current.source !== "none" ? "••••••••" : field.placeholder}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                    />
                  )}
                </Field>
              );
            })}
          </div>

          {definition.id === "steadfast" && (
            <div className="rounded-lg bg-surface-muted p-3 text-xs text-fg-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-fg"><UiText>Notify URL for the Steadfast panel</UiText></p>
                <Button type="button" size="sm" variant="ghost" onClick={() => setDraft((d) => ({ ...d, STEADFAST_WEBHOOK_TOKEN: randomToken() }))}>
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  Generate token
                </Button>
              </div>
              <p className="mt-1 break-all font-mono text-xs text-fg">
                {steadfastWebhookUrl}
                {webhookToken || say("<your token>")}
              </p>
              {webhookToken ? (
                <Button
                  type="button"
                  size="sm"
                  variant="link"
                  className="mt-1 text-xs"
                  onClick={() => navigator.clipboard.writeText(`${steadfastWebhookUrl}${webhookToken}`).then(() => toast.success("Notify URL copied"), () => toast.error("Couldn't copy"))}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  {draft.STEADFAST_WEBHOOK_TOKEN ? "Copy URL — save, then paste it in Steadfast" : "Copy URL"}
                </Button>
              ) : (
                <p className="mt-1"><UiText>The saved token stays hidden. Generate a new one to see the full URL.</UiText></p>
              )}
            </div>
          )}

          {definition.id === "meta-app" && (
            <MetaWebhookHelp
              url={view.metaWebhookUrl}
              token={draft.META_WEBHOOK_VERIFY_TOKEN?.trim() || savedVerifyToken}
              unsaved={Boolean(draft.META_WEBHOOK_VERIFY_TOKEN?.trim())}
              onGenerate={() => setDraft((d) => ({ ...d, META_WEBHOOK_VERIFY_TOKEN: randomToken() }))}
            />
          )}

          {definition.id === "meta-messages" && state.configured && <ImportPastChats />}

          {definition.id === "whatsapp" &&
            (() => {
              const appId = view.integrations.find((i) => i.id === "meta-app")?.fields.find((f) => f.key === "META_APP_ID")?.value;
              const configId = fieldState("WHATSAPP_SIGNUP_CONFIG_ID").value;
              return appId && configId ? (
                <ConnectWhatsApp appId={appId} configId={configId} onConnected={onSaved} />
              ) : (
                <p className="rounded-lg bg-surface-muted p-3 text-xs text-fg-muted">
                  <UiText>To connect your number in one step, save the App ID (Meta app card) and the Embedded Signup configuration ID here — a
                  Connect WhatsApp button then appears.</UiText>
                </p>
              );
            })()}

          {definition.id === "webpush" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-muted p-3 text-xs text-fg-muted">
              <p><UiText>Creates a new key pair for this store.</UiText></p>
              <Button type="button" size="sm" variant="ghost" loading={generateKeys.isPending} onClick={regenerateKeys}>
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                Generate keys
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {definition.fields
                .filter((f) => fieldState(f.key).source === "dashboard" || fieldState(f.key).unreadable)
                .map((f) => (
                  <Button key={f.key} type="button" size="sm" variant="link" className="text-xs text-fg-muted" disabled={save.isPending} onClick={() => remove(f.key, f.label)}>
                    {fill(say("Remove {name}"), { name: say(f.label) })}
                  </Button>
                ))}
            </div>
            <div className="flex items-center gap-3">
              {changed.length > 0 && !save.isPending && <span className="text-xs text-fg-subtle"><UiText>Unsaved changes</UiText></span>}
              <Button type="submit" size="sm" disabled={!changed.length} loading={save.isPending}>
                Save
              </Button>
            </div>
          </div>
        </form>
      )}
    </li>
  );
}

/** Settings › Integrations: every third-party service the store talks to, with its credentials saved per store. */
/** Needs attention first, then connected, then not set up (design wave D8): what to act on leads each group. */
function integrationRank(state: IntegrationState): 0 | 1 | 2 {
  if (state.fields.some((f) => f.unreadable)) return 0;
  if (state.configured) return 1;
  return state.fields.some((f) => f.source !== "none") ? 0 : 2;
}

export function IntegrationsPane() {
  const say = useUiWords();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: QUERY_KEY, queryFn: settingsApi.getIntegrations });

  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label={say("Loading integrations")}>
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[72px] w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="ui-card p-4 text-sm">
        <p className="text-danger-fg"><UiText>Couldn&apos;t load the integrations.</UiText></p>
        <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  const shown = data.integrations.filter((s) => INTEGRATIONS.some((i) => i.id === s.id));
  const counts = [0, 0, 0];
  for (const s of shown) counts[integrationRank(s)]! += 1;
  const summary = [
    counts[1] ? `${counts[1]} connected` : null,
    counts[0] ? `${counts[0]} need${counts[0] === 1 ? "s" : ""} attention` : null,
    counts[2] ? `${counts[2]} not set up` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-6 max-sm:space-y-4">
      {summary.length > 0 && (
        <p className="text-sm font-medium text-fg" data-testid="integrations-summary">
          <UiText>{summary.join(" · ")}</UiText>
        </p>
      )}
      <p className="max-w-2xl text-sm text-fg-muted">
        <UiText>Keys are stored encrypted for this store only and are never shown again after saving. A value saved here takes effect right away and replaces any
        value set on the server.</UiText>
      </p>
      {GROUPS.map((group) => {
        const rankOf = (id: string) => {
          const s = data.integrations.find((x) => x.id === id);
          return s ? integrationRank(s) : 3;
        };
        const definitions = INTEGRATIONS.filter((i) => i.group === group).sort((a, b) => rankOf(a.id) - rankOf(b.id));
        return (
          <FormSection key={group} title={INTEGRATION_GROUP_LABELS[group]}>
            <ul className="space-y-3">
              {definitions.map((definition) => {
                const state = data.integrations.find((s) => s.id === definition.id);
                return state ? <IntegrationCard key={definition.id} definition={definition} state={state} view={data} /> : null;
              })}
            </ul>
          </FormSection>
        );
      })}
      <ServiceKeysSection />
    </div>
  );
}
