/** The browser inside the Facebook, Instagram, Messenger or TikTok app, or another Android app's web view, told by its
 * user agent. Google refuses to sign anyone in there ("disallowed_useragent"). */
export function isInAppBrowser(userAgent: string): boolean {
  return /FBAN|FBAV|FB_IAB|Instagram|musical_ly|BytedanceWebview|TikTok|; wv\)/i.test(userAgent);
}
