# কায়দা থেকে আয়াত — Tajweed Learning Engine

এই branch-এ প্রকল্পটি **কায়দার বুনিয়াদি থেকে নতুন করে সাজানো হচ্ছে**। শিক্ষার ক্রম হবে:

**হরফ → মাখরাজ → হরকত → বর্ণ জোড়া → সুকুন/শাদ্দাহ → মদ্দ → তাজবিদের নিয়ম → শব্দ → আয়াত**

## বর্তমান অবস্থা

এখন আছে curriculum কাঠামো এবং আলাদা হরফের নাম/আকৃতি চেনার একটি ছোট visual lesson। এই quiz লেখা দেখে হরফ চেনা পরীক্ষা করে; তিলাওয়াত, উচ্চারণ বা মাখরাজ শোনে না। কোনো Tajweed detector, audio score বা ৮০–৯০% accuracy claim নেই। আগের acoustic-reference demo ও test console এই নতুন শুরুর অংশ নয়।

## চালিয়ে দেখুন

`index.html` খুলুন, অথবা কোনো static HTTP server দিয়ে repository root পরিবেশন করুন। Curriculum data আছে `Qaida-Learning-Engine/data/curriculum.json`-এ।

Curriculum কাঠামোর পরীক্ষা চালান:

```bash
node Qaida-Learning-Engine/tests/run.js
```

## বাস্তব audio assessment তৈরির জন্য

প্রতিটি পাঠে teacher-reviewed উদাহরণ, প্রত্যাশিত হরফ/হরকত, নিয়মের অবস্থান এবং সঠিক/ভুল label লাগবে। Audio detector পরে ধাপে ধাপে যোগ হবে। ৮০–৯০% লক্ষ্য কেবল আলাদা teacher-labeled test set-এ মাপার পর বলা হবে।
