/** How many SMS a text is billed as. Plain English letters fit 160 in one SMS (153 each when it takes more); one Bangla
 * letter, or anything else outside the basic phone alphabet, makes it 70 (67 each). */
const BASIC = new Set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà");
/** In the basic alphabet, but each takes the room of two letters. */
const DOUBLE = new Set("^{}\\[~]|€\f");

export function smsLength(text: string): { letters: number; messages: number; unicode: boolean } {
  let basic = 0;
  let unicode = false;
  for (const ch of text) {
    if (BASIC.has(ch)) basic += 1;
    else if (DOUBLE.has(ch)) basic += 2;
    else unicode = true;
  }
  const letters = unicode ? text.length : basic;
  const [one, more] = unicode ? [70, 67] : [160, 153];
  return { letters, messages: letters === 0 ? 0 : letters <= one ? 1 : Math.ceil(letters / more), unicode };
}
