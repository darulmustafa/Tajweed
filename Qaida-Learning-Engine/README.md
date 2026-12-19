# Qaida Learning Engine — structure

এই folder-এ পুরোনো analyzer নয়, কায়দা-ভিত্তিক নতুন learning path-এর কাঠামো রাখা হয়েছে। এর লক্ষ্য: হরফ ও ধ্বনি থেকে শুরু করে ধাপে ধাপে শব্দ এবং আয়াত পর্যন্ত যাওয়া।

## এখন কী আছে

- `data/curriculum.json` — prerequisite-সহ ১১টি শেখার ধাপের প্রস্তাবিত outline।
- `data/letters-01.json` — চারটি আলাদা হরফ চেনার প্রথম visual lesson; নাম/পাঠ শিক্ষক-যাচাই বাকি, কোনো audio নেই।
- `data/lesson-template.json` — হরকতের পরের draft lesson-এর data shape; এটি শিক্ষক-অনুমোদিত পাঠ বা audio detector নয়।
- `modules/curriculum.js` — curriculum ও lesson structure যাচাই, stage dependency এবং পরের উপলভ্য ধাপ নির্ধারণ।
- `tests/run.js` — curriculum schema/order/prerequisite-এর পরীক্ষা।
- repository root-এর `index.html` — ধাপগুলো দেখানোর starter page।

## প্রস্তাবিত পাঠক্রম

1. হরফ ও তার আলাদা/সংযুক্ত রূপ
2. মাখরাজ ও হরফের স্বতন্ত্র ধ্বনি
3. ফাতহা, কাসরা, দম্মা
4. তানউইন
5. সুকুন / জযম
6. তাশদীদ / শাদ্দাহ
7. মদ্দ
8. বর্ণ জোড়া ও ছোট শব্দ
9. কলকলা, গুন্নাহ, নুন/মীম সাকিনাহসহ নিয়ম
10. ওয়াকফ ও ওয়াসল
11. শব্দ ও নিয়মকে আয়াতের সঙ্গে মেলানো

এটি কোনো নির্দিষ্ট কায়দা বইয়ের হুবহু অনুলিপি নয়। ক্রম, উদাহরণ, তাশকিল ও হাফসের নির্দিষ্ট tariq একজন যোগ্য শিক্ষক দিয়ে পর্যালোচনা করতে হবে।

## Audio assessment-এর পরের স্তর

প্রতি lesson item-এর জন্য পরে যোগ করতে হবে:

- প্রত্যাশিত আরবি হরফ/হরকত/ধ্বনি ও নিয়মের অবস্থান;
- একই prompt-এর সঠিক ও নির্দিষ্ট ভুলসহ recitation sample;
- audio-র target শব্দ/অক্ষর এবং সম্ভব হলে start/end timestamp;
- reviewer-এর label: `correct`, নির্দিষ্ট `error`, বা `uncertain`;
- অনুমতি, পাঠের riwayah/tariq এবং recording conditions।

একটি কণ্ঠ দিয়ে ব্যক্তিগত prototype শুরু করা যাবে। কিন্তু ৮০–৯০% লক্ষ্য দাবি করার আগে আলাদা, teacher-labeled test set-এ প্রতিটি ধাপ/নিয়মের ফল মাপতে হবে; অন্য পাঠকদের ক্ষেত্রেও সেই লক্ষ্য চাইলে তাদের audio-ও test set-এ থাকতে হবে। এখন audio analysis বা Tajweed error detection চালু নেই।
