/** A `mailto:` link the page's CDN leaves alone.
 *
 * Cloudflare's "Email Address Obfuscation" rewrites every address it finds in the HTML into a `/cdn-cgi/l/email-protection`
 * link plus a decoder script. Our Content-Security-Policy refuses that script, so without JavaScript the footer read
 * "[email protected]", and with it React found text it had not rendered and threw a hydration error (#418) on every page
 * that shows the store's address (live, 2026-12-20). Cloudflare skips anything between `<!--email_off-->` markers; React
 * cannot write an HTML comment, so the link is written as markup. The address comes from the store's own settings and
 * is escaped here all the same.
 *
 * `children` is not accepted on purpose: the visible text is the address itself, or `label` (also escaped). */
export function EmailLink({ email, label, className }: { email: string; label?: string; className?: string }) {
  const href = `mailto:${email}`;
  const html = `<!--email_off--><a href="${escapeHtml(href)}"${className ? ` class="${escapeHtml(className)}"` : ""}>${escapeHtml(label ?? email)}</a><!--/email_off-->`;
  // `contents`: the wrapper takes no box of its own, so the link lays out exactly as a bare <a> did.
  return <span className="contents" data-email-link suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Just the address as text, for a link whose markup can't be written by hand (a card with an icon). Its `href` may still
 * be rewritten by the CDN — that link keeps working — but the visible text is no longer swapped under React. */
export function EmailText({ email, className }: { email: string; className?: string }) {
  const html = `<!--email_off-->${escapeHtml(email)}<!--/email_off-->`;
  return <span className={className} data-email-text suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
