/** What to send a customer whose confirmation call went unanswered. Bangla, like every message to a customer. */
export interface UnansweredCallMessage {
  whatsapp: string;
  sms: string;
  /** Both carry the link where the customer confirms the order themselves. */
  hasLink: boolean;
}

/** `confirmLink` is null when the store has the link off or the order can't be confirmed there. The SMS with a link stays
 * under two Bangla parts (134 characters), because each part is paid for. */
export function unansweredCallMessage(p: { storeName: string; customerName: string; orderNumber: string; confirmLink: string | null }): UnansweredCallMessage {
  const name = p.customerName.trim();
  const hello = `আসসালামু আলাইকুম${name ? ` ${name}` : ""}, ${p.storeName} থেকে বলছি।`;
  const called = `আপনার অর্ডার ${p.orderNumber} কনফার্ম করতে কল করেছিলাম।`;
  if (p.confirmLink) {
    return {
      whatsapp: [hello, `${called} অর্ডারটি নিতে চাইলে এই লিংকে চাপ দিয়ে কনফার্ম করুন:`, p.confirmLink, "কোনো প্রশ্ন থাকলে এখানেই লিখুন।"].join("\n"),
      sms: `${p.storeName}: অর্ডার ${p.orderNumber} নিয়ে কল করেছিলাম। কনফার্ম করতে চাপুন: ${p.confirmLink}`,
      hasLink: true,
    };
  }
  const firstName = name.split(/\s+/)[0];
  return {
    whatsapp: [hello, `${called} সুবিধামতো সময়ে কল ব্যাক করুন, বা এখানেই লিখুন।`].join("\n"),
    sms: `${p.storeName}: ${firstName ? `${firstName}, ` : ""}${called} সুবিধামতো সময়ে কল ব্যাক করুন।`,
    hasLink: false,
  };
}
