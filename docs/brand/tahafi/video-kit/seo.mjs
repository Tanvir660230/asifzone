// Writes <video>-SEO.md next to the output video: titles, descriptions, tags for YouTube / Facebook / Instagram / TikTok,
// with per-platform UTM links (backlinks to tahafi.com). Text comes from the project JSON's "seo" block:
//   "seo": { "hook": "...", "yt": "YouTube title", "fb": "Facebook title", "campaign": "haven_sl_export5" }
// usage: node seo.mjs projects/<name>.json
import fs from 'node:fs';
import path from 'node:path';
const C = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const S = C.seo; if (!S) throw new Error('project has no "seo" block');
const fsl = /full-sleeve/i.test(C.product.name);
const lp = fsl ? 'https://tahafi.com/lp/haven-full-sleeve' : 'https://tahafi.com/lp/haven-sleeveless';
const cat = fsl ? 'https://tahafi.com/category/full-sleeve-jackets' : 'https://tahafi.com/category/sleeveless-jackets';
const slug = fsl ? 'haven-full-sleeve-jacket' : 'haven-sleeveless-jacket';
const colours = C.colors.list.map(c => c.name);
const sizes = C.size.rows.map(r => r[0]);
const bn = (n) => String(n).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[d]);
const sizeRange = `${sizes[0]}–${sizes[sizes.length - 1]}`;
const u = (src) => `${lp}?utm_source=${src}&utm_medium=video&utm_campaign=${S.campaign}`;
const kind = fsl ? 'ফুল স্লিভ জ্যাকেট' : 'কটি-স্টাইল স্লিভলেস জ্যাকেট';
const feats = [
  '৩-লেয়ার বন্ডেড ফেব্রিক (ইমপোর্টেড)',
  'বৃষ্টি আর কুয়াশায় ওয়াটারপ্রুফ: পানি পড়লে গড়িয়ে যায়',
  'ভেতরে নরম শেরপা লোম: প্রচণ্ড শীতেও উষ্ণ',
  fsl ? 'স্মুথ জিপার, দুই পাশে দুইটা পকেট আর ভেতরে আরেকটি পকেট' : 'স্মুথ জিপার, দুই পাশে দুইটা পকেট আর বুকে জিপার পকেট',
  `${bn(colours.length)}টি রঙ: ${colours.join(', ')}`,
  `সাইজ ${sizes.join(', ')} (ওজন আর উচ্চতা জানালে সঠিক সাইজ বলে দেব)`,
];
const tags = fsl
  ? 'winter jacket price in bangladesh, jacket price in bd, full sleeve jacket bd, waterproof jacket bangladesh, শীতের জ্যাকেট, জ্যাকেট, ছেলেদের জ্যাকেট, men\'s winter jacket bd, sherpa jacket, panjabi jacket, tahafi, tahafi haven, haven full sleeve jacket, online shopping bd cash on delivery'
  : 'sleeveless jacket price in bangladesh, sleeveless jacket bd, koti jacket, কটি, শীতের জ্যাকেট, শীতের পোশাক, waterproof jacket bangladesh, sherpa jacket, panjabi koti, winter jacket for men bd, men\'s vest bangladesh, tahafi, tahafi haven, haven sleeveless jacket, online shopping bd cash on delivery';
