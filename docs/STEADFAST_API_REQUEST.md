# Steadfast-এর কাছে API অনুরোধ (চিঠির খসড়া)

মালিক এটি Steadfast-এর merchant support / key account manager-এর কাছে পাঠাবেন।
নিচের "চিঠি" অংশটুকু কপি করে ইমেইল বা WhatsApp-এ দিন। দোকানের নাম ও merchant ID নিজে বসিয়ে দেবেন।

---

## চিঠি

বিষয়: Merchant API-তে কয়েকটি endpoint যোগ করার অনুরোধ

সম্মানিত Steadfast টিম,

আমরা প্রতিদিন আপনাদের API দিয়ে পার্সেল বুক করি, স্ট্যাটাস আনি এবং webhook নিই।
এগুলো খুব ভালো চলছে। কিন্তু নিচের কাজগুলো এখনো API-তে নেই, তাই প্রতিবার আমাদের
টিমকে আলাদা করে panel-এ ঢুকতে হয়। দিনে অনেক পার্সেল থাকলে এতে ভুল ও দেরি দুটোই হয়।
নিচের endpoint-গুলো দিলে আমরা নিজেদের সিস্টেম থেকেই কাজগুলো করতে পারব:

1. **COD amount বদলানো**: `POST /update_cod` (consignment_id, নতুন cod_amount, কারণ)।
   গ্রাহকের সঙ্গে দাম ঠিক হলে এখন panel-এ গিয়ে হাতে বদলাতে হয়।
2. **ঠিকানা / ফোন / নাম / নোট বদলানো**: `POST /update_consignment`।
   এই পরিবর্তনগুলো আপনাদের `consignment_update` webhook-এ আসে, কিন্তু আমাদের দিক থেকে পাঠানোর উপায় নেই।
3. **পার্সেল বাতিল করা** (pickup-এর আগে): `POST /cancel_order`।
4. **Rider-এর cancel request মেনে নেওয়া বা না করা**: `POST /cancel_request/{id}/approve|reject`।
   `cancel_request` webhook আমরা পাই; সিদ্ধান্তটাও API দিয়ে দিতে চাই।
5. **Approval pending পার্সেল approve করা**: `POST /approve/{consignment_id}`।
6. **Return list accept করা**: `POST /return_list/{id}/accept`।
   আমরা প্রতিটি ফেরত পার্সেল scan করে মিলিয়ে নিই। scan শেষ হলে লিস্টটা নিজেরাই accept করতে চাই।
7. **Payout request (withdraw)**: `POST /payment_request` (amount)।
   এখন balance ও payment-এর অবস্থা API-তে দেখা যায়, কিন্তু টাকা তোলার অনুরোধ panel থেকেই করতে হয়।
   চাইলে এটি শুধু আগে থেকে ঠিক করা bank বা MFS account-এ যাবে, অথবা OTP দিয়ে নিশ্চিত করা হবে, এমন শর্তও দিতে পারেন।
8. **Payment-এর ভেতরের তালিকা**: `GET /payments/{id}`-এ প্রতিটি consignment-এর
   collected amount, delivery charge ও COD charge আলাদা করে দেওয়া। এতে আমাদের হিসাব পুরোপুরি মিলে যাবে।

নিরাপত্তার জন্য এগুলো আলাদা permission হিসেবে দিলেও আমাদের আপত্তি নেই
(যেমন: শুধু COD/cancel-এর জন্য একটি আলাদা API key)।

আমাদের দোকান: ____________  Merchant ID: ____________

ধন্যবাদ।

---

## কেন দরকার (আমাদের নিজেদের নোট)

- Asif Zone-এ গত ৩০ দিনে ২৫টি অর্ডারে collected ≠ total (প্রায় ৳২৩ হাজার)। COD বদল API দিয়ে হলে এই অমিল দরজাতেই কমবে।
- Return list সবসময় আমাদের scan-এর **আগে** accept হয়ে আসে (১২টির মধ্যে ১২টিই)। তাই এখন সিস্টেম লিস্ট ধরে রাখে আর কোন পার্সেল scan হয়নি তা দেখায়। accept API এলে উল্টোভাবে করা যাবে: আগে scan, তারপর accept।
- API না আসা পর্যন্ত সিস্টেম কাজটা panel-এ তৈরি করে রাখে ("Open in Steadfast", নতুন amount কপি করা থাকে)। Steadfast বদল দেখালে কাজটা নিজে থেকেই বন্ধ হয়ে যায়।