const hashtags = fsl ? '#WinterJacket #শীতেরজ্যাকেট #FullSleeveJacket #Tahafi #WaterproofJacket' : '#SleevelessJacket #শীতেরজ্যাকেট #কটি #Tahafi #WinterJacketBD';
const search = fsl ? 'Winter jacket price in Bangladesh' : 'Sleeveless jacket price in Bangladesh';
const video = path.basename(C.out);
const md = `# ${C.product.name} (${C.name.split('-')[0]}): আপলোডের টাইটেল, ডেসক্রিপশন ও ট্যাগ

ভিডিও: \`${video}\` (4K স্কয়ার)

প্রতিটা প্ল্যাটফর্মের লিংকে আলাদা \`utm\` ট্যাগ আছে। এতে ওয়েবসাইটে বোঝা যাবে কোন প্ল্যাটফর্ম থেকে ভিজিটর আর অর্ডার আসছে।

---

## YouTube

**Title:**
\`\`\`
${S.yt}
\`\`\`

**Description:**
\`\`\`
${S.hook} Tahafi ${C.product.name}: প্রিমিয়াম ${kind}।

${feats.map(f => '✔ ' + f).join('\n')}

🛒 অর্ডার করুন (১ টাকাও অগ্রিম লাগবে না, ক্যাশ অন ডেলিভারি, সারা দেশে ডেলিভারি):
${u('youtube')}

সব রঙ: ${cat}?utm_source=youtube&utm_medium=video&utm_campaign=${S.campaign}
WhatsApp: ${C.brand.phone}
ওয়েবসাইট: https://tahafi.com

ডেলিভারি ম্যানের সামনে পরে, চেক করে তারপর পেমেন্ট করুন।

👇 কমেন্টে লিখুন: কোন রঙটা নেবেন, আর আপনার উচ্চতা ও ওজন কত? সঠিক সাইজ বলে দেব।

${hashtags}
\`\`\`

**Tags:**
\`\`\`
${tags}
\`\`\`

**সেটিংস:** ভাষা বাংলা · Howto & Style · লোকেশন Dhaka, Bangladesh · থাম্বনেইল দিন হুক ফ্রেম অথবা পানি ঢালার ফ্রেম।
> চ্যানেলের ফোন ভেরিফিকেশন না হলে ডেসক্রিপশনের লিংক ক্লিক করা যায় না।

---

## Facebook

**Title:**
\`\`\`
${S.fb}
\`\`\`

**Caption:**
\`\`\`
${S.hook} 🧥

Tahafi ${C.product.name}
• ৩-লেয়ার বন্ডেড ফেব্রিক
• বৃষ্টি আর কুয়াশায় ওয়াটারপ্রুফ
• ভেতরে নরম শেরপা লোম
• ${bn(colours.length)}টি রঙ · ${sizeRange}

✅ ১ টাকাও অগ্রিম লাগবে না
✅ ডেলিভারি ম্যানের সামনে পরে, চেক করে তারপর পেমেন্ট
✅ সারা দেশে ক্যাশ অন ডেলিভারি

অর্ডার: ${u('facebook')}
WhatsApp: ${C.brand.phone}

কোন রঙটা আপনার পছন্দ? কমেন্টে জানান 👇

${hashtags}
\`\`\`
লোকেশন Dhaka, Bangladesh। বাটন: "Send WhatsApp message" অথবা "Shop now"।

---

## Instagram

**Caption:**
\`\`\`
${S.fb} 🧥
${S.hook}

ওয়াটারপ্রুফ · ভেতরে নরম শেরপা লোম · ৩-লেয়ার ফেব্রিক
${bn(colours.length)}টি রঙ: ${colours.join(', ')} · সাইজ ${sizeRange}
১ টাকাও অগ্রিম নয় · সারা দেশে ক্যাশ অন ডেলিভারি

অর্ডার: বায়োর লিংক অথবা WhatsApp ${C.brand.phone}
tahafi.com

কোন রঙটা আপনার? 👇

${hashtags.toLowerCase()}
\`\`\`
বায়োর লিংক: \`${u('instagram')}\`। ক্রপে **Original (1:1)** বেছে নিন। লোকেশন Dhaka।

---

## TikTok

**Caption:**
\`\`\`
${S.hook} 🧥 ${search}. ${bn(colours.length)}টি রঙ, ${sizeRange}। ১ টাকাও অগ্রিম নয়, ডেলিভারিতে চেক করে পেমেন্ট। অর্ডার: tahafi.com বা WhatsApp ${C.brand.phone}। কোন রঙ নেবেন? 👇 ${hashtags.toLowerCase()}
\`\`\`
TikTok-এ ক্যাপশনের লিংক ক্লিক করা যায় না। প্রোফাইলের ওয়েবসাইট ঘরে \`${u('tiktok')}\` দিন। লোকেশন Dhaka।

---

## প্রতিটা রঙের সরাসরি লিংক (পিন করা কমেন্ট বা স্টোরিতে)

| রঙ | লিংক |
|---|---|
${C.colors.list.map(c => `| ${c.name} | https://tahafi.com/product/${slug}-${c.name.toLowerCase().replace(/\s+/g, '-')} |`).join('\n')}
`;
const outFile = C.out.replace(/-4k\.mp4$/i, '-SEO.md');
fs.writeFileSync(outFile, md);
console.log('wrote', outFile);
