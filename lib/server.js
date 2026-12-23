'use strict';
/* لؤلؤ لطب الأسنان — zero-dependency Node backend (library module).
   Local:  node server.js  (thin entry in project root, PORT env optional)
   Vercel: api/index.js re-exports `handler` from this file as a serverless
           function; static files in public/ are served by Vercel directly.
   Keeping the logic in lib/ (not a root server.js the platform may pick
   up as a catch-all entrypoint with an unexpected export shape) plus a
   total try/catch around the handler prevents FUNCTION_INVOCATION_FAILED.
   Storage: if SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set, the whole
           system state lives in Supabase Postgres (table clinic_state,
           see supabase-clinic.sql) so bookings/admin edits survive
           serverless restarts. Otherwise data/db.json is used locally
           (on Vercel without Supabase that falls back to /tmp — EPHEMERAL,
           data WILL be lost; see README). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'public');
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const USE_SUPABASE = !!(SUPABASE_URL && SUPABASE_KEY);
const DATA_FILE = process.env.DATA_FILE || (process.env.VERCEL && !USE_SUPABASE
  ? '/tmp/clinic-db.json'
  : path.join(ROOT, 'data', 'db.json'));
if (process.env.VERCEL && !USE_SUPABASE) {
  console.warn('[clinic] WARNING: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set — ' +
    'using ephemeral /tmp storage. Bookings, patients and integration keys WILL be lost. ' +
    'Set both env vars in Vercel (see README).');
}

const uid = (p) => p + '_' + crypto.randomBytes(6).toString('hex');
const nowISO = () => new Date().toISOString();
const hashPass = (salt, pass) => crypto.createHash('sha256').update(salt + ':' + pass).digest('hex');
const DAY = 86400000;
function dateStr(d) { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); }
function addDays(n) { return dateStr(Date.now() + n * DAY); }
const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function fmtDate(ds) {
  const d = new Date(ds + 'T12:00:00');
  return AR_DAYS[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
}
function fmtTime(t) {
  let [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'مساءً' : 'صباحًا';
  h = h % 12 || 12;
  return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
}
const cleanPhone = (p) => String(p || '').replace(/[^\d+]/g, '');
const cleanText = (v, max) => String(v || '').replace(/[<>\u0000-\u001f\u007f]/g, '').trim().slice(0, max || 300);

/* Best-effort per-IP rate limiting (per serverless instance): slows down
   admin password guessing, booking spam and booking-code probing.
   Limits are generous for real patients sharing one network. */
const rateBuckets = new Map();
function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || (req.socket && req.socket.remoteAddress) || 'unknown';
}
function attempts(req, key, windowMs) {
  const now = Date.now();
  const id = key + ':' + clientIp(req);
  const arr = (rateBuckets.get(id) || []).filter((t) => now - t < windowMs);
  rateBuckets.set(id, arr);
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) if (!v.length || now - v[v.length - 1] > windowMs) rateBuckets.delete(k);
  }
  return arr;
}
const tooMany = (req, key, limit, windowMs) => attempts(req, key, windowMs).length >= limit;
function recordAttempt(req, key, windowMs) { attempts(req, key, windowMs).push(Date.now()); }
function clearAttempts(req, key) { rateBuckets.delete(key + ':' + clientIp(req)); }
const rateMsg = 'محاولات كتير في وقت قصير، استنى شوية وحاول تاني.';

function waLink(phone, text) {
  let p = cleanPhone(phone).replace(/^\+/, '');
  if (p.startsWith('0')) p = '20' + p.slice(1);
  return 'https://wa.me/' + p + '?text=' + encodeURIComponent(text);
}

/* ---------------- Seed ---------------- */
function seed() {
  const salt = crypto.randomBytes(8).toString('hex');
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@lulu.dental';
  const adminPass = process.env.ADMIN_PASSWORD || 'Lulu@2026';
  const img = (name) => '/img/' + name;
  const doctors = [
    { id: 'doc1', name: 'د. أحمد سامي', title: 'استشاري زراعة وتركيبات الأسنان', specialty: 'زراعة وتركيبات', exp: 14, rating: 4.9, reviews: 612, photo: img('doc1.svg'), bio: 'ماجستير زراعة الأسنان، خبرة في الزراعة الفورية والتركيبات الثابتة على الزرعات بتصميم رقمي كامل.', phone: '01039266807', days: [6, 0, 1, 2, 3, 4], start: '14:00', end: '22:00', slot: 45, active: true, offDates: [] },
    { id: 'doc2', name: 'د. سارة محمود', title: 'أخصائية تقويم الأسنان', specialty: 'تقويم', exp: 10, rating: 4.9, reviews: 438, photo: img('doc2.svg'), bio: 'تقويم معدني وشفاف للأطفال والكبار، وتخطيط رقمي لابتسامة متناسقة من أول زيارة.', phone: '01039266807', days: [6, 1, 3], start: '12:00', end: '20:00', slot: 30, active: true, offDates: [] },
    { id: 'doc3', name: 'د. كريم عادل', title: 'أخصائي علاج جذور وحشو تجميلي', specialty: 'علاج جذور', exp: 9, rating: 4.8, reviews: 356, photo: img('doc3.svg'), bio: 'علاج جذور بالمجهر في جلسة واحدة غالبًا، وحشوات تجميلية بلون السن الطبيعي.', phone: '01039266807', days: [0, 2, 4], start: '15:00', end: '22:00', slot: 45, active: true, offDates: [] },
    { id: 'doc4', name: 'د. نورهان علي', title: 'أخصائية طب أسنان الأطفال والتجميل', specialty: 'أطفال وتجميل', exp: 8, rating: 5.0, reviews: 521, photo: img('doc4.svg'), bio: 'تعامل هادئ مع الأطفال، وتبييض وقشرة تجميلية بتصميم ابتسامة رقمي قبل التنفيذ.', phone: '01039266807', days: [6, 0, 1, 2, 3, 4], start: '11:00', end: '19:00', slot: 30, active: true, offDates: [] },
  ];
  const services = [
    { id: 'srv1', name: 'زراعة الأسنان', desc: 'زرعة سويسرية/ألمانية بضمان، مع تركيبة زيركون وتصميم رقمي، وإمكانية الزراعة الفورية بعد الخلع في الحالات المناسبة.', price: 15000, priceNote: 'تبدأ من', duration: 60, icon: 'implant', category: 'جراحة', active: true, featured: true },
    { id: 'srv2', name: 'تقويم الأسنان', desc: 'تقويم معدني أو شفاف بخطة علاج واضحة ومتابعة شهرية، وتقسيط على مدة العلاج.', price: 18000, priceNote: 'تبدأ من / بالتقسيط', duration: 30, icon: 'braces', category: 'تقويم', active: true, featured: true },
    { id: 'srv3', name: 'ابتسامة هوليوود (قشرة)', desc: 'قشرة إيماكس رفيعة بتصميم ابتسامة رقمي تشوفه قبل التنفيذ، للون وشكل متناسق مع ملامحك.', price: 4500, priceNote: 'للضرس الواحد', duration: 45, icon: 'smile', category: 'تجميل', active: true, featured: true },
    { id: 'srv4', name: 'تبييض الأسنان بالليزر', desc: 'تبييض آمن على المينا في جلسة واحدة، نتيجة أفتح بدرجات واضحة مع تعليمات محافظة.', price: 2500, priceNote: 'جلسة كاملة', duration: 45, icon: 'sparkle', category: 'تجميل', active: true, featured: false },
    { id: 'srv5', name: 'علاج الجذور بالمجهر', desc: 'تنظيف وحشو قنوات الجذر بدقة المجهر، غالبًا في جلسة واحدة ومن غير ألم.', price: 3000, priceNote: 'تبدأ من', duration: 45, icon: 'root', category: 'علاج', active: true, featured: false },
    { id: 'srv6', name: 'الحشو التجميلي', desc: 'حشو بلون السن الطبيعي يعيد الشكل والوظيفة، بمواد ألمانية عالية الجودة.', price: 900, priceNote: 'تبدأ من', duration: 30, icon: 'fill', category: 'علاج', active: true, featured: false },
    { id: 'srv7', name: 'تركيبات وتيجان زيركون', desc: 'تاج زيركون بلا معدن، شكل طبيعي وقوة تحمل عالية، ببصمة رقمية من غير عجينة.', price: 4000, priceNote: 'للضرس الواحد', duration: 45, icon: 'crown', category: 'تركيبات', active: true, featured: false },
    { id: 'srv8', name: 'تنظيف وتلميع وإزالة جير', desc: 'إزالة جير وتصبغات بالموجات فوق الصوتية وتلميع، مع فحص شامل وخطة وقاية.', price: 700, priceNote: 'جلسة كاملة', duration: 30, icon: 'clean', category: 'وقاية', active: true, featured: false },
    { id: 'srv9', name: 'طب أسنان الأطفال', desc: 'كشف وحشو وفلورايد وخلع لبني بتعامل هادئ يخلي طفلك يحب زيارة الدكتور.', price: 400, priceNote: 'الكشف', duration: 30, icon: 'kid', category: 'أطفال', active: true, featured: false },
    { id: 'srv10', name: 'خلع وجراحة ضرس العقل', desc: 'خلع جراحي آمن بتصوير ثلاثي الأبعاد عند الحاجة، وتعليمات ومتابعة بعد الجراحة.', price: 1500, priceNote: 'تبدأ من', duration: 45, icon: 'surgery', category: 'جراحة', active: true, featured: false },
  ];
  const patientsSeed = [
    ['منى عبد الرحمن', '01011112222', 34, 'أنثى', 'حساسية بنسلين', 'ألم في الضرس العلوي الأيمن عند المضغ'],
    ['محمود الشاذلي', '01022223333', 41, 'ذكر', 'سكر نوع ثاني', 'متابعة زرعة وتركيبة نهائية'],
    ['هبة مصطفى', '01033334444', 27, 'أنثى', '', 'تبييض قبل مناسبة'],
    ['يوسف إبراهيم', '01044445555', 9, 'ذكر', '', 'تسوس ضرس لبني'],
    ['ريم خالد', '01055556666', 23, 'أنثى', '', 'استشارة تقويم شفاف'],
    ['طارق حسن', '01066667777', 52, 'ذكر', 'ضغط مرتفع', 'ضرس عقل مدفون يسبب ألمًا متقطعًا'],
    ['دينا سامح', '01077778888', 31, 'أنثى', '', 'حشو تجميلي لأسنان أمامية'],
    ['عمر فاروق', '01088889999', 38, 'ذكر', '', 'تنظيف دوري وفحص شامل'],
  ];
  const patients = patientsSeed.map((p, i) => ({
    id: 'pat' + (i + 1), name: p[0], phone: p[1], email: '', age: p[2], gender: p[3],
    allergies: p[4], conditions: '', notes: '', seed: true, createdAt: nowISO(),
    visits: [], plan: [],
  }));
  patients[1].plan = [{ id: uid('pl'), title: 'زراعة ضرس سفلي أيمن + تاج زيركون', steps: ['زرع الزرعة', 'فترة الالتحام', 'تركيب الدعامة والتاج'], done: 1, total: 3 }];
  patients[4].plan = [{ id: uid('pl'), title: 'تقويم شفاف — 18 مرحلة', steps: ['مسح رقمي', 'استلام المراحل', 'متابعات شهرية', 'مثبت نهائي'], done: 1, total: 4 }];
  patients[0].visits = [{ id: uid('v'), date: addDays(-21), doctor: 'د. كريم عادل', service: 'علاج الجذور بالمجهر', note: 'تم علاج الجذر، يحتاج تاج حماية خلال شهر.', seed: true }];

  const bk = (i, pat, doc, srv, off, time, status, complaint) => ({
    id: 'bk' + i, code: 'LULU-' + (1000 + i), patientId: patients[pat].id, patientName: patients[pat].name,
    phone: patients[pat].phone, doctorId: doc, serviceId: srv, date: addDays(off), time, status,
    complaint, notes: '', source: 'seed', seed: true, createdAt: nowISO(),
  });
  const bookings = [
    bk(1, 0, 'doc3', 'srv7', 0, '16:30', 'confirmed', 'تركيب تاج بعد علاج الجذر'),
    bk(2, 1, 'doc1', 'srv1', 0, '18:00', 'confirmed', 'متابعة زرعة وقياس للتركيبة'),
    bk(3, 2, 'doc4', 'srv4', 1, '13:00', 'pending', 'تبييض قبل فرح أختي بأسبوع'),
    bk(4, 3, 'doc4', 'srv9', 1, '15:00', 'confirmed', 'ألم ضرس لبني بالليل'),
    bk(5, 4, 'doc2', 'srv2', 2, '14:00', 'confirmed', 'استلام مراحل التقويم الشفاف'),
    bk(6, 5, 'doc1', 'srv10', 3, '17:15', 'pending', 'ضرس عقل بيوجعني كل فترة'),
    bk(7, 6, 'doc3', 'srv6', -2, '17:15', 'completed', 'حشو تجميلي سن أمامي'),
    bk(8, 7, 'doc4', 'srv8', -5, '12:00', 'completed', 'تنظيف دوري'),
    bk(9, 2, 'doc4', 'srv8', -9, '12:30', 'no_show', 'تنظيف وتلميع'),
  ];
  const invoices = [
    { id: 'inv1', number: 'INV-1001', patientId: 'pat7', patientName: 'دينا سامح', bookingId: 'bk7', items: [{ name: 'حشو تجميلي', qty: 1, price: 900 }], total: 900, paid: 900, status: 'paid', date: addDays(-2), seed: true },
    { id: 'inv2', number: 'INV-1002', patientId: 'pat2', patientName: 'محمود الشاذلي', bookingId: 'bk2', items: [{ name: 'زراعة أسنان — دفعة أولى', qty: 1, price: 15000 }], total: 15000, paid: 9000, status: 'partial', date: addDays(-14), seed: true },
    { id: 'inv3', number: 'INV-1003', patientId: 'pat5', patientName: 'ريم خالد', bookingId: 'bk5', items: [{ name: 'تقويم شفاف — قسط شهري', qty: 1, price: 1500 }], total: 1500, paid: 0, status: 'unpaid', date: addDays(2), seed: true },
  ];
  const automations = [
    { id: 'au1', key: 'patient_confirm', name: 'رسالة تأكيد الحجز للمريض', desc: 'واتساب فور إتمام الحجز فيها الموعد والدكتور والعنوان.', enabled: true, timing: 'فور الحجز', template: 'أهلًا {name} 🌿 تم استلام حجزك في {clinic}.\nالخدمة: {service}\nالدكتور: {doctor}\nالموعد: {date} الساعة {time}\nرقم الحجز: {code}\nالعنوان: {address}\nلو حابب تعدّل أو تلغي رد علينا هنا.' },
    { id: 'au2', key: 'doctor_alert', name: 'تنبيه الدكتور بحالة جديدة', desc: 'رسالة للدكتور باسم المريض وموعد وحالته/شكواه.', enabled: true, timing: 'فور الحجز', template: 'حالة جديدة جايالك يا {doctor}: {name} — {service}، {date} الساعة {time}. الشكوى: {complaint}. رقم الحجز {code}.' },
    { id: 'au3', key: 'reminder_24h', name: 'تذكير قبل الموعد بيوم', desc: 'تذكير واتساب مع تأكيد/إلغاء/تأجيل.', enabled: true, timing: 'قبل الموعد بـ 24 ساعة', template: 'أهلًا {name}، بنفكرك بموعدك بكرة في {clinic} مع {doctor} الساعة {time} ({service}). رد بـ «تأكيد» للحضور أو «تأجيل» لو الوقت مش مناسب.' },
    { id: 'au4', key: 'ai_call_confirm', name: 'مكالمة AI لتأكيد الموعد', desc: 'مكالمة صوتية لطيفة قبل الموعد بيوم لتأكيد الحضور أو إعادة الجدولة.', enabled: true, timing: 'قبل الموعد بيوم — 6 مساءً', template: 'أهلًا أستاذ/ة {name}، مع حضرتك مساعد {clinic} الذكي. بنتصل نأكد موعد حضرتك مع {doctor} {date} الساعة {time} لخدمة {service}. هل الموعد مناسب لحضرتك؟ لو تحب تأجل، قولّي اليوم المناسب وأنا أظبطه لحضرتك.' },
    { id: 'au5', key: 'followup', name: 'متابعة بعد العلاج', desc: 'رسالة اطمئنان وتعليمات بعد إتمام الزيارة.', enabled: true, timing: 'بعد الزيارة بـ 24 ساعة', template: 'أهلًا {name}، نتمنى تكون أحسن النهاردة بعد زيارة {clinic}. لو فيه ألم غير معتاد أو سؤال عن التعليمات رد علينا هنا، و{doctor} هيتابع معاك.' },
    { id: 'au6', key: 'ai_call_followup', name: 'مكالمة AI للمتابعة بعد العلاج', desc: 'مكالمة اطمئنان قصيرة بعد الجراحة/الزراعة/علاج الجذور.', enabled: true, timing: 'بعد الزيارة بيوم', template: 'أهلًا {name}، مع حضرتك {clinic}. بنطمن على حضرتك بعد زيارة امبارح مع {doctor}. الألم عامل ايه النهاردة؟ ولو فيه أي حاجة مضايقاك، هبلغ الدكتور فورًا.' },
    { id: 'au7', key: 'review', name: 'طلب تقييم بعد الزيارة', desc: 'رابط تقييم جوجل بعد زيارة ناجحة، والشكوى تروح للإدارة الأول.', enabled: true, timing: 'بعد الزيارة بيومين', template: 'شكرًا لثقتك في {clinic} يا {name} 💚 رأيك يهمنا، قيّم تجربتك من هنا: {reviewUrl} ولو أي حاجة ما عجبتكش قولنا هنا الأول وهنحلها.' },
    { id: 'au8', key: 'recall', name: 'تذكير تنظيف دوري / جلسة تالية', desc: 'تنبيه بعد 6 شهور للتنظيف، أو قبل جلسة الباقة التالية.', enabled: true, timing: 'كل 6 شهور / قبل الجلسة', template: 'أهلًا {name}، عدى وقت على آخر تنظيف في {clinic}. حابين نحجز لك موعد تنظيف وفحص دوري؟ رد علينا وهنقترح أقرب مواعيد فاضية.' },
    { id: 'au9', key: 'waitlist', name: 'قائمة الانتظار تملأ الموعد الملغي', desc: 'أول ما موعد يتلغي، أول مريض منتظر لنفس الدكتور يوصله عرض الموعد.', enabled: true, timing: 'عند إلغاء أي موعد', template: 'أهلًا {name}، فضي موعد مع {doctor} {date} الساعة {time} في {clinic}. لو يناسبك رد بـ «احجز» وهنثبته لحضرتك فورًا.' },
    { id: 'au10', key: 'no_show', name: 'إعادة حجز بعد عدم الحضور', desc: 'رسالة لطيفة ومكالمة إعادة جدولة بعد no-show.', enabled: true, timing: 'بعد الموعد بـ 3 ساعات', template: 'أهلًا {name}، وحشتنا في {clinic} النهاردة وافتقدنا حضورك لموعد {service}. تحب نحجز لك موعد بديل قريب؟ رد علينا باليوم المناسب.' },
  ];
  return {
    settings: {
      clinicName: 'لؤلؤ لطب الأسنان', clinicNameEn: 'LULU DENTAL', tagline: 'ابتسامة تليق بيك، من غير ألم ومن غير انتظار',
      phone: '0103 926 6807', whatsapp: '201039266807', email: 'hello@lulu.dental',
      address: 'شارع التسعين، التجمع الخامس، القاهرة الجديدة — بجوار الجامعة الأمريكية',
      hoursText: 'السبت – الخميس: 11 صباحًا – 10 مساءً · الجمعة إجازة',
      mapUrl: 'https://maps.google.com/?q=New+Cairo', reviewUrl: 'https://g.page/r/lulu-dental/review',
      admin: { email: adminEmail, salt, passHash: hashPass(salt, adminPass) },
      integrations: {
        calls: { enabled: false, provider: '', apiKey: '', apiSecret: '', callerId: '', voiceId: '', language: 'ar-EG', webhookUrl: '', webhookSecret: '', baseUrl: '' },
        whatsapp: { enabled: false, token: '', phoneNumberId: '', wabaId: '', clinicNumber: '', webhookVerifyToken: '' },
        sms: { enabled: false, provider: '', apiKey: '', apiSecret: '', senderId: '' },
        payments: { enabled: false, provider: 'paymob', apiKey: '', secretKey: '', integrationId: '', hmacSecret: '', publicKey: '', mode: 'test', webhookUrl: '' },
        email: { enabled: false, provider: 'resend', host: '', port: '587', user: '', pass: '', apiKey: '', fromEmail: '' },
        ai: { enabled: false, provider: 'openai', apiKey: '', model: '' },
        google: { enabled: false, calendarId: '', calendarApiKey: '', mapsApiKey: '', analyticsId: '', pixelId: '' },
        storage: { enabled: false, databaseUrl: '', storageUrl: '', storageKey: '' },
      },
      integrationTests: {},
    },
    doctors, services, patients, bookings, invoices,
    packages: [
      { id: 'pkg1', patientId: 'pat5', patientName: 'ريم خالد', name: 'تقويم شفاف — 18 مرحلة', totalSessions: 18, usedSessions: 4, price: 27000, expiry: addDays(240), seed: true },
      { id: 'pkg2', patientId: 'pat3', patientName: 'هبة مصطفى', name: 'باقة تبييض + تنظيف ×2', totalSessions: 2, usedSessions: 1, price: 3200, expiry: addDays(90), seed: true },
    ],
    messages: [], calls: [], automations,
    waitlist: [
      { id: 'wl1', name: 'سارة نبيل', phone: '01099990000', doctorId: 'doc1', serviceId: 'srv1', date: addDays(1), note: 'عايزة أقرب موعد زراعة', status: 'waiting', seed: true, createdAt: nowISO() },
    ],
    content: {
      offers: [
        { id: 'of1', title: 'كشف + أشعة + تنظيف', oldPrice: 1600, price: 999, note: 'لأول زيارة، شامل خطة علاج مكتوبة', until: 'لفترة محدودة' },
        { id: 'of2', title: 'تبييض ليزر + تنظيف وتلميع', oldPrice: 3200, price: 2499, note: 'جلسة واحدة، نتيجة في نفس اليوم', until: 'لفترة محدودة' },
        { id: 'of3', title: 'زراعة سويسرية بالتقسيط', oldPrice: 18000, price: 15000, note: 'مقدم 40% والباقي على 6 شهور بدون فوائد', until: 'لفترة محدودة' },
      ],
      testimonials: [
        { id: 't1', name: 'منى عبد الرحمن', service: 'علاج جذور', stars: 5, text: 'كنت مرعوبة من علاج الجذور، خلص في جلسة واحدة ومن غير ما أحس بحاجة. التذكير والمكالمة قبل الموعد فرقوا معايا جدًا.', photo: img('pat1.svg') },
        { id: 't2', name: 'محمود الشاذلي', service: 'زراعة أسنان', stars: 5, text: 'زرعت ضرسين بعد سنين تأجيل. الخطة والسعر كانوا واضحين من الأول، والمتابعة بعد الجراحة بمكالمة ورسائل طمنتني.', photo: img('pat2.svg') },
        { id: 't3', name: 'ريم خالد', service: 'تقويم شفاف', stars: 5, text: 'شفت شكل ابتسامتي قبل ما أبدأ، وكل مرحلة بتوصلي في معادها مع تذكير. تجربة منظمة ومريحة.', photo: img('pat3.svg') },
        { id: 't4', name: 'هبة مصطفى', service: 'تبييض ليزر', stars: 5, text: 'عملت التبييض قبل فرح أختي، النتيجة طبيعية ومش مبالغ فيها، والحجز والتأكيد كله على واتساب في دقايق.', photo: img('pat4.svg') },
      ],
      faqs: [
        { id: 'f1', q: 'الحجز بيتم ازاي وبيوصلني تأكيد؟', a: 'اختار الخدمة والدكتور والموعد الفاضي من الموقع، وهيوصلك تأكيد فوري على واتساب برقم الحجز، وتذكير قبل الموعد بيوم ومكالمة تأكيد لطيفة من مساعدنا الذكي. تقدر تأكد أو تأجل أو تلغي من نفس الرسالة.' },
        { id: 'f2', q: 'الزراعة بتوجع؟ وبتاخد وقت قد ايه؟', a: 'الزراعة بتتم بتخدير موضعي ومن غير ألم أثناء الإجراء. الزرعة بتلتحم بالعظم خلال 2–3 شهور، وفي حالات مناسبة ممكن تركيب مؤقت في نفس اليوم. الخطة والمدة بتتحدد بعد الأشعة ثلاثية الأبعاد.' },
        { id: 'f3', q: 'فيه تقسيط على التقويم والزراعة؟', a: 'أيوه، التقويم بالتقسيط على مدة العلاج، والزراعة مقدم 40% والباقي على 6 شهور بدون فوائد. السعر النهائي بيتكتب في خطة العلاج قبل ما تبدأ.' },
        { id: 'f4', q: 'التبييض آمن على المينا؟', a: 'بنستخدم تركيزات آمنة مع حماية اللثة، والنتيجة بتختلف حسب طبيعة التصبغات. لو عندك حساسية أو حشوات أمامية، الدكتور هيقولك الأنسب في الكشف.' },
        { id: 'f5', q: 'بتتعاملوا مع الأطفال من سن كام؟', a: 'من أول ظهور الأسنان اللبنية للفحص والفلورايد، وبأسلوب هادئ وتدريجي. وولي الأمر بيوصله تقرير الزيارة وتعليمات العناية على واتساب.' },
        { id: 'f6', q: 'لو لغيت موعدي أو حصل ظرف؟', a: 'رد على رسالة التأكيد أو كلمنا، وهنأجل لك لأقرب موعد مناسب. الموعد الملغي بيروح تلقائيًا لأول مريض في قائمة الانتظار.' },
      ],
      gallery: [
        { id: 'g1', title: 'ابتسامة قشرة إيماكس', img: img('smile.svg') },
        { id: 'g2', title: 'غرفة علاج مجهزة رقميًا', img: img('clinic.svg') },
        { id: 'g3', title: 'تعقيم بمعايير أوروبية', img: img('sterilize.svg') },
        { id: 'g4', title: 'فحص وتصميم ابتسامة', img: img('hero.svg') },
      ],
    },
    counters: { booking: 1010, invoice: 1004 },
  };
}

/* ---------------- DB ----------------
   One state document for the whole clinic. On Supabase every API request
   reloads the fresh row first (never trust a warm instance's memory) and
   writes back with an optimistic-concurrency guard on updated_at: if
   another instance saved in between, the write matches 0 rows, we reload
   and transparently re-run the request against the fresh state instead
   of silently overwriting the other instance's booking/edit. A failed
   Supabase call surfaces as a clear 503 — success is never faked. */
let db = null;
let loadedUpdatedAt = null;   // updated_at of the row `db` was loaded from
let saveConflict = false;     // set by saveDB() when the guard trips

function dbUnavailable() {
  return { code: 503, msg: 'قاعدة البيانات مش متاحة حاليًا، فمقدرناش نحفظ أو نقرأ البيانات. حاول تاني بعد لحظات، ولو المشكلة استمرت راجع ربط Supabase في إعدادات الاستضافة.' };
}
async function supabaseREST(method, query, body, prefer) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  let r;
  try {
    r = await fetch(SUPABASE_URL + '/rest/v1/clinic_state' + query, {
      method,
      signal: ctl.signal,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: 'Bearer ' + SUPABASE_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    console.error('[clinic] Supabase unreachable:', e && e.name);
    throw dbUnavailable();
  } finally { clearTimeout(t); }
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { /* non-JSON error page */ }
  if (!r.ok) {
    console.error('[clinic] Supabase REST error, status', r.status);
    throw dbUnavailable();
  }
  return json;
}

/* ADMIN_EMAIL / ADMIN_PASSWORD env vars are the reference for the admin
   account: whenever they are set and differ from what is stored (e.g. the
   DB was seeded with the defaults before the vars were added), sync the
   stored email/password hash from them and persist. Without the vars the
   stored account is left untouched. A failed save (concurrency conflict)
   is not fatal: this request already sees the synced account in memory
   and the next request retries the persist. */
async function applyAdminEnv() {
  const email = String(process.env.ADMIN_EMAIL || '').trim();
  const pass = process.env.ADMIN_PASSWORD || '';
  if (!db || !db.settings || !db.settings.admin) return;
  const a = db.settings.admin;
  let changed = false;
  /* One-time migration of the trial clinic number to the official number.
     Only exact trial values are replaced, so a number Mohamed later sets
     himself in the admin is never overridden. Doctor alert numbers that
     still hold seed trial values move to the official number too. */
  if (['0100 123 4567', '01001234567', '+201001234567'].includes(String(db.settings.phone || '').trim())) {
    db.settings.phone = '0103 926 6807'; changed = true;
  }
  if (['201001234567', '+201001234567', '01001234567'].includes(String(db.settings.whatsapp || '').trim())) {
    db.settings.whatsapp = '201039266807'; changed = true;
  }
  for (const doc of db.doctors || []) {
    if (['01001234567', '01002345678', '01003456789', '01004567890'].includes(String(doc.phone || '').trim())) {
      doc.phone = '01039266807'; changed = true;
    }
  }
  if (email && email.toLowerCase() !== String(a.email || '').toLowerCase()) { a.email = email; changed = true; }
  if (pass && hashPass(a.salt || '', pass) !== a.passHash) {
    a.salt = crypto.randomBytes(8).toString('hex');
    a.passHash = hashPass(a.salt, pass);
    changed = true;
  }
  if (!changed) return;
  try {
    await saveDB();
    console.log('[clinic] settings synced (admin env vars and/or official clinic number migration)');
  } catch (e) {
    saveConflict = false;
    console.error('[clinic] admin env sync could not persist yet; will retry on next request');
  }
}

async function loadFreshDB() {
  if (!USE_SUPABASE) {
    if (!db) {
      try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
      catch (e) { db = seed(); await saveDB(); }
    }
    await applyAdminEnv();
    return;
  }
  const rows = await supabaseREST('GET', '?id=eq.main&select=data,updated_at');
  if (Array.isArray(rows) && rows.length && rows[0].data && rows[0].data.settings) {
    db = rows[0].data;
    loadedUpdatedAt = rows[0].updated_at;
    await applyAdminEnv();
    return;
  }
  if (Array.isArray(rows) && rows.length) throw dbUnavailable(); // row exists but malformed
  // First run ever: seed, insert-if-absent, then read back whoever won the race.
  const seeded = seed();
  await supabaseREST('POST', '?on_conflict=id',
    { id: 'main', data: seeded, updated_at: new Date().toISOString() },
    'resolution=ignore-duplicates,return=representation');
  const again = await supabaseREST('GET', '?id=eq.main&select=data,updated_at');
  if (!Array.isArray(again) || !again.length || !again[0].data || !again[0].data.settings) throw dbUnavailable();
  db = again[0].data;
  loadedUpdatedAt = again[0].updated_at;
  await applyAdminEnv();
}
async function saveDB() {
  if (!USE_SUPABASE) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DATA_FILE);
    return;
  }
  // Strictly increasing timestamp so the concurrency guard can never
  // compare equal across two saves inside the same millisecond.
  const prevMs = loadedUpdatedAt ? Date.parse(loadedUpdatedAt) : 0;
  const nextUpdatedAt = new Date(Math.max(Date.now(), prevMs + 1)).toISOString();
  const rows = await supabaseREST('PATCH',
    '?id=eq.main&updated_at=eq.' + encodeURIComponent(loadedUpdatedAt || ''),
    { data: db, updated_at: nextUpdatedAt },
    'return=representation');
  if (!Array.isArray(rows) || rows.length === 0) {
    // Another instance saved first — do NOT overwrite it. The request
    // wrapper reloads fresh state and re-runs this request.
    saveConflict = true;
    throw { code: 409, conflict: true, msg: 'البيانات اتحدثت من مكان تاني في نفس اللحظة، حاول تاني.' };
  }
  loadedUpdatedAt = rows[0].updated_at || nextUpdatedAt;
}
const byId = (arr, id) => arr.find((x) => x.id === id);
const doctorName = (id) => (byId(db.doctors, id) || {}).name || 'الدكتور';
const serviceName = (id) => (byId(db.services, id) || {}).name || 'الكشف';
function automation(key) { return db.automations.find((a) => a.key === key); }
function renderTpl(tpl, b) {
  const s = db.settings;
  return String(tpl || '')
    .replaceAll('{name}', b.patientName || '')
    .replaceAll('{doctor}', doctorName(b.doctorId))
    .replaceAll('{service}', serviceName(b.serviceId))
    .replaceAll('{date}', fmtDate(b.date))
    .replaceAll('{time}', fmtTime(b.time))
    .replaceAll('{clinic}', s.clinicName)
    .replaceAll('{code}', b.code || '')
    .replaceAll('{complaint}', b.complaint || 'كشف وتقييم')
    .replaceAll('{phone}', b.phone || '')
    .replaceAll('{email}', b.patientEmail || '')
    .replaceAll('{address}', s.address)
    .replaceAll('{reviewUrl}', s.reviewUrl || '');
}
function queueMessage(type, channel, to, toName, text, bookingId, scheduledFor) {
  const m = { id: uid('msg'), type, channel, to, toName, text, waLink: channel === 'whatsapp' ? waLink(to, text) : '', status: 'queued', bookingId: bookingId || '', scheduledFor: scheduledFor || nowISO(), createdAt: nowISO() };
  db.messages.unshift(m);
  return m;
}
function queueCall(type, b, scheduledFor, templateKey) {
  const au = automation(templateKey);
  if (!au || !au.enabled) return null;
  const c = { id: uid('call'), type, patientName: b.patientName, phone: b.phone, bookingId: b.id, doctorId: b.doctorId, script: renderTpl(au.template, b), status: 'scheduled', attempts: 0, notes: '', scheduledFor: scheduledFor || nowISO(), createdAt: nowISO() };
  db.calls.unshift(c);
  return c;
}
function onBookingCreated(b) {
  const doc = byId(db.doctors, b.doctorId);
  let au = automation('patient_confirm');
  if (au && au.enabled) queueMessage('patient_confirm', 'whatsapp', b.phone, b.patientName, renderTpl(au.template, b), b.id);
  au = automation('doctor_alert');
  if (au && au.enabled && doc) {
    let alertText = renderTpl(au.template, b);
    if (!alertText.includes(b.phone)) alertText += '\nرقم المريض: ' + b.phone + (b.patientEmail ? ' — الإيميل: ' + b.patientEmail : '');
    queueMessage('doctor_alert', 'whatsapp', doc.phone || db.settings.whatsapp, doc.name, alertText, b.id);
  }
  au = automation('reminder_24h');
  if (au && au.enabled) {
    const when = new Date(b.date + 'T' + b.time + ':00').getTime() - DAY;
    queueMessage('reminder_24h', 'whatsapp', b.phone, b.patientName, renderTpl(au.template, b), b.id, new Date(Math.max(when, Date.now())).toISOString());
  }
  const callWhen = new Date(b.date + 'T18:00:00').getTime() - DAY;
  queueCall('confirm', b, new Date(Math.max(callWhen, Date.now() + 3600000)).toISOString(), 'ai_call_confirm');
}
function onBookingStatus(b, status) {
  const s = db.settings;
  if (status === 'confirmed') {
    queueMessage('confirmed', 'whatsapp', b.phone, b.patientName,
      'أهلًا ' + b.patientName + ' 🌿 تم تأكيد موعدك في ' + s.clinicName + ' مع ' + doctorName(b.doctorId) + ' ' + fmtDate(b.date) + ' الساعة ' + fmtTime(b.time) + '. رقم الحجز ' + b.code + '. نستناك قبل الموعد بـ 10 دقايق.', b.id);
  }
  if (status === 'cancelled') {
    queueMessage('cancelled', 'whatsapp', b.phone, b.patientName,
      'أهلًا ' + b.patientName + '، تم إلغاء حجزك (' + b.code + ') في ' + s.clinicName + '. لو حابب موعد بديل رد علينا وهنقترح أقرب المواعيد.', b.id);
    const au = automation('waitlist');
    const w = db.waitlist.find((x) => x.status === 'waiting' && x.doctorId === b.doctorId);
    if (au && au.enabled && w) {
      const fake = { patientName: w.name, doctorId: b.doctorId, serviceId: w.serviceId || b.serviceId, date: b.date, time: b.time, code: '' };
      queueMessage('waitlist_offer', 'whatsapp', w.phone, w.name, renderTpl(au.template, fake), b.id);
      w.status = 'offered'; w.offeredBookingId = b.id;
    }
  }
  if (status === 'completed') {
    const pat = byId(db.patients, b.patientId);
    if (pat && !pat.visits.some((v) => v.bookingId === b.id)) {
      pat.visits.unshift({ id: uid('v'), bookingId: b.id, date: b.date, doctor: doctorName(b.doctorId), service: serviceName(b.serviceId), note: b.complaint || '' });
    }
    let au = automation('followup');
    if (au && au.enabled) queueMessage('followup', 'whatsapp', b.phone, b.patientName, renderTpl(au.template, b), b.id, new Date(Date.now() + DAY).toISOString());
    queueCall('followup', b, new Date(Date.now() + DAY).toISOString(), 'ai_call_followup');
    au = automation('review');
    if (au && au.enabled) queueMessage('review', 'whatsapp', b.phone, b.patientName, renderTpl(au.template, b), b.id, new Date(Date.now() + 2 * DAY).toISOString());
  }
  if (status === 'no_show') {
    const au = automation('no_show');
    if (au && au.enabled) queueMessage('no_show', 'whatsapp', b.phone, b.patientName, renderTpl(au.template, b), b.id);
    queueCall('rebook', b, new Date(Date.now() + 3 * 3600000).toISOString(), 'ai_call_confirm');
  }
}

/* ---------------- Booking logic ---------------- */
function slotsFor(doctorId, date) {
  const doc = byId(db.doctors, doctorId);
  if (!doc || !doc.active) return [];
  const d = new Date(date + 'T12:00:00');
  if (!doc.days.includes(d.getDay())) return [];
  if ((doc.offDates || []).includes(date)) return [];
  const out = [];
  const [sh, sm] = doc.start.split(':').map(Number);
  const [eh, em] = doc.end.split(':').map(Number);
  let cur = sh * 60 + sm; const end = eh * 60 + em;
  const taken = new Set(db.bookings.filter((b) => b.doctorId === doctorId && b.date === date && !['cancelled'].includes(b.status)).map((b) => b.time));
  const isToday = date === dateStr(Date.now());
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  while (cur + doc.slot <= end) {
    const t = String(Math.floor(cur / 60)).padStart(2, '0') + ':' + String(cur % 60).padStart(2, '0');
    out.push({ time: t, label: fmtTime(t), available: !taken.has(t) && !(isToday && cur <= nowMin + 30) });
    cur += doc.slot;
  }
  return out;
}
async function createBooking(input, source, accountPatient) {
  const name = accountPatient ? accountPatient.name : cleanText(input.patientName || input.name, 80);
  const phone = accountPatient ? cleanPhone(accountPatient.phone) : cleanPhone(input.phone);
  const { doctorId, serviceId, date, time } = input;
  if (name.length < 3) throw { code: 400, msg: 'اكتب اسم المريض بالكامل' };
  if (!/^(\+?20)?0?1[0125]\d{8}$/.test(phone.replace(/^\+/, ''))) throw { code: 400, msg: 'رقم موبايل مصري غير صحيح' };
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(input.email).trim())) throw { code: 400, msg: 'بريد إلكتروني غير صحيح' };
  if (source !== 'admin' && cleanText(input.complaint, 500).length < 2) throw { code: 400, msg: 'اكتب بتشتكي من ايه عشان الدكتور يعرف حالتك قبل الزيارة' };
  if (!byId(db.doctors, doctorId)) throw { code: 400, msg: 'اختار الدكتور' };
  if (!byId(db.services, serviceId)) throw { code: 400, msg: 'اختار الخدمة' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || date < dateStr(Date.now())) throw { code: 400, msg: 'اختار تاريخ صحيح' };
  const slot = slotsFor(doctorId, date).find((s) => s.time === time);
  if (!slot) throw { code: 400, msg: 'الموعد ده مش ضمن جدول الدكتور' };
  if (!slot.available) throw { code: 409, msg: 'الموعد ده اتحجز، اختار موعد تاني أو ادخل قائمة الانتظار' };
  let pat = accountPatient || db.patients.find((p) => cleanPhone(p.phone) === phone);
  if (!pat) {
    pat = { id: uid('pat'), name, phone, email: cleanText(input.email, 120), age: Math.max(0, Math.min(120, Number(input.age) || 0)) || '', gender: cleanText(input.gender, 20), allergies: cleanText(input.allergies, 200), conditions: cleanText(input.conditions, 200), notes: '', visits: [], plan: [], createdAt: nowISO() };
    db.patients.unshift(pat);
  } else if (input.allergies && !pat.allergies) pat.allergies = cleanText(input.allergies, 200);
  db.counters.booking += 1;
  const b = {
    id: uid('bk'), code: 'LULU-' + db.counters.booking, patientId: pat.id, patientName: name, phone,
    doctorId, serviceId, date, time, status: source === 'admin' ? 'confirmed' : 'pending',
    complaint: cleanText(input.complaint, 500), notes: cleanText(input.notes, 500),
    patientEmail: accountPatient ? (accountPatient.email || '') : cleanText(input.email, 120),
    accountId: accountPatient ? accountPatient.id : '',
    source: source || 'website', createdAt: nowISO(),
  };
  db.bookings.unshift(b);
  onBookingCreated(b);
  await saveDB();
  return b;
}
function publicBooking(b) {
  return { ...b, doctorName: doctorName(b.doctorId), serviceName: serviceName(b.serviceId), dateLabel: fmtDate(b.date), timeLabel: fmtTime(b.time) };
}

/* ---------------- HTTP ---------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  if (req._parsedBody !== undefined) return Promise.resolve(req._parsedBody);
  // Some hosts (Vercel) pre-parse the JSON body and consume the stream;
  // waiting for 'data'/'end' then would hang the request forever.
  if (req.body !== undefined && req.body !== null && req.body !== '') {
    try {
      req._parsedBody = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8'))
        : typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch (e) { return Promise.reject({ code: 400, msg: 'بيانات غير صحيحة' }); }
    return Promise.resolve(req._parsedBody);
  }
  if (req.readableEnded) { req._parsedBody = {}; return Promise.resolve(req._parsedBody); }
  return new Promise((resolve, reject) => {
    let data = '';
    const timer = setTimeout(() => { req._parsedBody = {}; resolve(req._parsedBody); }, 8000);
    req.on('data', (c) => { data += c; if (data.length > 2e6) { clearTimeout(timer); reject({ code: 413, msg: 'طلب كبير' }); } });
    req.on('end', () => { clearTimeout(timer); try { req._parsedBody = data ? JSON.parse(data) : {}; resolve(req._parsedBody); } catch (e) { reject({ code: 400, msg: 'بيانات غير صحيحة' }); } });
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}
/* Stateless admin token: expiry + HMAC. Works across serverless instances
   with no shared session store. Secret: SESSION_SECRET env if set, else the
   Supabase service key, else the admin password hash (so changing the admin
   password invalidates old tokens). The secret itself never leaves the server. */
function sessionSecret() {
  return process.env.SESSION_SECRET || SUPABASE_KEY || (db && db.settings.admin.passHash) || 'clinic-dev-secret';
}
function makeAdminToken() {
  const exp = String(Date.now() + 86400000);
  const sig = crypto.createHmac('sha256', sessionSecret()).update(exp + '.' + db.settings.admin.email).digest('hex');
  return exp + '.' + sig;
}
function isAdmin(req) {
  const token = req.headers['x-admin-token'] || (req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith('admin_token='))?.slice(12);
  if (!token || !db) return false;
  const dot = token.indexOf('.');
  if (dot < 1) return false;
  const exp = token.slice(0, dot);
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  const expect = crypto.createHmac('sha256', sessionSecret()).update(exp + '.' + db.settings.admin.email).digest('hex');
  const a = Buffer.from(token.slice(dot + 1));
  const b = Buffer.from(expect);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
/* ---- Patient accounts ----
   Passwords are salted+hashed, never returned. Token: expiry.patientId.HMAC,
   stateless like the admin token, 7-day expiry, HttpOnly cookie + header. */
function publicPatient(pat) {
  return { id: pat.id, name: pat.name, email: pat.email || '', phone: pat.phone, account: !!pat.account, createdAt: pat.createdAt || '' };
}
function makePatientToken(pat) {
  const exp = String(Date.now() + 7 * 86400000);
  const sig = crypto.createHmac('sha256', sessionSecret()).update(exp + '.' + pat.id + '.patient').digest('hex');
  return exp + '.' + pat.id + '.' + sig;
}
function patientFromReq(req) {
  const token = req.headers['x-patient-token'] || (req.headers.cookie || '').split(';').map((x) => x.trim()).find((x) => x.startsWith('patient_token='))?.slice(14);
  if (!token || !db) return null;
  const parts = String(token).split('.');
  if (parts.length !== 3) return null;
  const [exp, pid, sig] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now()) return null;
  const expect = crypto.createHmac('sha256', sessionSecret()).update(exp + '.' + pid + '.patient').digest('hex');
  const a = Buffer.from(sig); const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const pat = byId(db.patients, pid);
  return pat && pat.account ? pat : null;
}
function patientCookie(req, token, maxAge) {
  return 'patient_token=' + token + '; HttpOnly; Path=/; Max-Age=' + maxAge + '; SameSite=Lax' +
    (String(req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '');
}
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const validPhone = (p) => /^(\+?20)?0?1[0125]\d{8}$/.test(p.replace(/^\+/, '')) || /^\+\d{10,15}$/.test(p);
function sanitizePatient(pat) {
  const { passHash, passSalt, ...rest } = pat;
  return rest;
}
function publicSettings() {
  const s = db.settings;
  return { clinicName: s.clinicName, clinicNameEn: s.clinicNameEn, tagline: s.tagline, phone: s.phone, whatsapp: s.whatsapp, email: s.email, address: s.address, hoursText: s.hoursText, mapUrl: s.mapUrl, reviewUrl: s.reviewUrl };
}
const SECRET_KEYS = ['apiKey', 'apiSecret', 'token', 'secretKey', 'hmacSecret', 'pass', 'webhookSecret', 'webhookVerifyToken', 'calendarApiKey', 'mapsApiKey', 'storageKey', 'databaseUrl'];
const INTEGRATION_REQUIRED = {
  calls: ['provider', 'apiKey', 'callerId'],
  whatsapp: ['token', 'phoneNumberId'],
  sms: ['provider', 'apiKey', 'senderId'],
  payments: ['provider', 'apiKey', 'secretKey'],
  email: ['fromEmail'],
  ai: ['provider', 'apiKey'],
  google: [],
  storage: [],
};
function integrationStatus() {
  const out = {};
  for (const [svc, req] of Object.entries(INTEGRATION_REQUIRED)) {
    const cfg = (db.settings.integrations || {})[svc] || {};
    const missing = req.filter((k) => !cfg[k]);
    if (svc === 'email' && !cfg.apiKey && !(cfg.host && cfg.user && cfg.pass)) missing.push('apiKey أو بيانات SMTP');
    if (svc === 'google' && !cfg.calendarId && !cfg.analyticsId && !cfg.mapsApiKey) missing.push('calendarId أو analyticsId أو mapsApiKey');
    if (svc === 'storage' && !cfg.databaseUrl && !cfg.storageUrl) missing.push('databaseUrl أو storageUrl');
    const test = (db.settings.integrationTests || {})[svc];
    out[svc] = { enabled: !!cfg.enabled, configured: missing.length === 0, missing, connected: !!cfg.enabled && missing.length === 0, lastTest: test || null };
  }
  return out;
}
function maskedSettings() {
  const s = JSON.parse(JSON.stringify(db.settings));
  delete s.admin;
  for (const cfg of Object.values(s.integrations || {})) {
    for (const k of Object.keys(cfg)) {
      if (SECRET_KEYS.includes(k)) { cfg[k + 'Set'] = !!cfg[k]; cfg[k] = cfg[k] ? '••••••••' : ''; }
    }
  }
  s.adminEmail = db.settings.admin.email;
  s.integrationStatus = integrationStatus();
  return s;
}
function dashboard() {
  const today = dateStr(Date.now());
  const month = today.slice(0, 7);
  const active = db.bookings.filter((b) => b.status !== 'cancelled');
  const monthInv = db.invoices.filter((i) => (i.date || '').startsWith(month));
  const finished = db.bookings.filter((b) => ['completed', 'no_show'].includes(b.status));
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(-i);
    last7.push({ date: d, label: AR_DAYS[new Date(d + 'T12:00:00').getDay()], bookings: active.filter((b) => b.date === d).length, revenue: db.invoices.filter((x) => x.date === d).reduce((a, x) => a + (x.paid || 0), 0) });
  }
  const countBy = (arr, key, nameFn) => {
    const m = {};
    arr.forEach((x) => { m[x[key]] = (m[x[key]] || 0) + 1; });
    return Object.entries(m).map(([id, n]) => ({ id, name: nameFn(id), n })).sort((a, b) => b.n - a.n).slice(0, 5);
  };
  return {
    todayBookings: active.filter((b) => b.date === today).length,
    upcoming: active.filter((b) => b.date >= today && ['pending', 'confirmed'].includes(b.status)).length,
    pendingConfirm: db.bookings.filter((b) => b.status === 'pending').length,
    patients: db.patients.length,
    monthRevenue: monthInv.reduce((a, i) => a + (i.paid || 0), 0),
    outstanding: db.invoices.reduce((a, i) => a + Math.max(0, (i.total || 0) - (i.paid || 0)), 0),
    noShowRate: finished.length ? Math.round(100 * finished.filter((b) => b.status === 'no_show').length / finished.length) : 0,
    queuedMessages: db.messages.filter((m) => m.status === 'queued').length,
    scheduledCalls: db.calls.filter((c) => c.status === 'scheduled').length,
    waiting: db.waitlist.filter((w) => w.status === 'waiting').length,
    last7,
    topServices: countBy(active, 'serviceId', serviceName),
    topDoctors: countBy(active, 'doctorId', doctorName),
    integrations: integrationStatus(),
    todayList: active.filter((b) => b.date === today).sort((a, b) => a.time.localeCompare(b.time)).map(publicBooking),
  };
}
const COLLECTIONS = ['doctors', 'services', 'patients', 'invoices', 'packages', 'waitlist', 'messages', 'calls', 'automations'];

async function api(req, res, url) {
  const p = url.pathname;
  const method = req.method;
  try {
    if (p === '/api/health' && method === 'GET') {
      return sendJSON(res, 200, { ok: true, storage: USE_SUPABASE ? 'supabase' : 'file', persistent: USE_SUPABASE });
    }
    if (p === '/api/public/bootstrap' && method === 'GET') {
      return sendJSON(res, 200, {
        settings: publicSettings(),
        doctors: db.doctors.filter((d) => d.active).map(({ phone, ...d }) => d),
        services: db.services.filter((s) => s.active),
        content: db.content,
        stats: { patients: 12000, rating: 4.9, years: 14, implants: 3500 },
      });
    }
    if (p === '/api/availability' && method === 'GET') {
      const doctorId = url.searchParams.get('doctorId');
      const date = url.searchParams.get('date');
      if (!doctorId || !date) return sendJSON(res, 400, { error: 'اختار الدكتور والتاريخ' });
      return sendJSON(res, 200, { slots: slotsFor(doctorId, date), dateLabel: fmtDate(date) });
    }
    if (p === '/api/patient/register' && method === 'POST') {
      if (tooMany(req, 'register', 10, 3600000)) return sendJSON(res, 429, { error: rateMsg });
      recordAttempt(req, 'register', 3600000);
      const body = await readBody(req);
      const name = cleanText(body.name, 80);
      const email = String(body.email || '').trim().toLowerCase();
      const phone = cleanPhone(body.phone);
      const password = String(body.password || '');
      if (name.length < 3) return sendJSON(res, 400, { error: 'اكتب اسمك بالكامل' });
      if (!email) return sendJSON(res, 400, { error: 'الإيميل إجباري عشان تعمل حساب' });
      if (!validEmail(email)) return sendJSON(res, 400, { error: 'صيغة الإيميل غير صحيحة' });
      if (!phone) return sendJSON(res, 400, { error: 'رقم الفون إجباري عشان تعمل حساب' });
      if (!validPhone(phone)) return sendJSON(res, 400, { error: 'اكتب رقم فون صحيح (مصري أو دولي بصيغة +20…)' });
      if (password.length < 8) return sendJSON(res, 400, { error: 'كلمة السر 8 حروف على الأقل' });
      const byEmail = db.patients.find((x) => (x.email || '').toLowerCase() === email);
      const byPhone = db.patients.find((x) => cleanPhone(x.phone) === phone);
      if (byEmail && byEmail.account) return sendJSON(res, 409, { error: 'في حساب مسجل بالإيميل ده بالفعل، سجل دخولك بدل إنشاء حساب جديد.' });
      if (byPhone && byPhone.account) return sendJSON(res, 409, { error: 'في حساب مسجل برقم الفون ده بالفعل، سجل دخولك أو كلمنا لو نسيت كلمة السر.' });
      if (byEmail && byPhone && byEmail.id !== byPhone.id) return sendJSON(res, 409, { error: 'الإيميل والفون دول مربوطين بملفين مختلفين عندنا، كلمنا واتساب وهنظبطهالك.' });
      if (byPhone && byPhone.email && byPhone.email.toLowerCase() !== email) return sendJSON(res, 409, { error: 'رقم الفون ده مربوط بإيميل تاني في ملفك عندنا، سجل بالإيميل الأصلي أو كلمنا واتساب.' });
      // Link to the existing patient file (guest/seed record) instead of duplicating it.
      let pat = byEmail || byPhone;
      const salt = crypto.randomBytes(8).toString('hex');
      if (pat) {
        pat.name = name; pat.email = email; pat.phone = phone;
        pat.account = true; pat.passSalt = salt; pat.passHash = hashPass(salt, password);
        pat.accountCreatedAt = nowISO();
      } else {
        pat = { id: uid('pat'), name, phone, email, age: '', gender: '', allergies: '', conditions: '', notes: '', visits: [], plan: [], account: true, passSalt: salt, passHash: hashPass(salt, password), createdAt: nowISO(), accountCreatedAt: nowISO() };
        db.patients.unshift(pat);
      }
      await saveDB();
      const token = makePatientToken(pat);
      res.setHeader('Set-Cookie', patientCookie(req, token, 7 * 86400));
      return sendJSON(res, 201, { ok: true, token, patient: publicPatient(pat) });
    }
    if (p === '/api/patient/login' && method === 'POST') {
      if (tooMany(req, 'patient-login-fail', 5, 900000)) return sendJSON(res, 429, { error: 'محاولات دخول فاشلة كتير، استنى 15 دقيقة وحاول تاني أو كلمنا واتساب.' });
      const body = await readBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      const pat = db.patients.find((x) => x.account && (x.email || '').toLowerCase() === email);
      if (!pat || hashPass(pat.passSalt || '', String(body.password || '')) !== pat.passHash) {
        recordAttempt(req, 'patient-login-fail', 900000);
        return sendJSON(res, 401, { error: 'الإيميل أو كلمة السر غير صحيحة. لو نسيت كلمة السر، الاسترجاع بالبريد هيتفعل قريبًا — كلمنا واتساب وهنساعدك.' });
      }
      clearAttempts(req, 'patient-login-fail');
      const token = makePatientToken(pat);
      res.setHeader('Set-Cookie', patientCookie(req, token, 7 * 86400));
      return sendJSON(res, 200, { ok: true, token, patient: publicPatient(pat) });
    }
    if (p === '/api/patient/logout' && method === 'POST') {
      res.setHeader('Set-Cookie', patientCookie(req, '', 0));
      return sendJSON(res, 200, { ok: true });
    }
    if (p === '/api/patient/me' && method === 'GET') {
      const pat = patientFromReq(req);
      if (!pat) return sendJSON(res, 401, { error: 'سجل دخولك الأول', authRequired: true });
      const bookings = db.bookings.filter((b) => b.patientId === pat.id)
        .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).map(publicBooking);
      return sendJSON(res, 200, { patient: publicPatient(pat), bookings });
    }
    const patCancel = p.match(/^\/api\/patient\/bookings\/([^/]+)\/cancel$/);
    if (patCancel && method === 'POST') {
      const pat = patientFromReq(req);
      if (!pat) return sendJSON(res, 401, { error: 'سجل دخولك الأول', authRequired: true });
      const b = db.bookings.find((x) => x.id === patCancel[1] && x.patientId === pat.id);
      if (!b) return sendJSON(res, 404, { error: 'الحجز غير موجود في حسابك' });
      if (['completed', 'cancelled'].includes(b.status)) return sendJSON(res, 400, { error: 'الحجز ده لا يمكن إلغاؤه' });
      b.status = 'cancelled'; onBookingStatus(b, 'cancelled'); await saveDB();
      return sendJSON(res, 200, { booking: publicBooking(b) });
    }
    if (p === '/api/bookings' && method === 'POST') {
      const accountPatient = patientFromReq(req);
      if (!accountPatient) return sendJSON(res, 401, { error: 'سجل دخولك أو اعمل حساب الأول عشان تكمل الحجز', authRequired: true });
      if (tooMany(req, 'booking', 20, 3600000)) return sendJSON(res, 429, { error: rateMsg });
      recordAttempt(req, 'booking', 3600000);
      const b = await createBooking(await readBody(req), 'website', accountPatient);
      return sendJSON(res, 201, { booking: publicBooking(b), message: 'تم استلام حجزك، وهيوصلك تأكيد على واتساب.' });
    }
    if (p === '/api/waitlist' && method === 'POST') {
      if (tooMany(req, 'waitlist', 10, 3600000)) return sendJSON(res, 429, { error: rateMsg });
      recordAttempt(req, 'waitlist', 3600000);
      const body = await readBody(req);
      if (!body.name || cleanPhone(body.phone).length < 10) return sendJSON(res, 400, { error: 'اكتب الاسم ورقم الموبايل' });
      const w = { id: uid('wl'), name: cleanText(body.name, 80), phone: cleanPhone(body.phone), doctorId: body.doctorId || '', serviceId: body.serviceId || '', date: body.date || '', note: cleanText(body.note, 300), status: 'waiting', createdAt: nowISO() };
      db.waitlist.unshift(w); await saveDB();
      return sendJSON(res, 201, { ok: true, message: 'دخلت قائمة الانتظار، وهنكلمك أول ما يفضى موعد مناسب.' });
    }
    if (p === '/api/bookings/track' && method === 'GET') {
      if (tooMany(req, 'track', 30, 600000)) return sendJSON(res, 429, { error: rateMsg });
      recordAttempt(req, 'track', 600000);
      const phone = cleanPhone(url.searchParams.get('phone'));
      const code = (url.searchParams.get('code') || '').trim().toUpperCase();
      const b = db.bookings.find((x) => x.code === code && cleanPhone(x.phone) === phone);
      if (!b) return sendJSON(res, 404, { error: 'مش لاقيين حجز بالبيانات دي، راجع رقم الموبايل وكود الحجز' });
      return sendJSON(res, 200, { booking: publicBooking(b) });
    }
    if (p === '/api/bookings/cancel' && method === 'POST') {
      if (tooMany(req, 'cancel', 10, 3600000)) return sendJSON(res, 429, { error: rateMsg });
      recordAttempt(req, 'cancel', 3600000);
      const body = await readBody(req);
      const b = db.bookings.find((x) => x.code === String(body.code || '').trim().toUpperCase() && cleanPhone(x.phone) === cleanPhone(body.phone));
      if (!b) return sendJSON(res, 404, { error: 'الحجز غير موجود' });
      if (['completed', 'cancelled'].includes(b.status)) return sendJSON(res, 400, { error: 'الحجز ده لا يمكن إلغاؤه' });
      b.status = 'cancelled'; onBookingStatus(b, 'cancelled'); await saveDB();
      return sendJSON(res, 200, { booking: publicBooking(b) });
    }
    /* ---- Admin auth ---- */
    if (p === '/api/admin/login' && method === 'POST') {
      if (tooMany(req, 'login-fail', 5, 900000)) {
        return sendJSON(res, 429, { error: 'محاولات دخول فاشلة كتير، الحساب مقفول مؤقتًا 15 دقيقة.' });
      }
      const body = await readBody(req);
      const a = db.settings.admin;
      if (String(body.email || '').trim().toLowerCase() !== a.email.toLowerCase() || hashPass(a.salt, String(body.password || '')) !== a.passHash) {
        recordAttempt(req, 'login-fail', 900000);
        return sendJSON(res, 401, { error: 'بيانات الدخول غير صحيحة' });
      }
      clearAttempts(req, 'login-fail');
      const token = makeAdminToken();
      res.setHeader('Set-Cookie', 'admin_token=' + token + '; HttpOnly; Path=/; Max-Age=86400; SameSite=Lax' + (String(req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : ''));
      return sendJSON(res, 200, { ok: true, token });
    }
    if (p.startsWith('/api/admin/')) {
      if (!isAdmin(req)) return sendJSON(res, 401, { error: 'سجل دخول الأدمن الأول' });
      if (p === '/api/admin/logout' && method === 'POST') {
        // Stateless token: the client drops it; clear the cookie too.
        res.setHeader('Set-Cookie', 'admin_token=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax' + (String(req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : ''));
        return sendJSON(res, 200, { ok: true });
      }
      if (p === '/api/admin/dashboard' && method === 'GET') return sendJSON(res, 200, dashboard());
      if (p === '/api/admin/all' && method === 'GET') {
        return sendJSON(res, 200, {
          settings: maskedSettings(), doctors: db.doctors, services: db.services, patients: db.patients.map(sanitizePatient),
          bookings: db.bookings.map(publicBooking), invoices: db.invoices, packages: db.packages,
          messages: db.messages.slice(0, 200), calls: db.calls.slice(0, 200),
          automations: db.automations, waitlist: db.waitlist, content: db.content, dashboard: dashboard(),
        });
      }
      if (p === '/api/admin/bookings' && method === 'POST') {
        const b = await createBooking(await readBody(req), 'admin');
        return sendJSON(res, 201, { booking: publicBooking(b) });
      }
      const statusMatch = p.match(/^\/api\/admin\/bookings\/([^/]+)\/status$/);
      if (statusMatch && method === 'POST') {
        const body = await readBody(req);
        const b = byId(db.bookings, statusMatch[1]);
        if (!b) return sendJSON(res, 404, { error: 'الحجز غير موجود' });
        if (!['pending', 'confirmed', 'completed', 'cancelled', 'no_show'].includes(body.status)) return sendJSON(res, 400, { error: 'حالة غير صحيحة' });
        if (body.status === 'confirmed') {
          const clash = db.bookings.some((x) => x.id !== b.id && x.doctorId === b.doctorId && x.date === b.date && x.time === b.time && x.status !== 'cancelled');
          if (clash) return sendJSON(res, 409, { error: 'فيه حجز تاني في نفس الموعد' });
        }
        b.status = body.status;
        onBookingStatus(b, body.status);
        await saveDB();
        return sendJSON(res, 200, { booking: publicBooking(b) });
      }
      const rescheduleMatch = p.match(/^\/api\/admin\/bookings\/([^/]+)\/reschedule$/);
      if (rescheduleMatch && method === 'POST') {
        const body = await readBody(req);
        const b = byId(db.bookings, rescheduleMatch[1]);
        if (!b) return sendJSON(res, 404, { error: 'الحجز غير موجود' });
        const slot = slotsFor(b.doctorId, body.date).find((s) => s.time === body.time);
        if (!slot || (!slot.available && !(b.date === body.date && b.time === body.time))) return sendJSON(res, 409, { error: 'الموعد الجديد غير متاح' });
        b.date = body.date; b.time = body.time; b.status = 'confirmed';
        queueMessage('rescheduled', 'whatsapp', b.phone, b.patientName,
          'أهلًا ' + b.patientName + '، تم تعديل موعدك في ' + db.settings.clinicName + ' ليكون ' + fmtDate(b.date) + ' الساعة ' + fmtTime(b.time) + ' مع ' + doctorName(b.doctorId) + '. رقم الحجز ' + b.code + '.', b.id);
        await saveDB();
        return sendJSON(res, 200, { booking: publicBooking(b) });
      }
      if (p === '/api/admin/settings' && method === 'PUT') {
        const body = await readBody(req);
        const s = db.settings;
        ['clinicName', 'clinicNameEn', 'tagline', 'phone', 'whatsapp', 'email', 'address', 'hoursText', 'mapUrl', 'reviewUrl'].forEach((k) => { if (body[k] !== undefined) s[k] = String(body[k]); });
        if (body.integrations) {
          s.integrations = s.integrations || {};
          for (const [svc, inc] of Object.entries(body.integrations)) {
            if (!inc || typeof inc !== 'object') continue;
            const cur = s.integrations[svc] = s.integrations[svc] || {};
            for (const [k, v] of Object.entries(inc)) {
              if (k.endsWith('Set')) continue;
              if (SECRET_KEYS.includes(k)) {
                if (v === '__CLEAR__') cur[k] = '';
                else if (v && !String(v).includes('•')) cur[k] = String(v);
              } else if (k === 'enabled') cur.enabled = !!v;
              else cur[k] = String(v ?? '');
            }
          }
        }
        if (body.newPassword) {
          if (String(body.newPassword).length < 8) return sendJSON(res, 400, { error: 'كلمة السر 8 حروف على الأقل' });
          s.admin.salt = crypto.randomBytes(8).toString('hex');
          s.admin.passHash = hashPass(s.admin.salt, String(body.newPassword));
        }
        if (body.adminEmail) s.admin.email = String(body.adminEmail).trim();
        if (body.content) db.content = body.content;
        await saveDB();
        return sendJSON(res, 200, { settings: maskedSettings() });
      }
      if (p === '/api/admin/integrations/test' && method === 'POST') {
        const body = await readBody(req);
        const svc = String(body.service || '');
        const st = integrationStatus()[svc];
        if (!st) return sendJSON(res, 400, { error: 'خدمة غير معروفة' });
        const cfg = (db.settings.integrations || {})[svc] || {};
        let ok = false; let msg = ''; let mode = 'فحص اكتمال الإعدادات';
        if (st.missing.length) {
          msg = 'ناقص: ' + st.missing.join('، ') + ' — املأ الخانات دي واحفظ الأول.';
        } else {
          /* Safe read-only pings where the provider offers one. Never sends
             a message/call/payment. Falls back to completeness check. */
          const ping = async (url, headers) => {
            const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
            try { const r = await fetch(url, { headers, signal: ctl.signal }); return r.status; }
            finally { clearTimeout(t); }
          };
          try {
            if (svc === 'ai' && cfg.provider === 'openai') { mode = 'اتصال فعلي بالمزود (قراءة فقط)'; const c = await ping('https://api.openai.com/v1/models', { Authorization: 'Bearer ' + cfg.apiKey }); ok = c === 200; msg = ok ? 'المفتاح شغال والمزود رد بنجاح.' : 'المزود رد برمز ' + c + ' — راجع المفتاح أو الرصيد.'; }
            else if (svc === 'ai' && cfg.provider === 'gemini') { mode = 'اتصال فعلي بالمزود (قراءة فقط)'; const c = await ping('https://generativelanguage.googleapis.com/v1beta/models?key=' + encodeURIComponent(cfg.apiKey), {}); ok = c === 200; msg = ok ? 'المفتاح شغال والمزود رد بنجاح.' : 'المزود رد برمز ' + c + ' — راجع المفتاح.'; }
            else if (svc === 'whatsapp') { mode = 'اتصال فعلي بميتا (قراءة فقط)'; const c = await ping('https://graph.facebook.com/v21.0/' + encodeURIComponent(cfg.phoneNumberId), { Authorization: 'Bearer ' + cfg.token }); ok = c === 200; msg = ok ? 'التوكن ورقم الهاتف مربوطين صح عند ميتا.' : 'ميتا ردت برمز ' + c + ' — راجع التوكن وPhone Number ID.'; }
            else if (svc === 'email' && cfg.provider === 'resend' && cfg.apiKey) { mode = 'اتصال فعلي بالمزود (قراءة فقط)'; const c = await ping('https://api.resend.com/domains', { Authorization: 'Bearer ' + cfg.apiKey }); ok = c === 200; msg = ok ? 'مفتاح Resend شغال.' : 'المزود رد برمز ' + c + ' — راجع المفتاح.'; }
            else if (svc === 'payments' && cfg.provider === 'stripe') { mode = 'اتصال فعلي بالمزود (قراءة فقط)'; const c = await ping('https://api.stripe.com/v1/balance', { Authorization: 'Bearer ' + cfg.secretKey }); ok = c === 200; msg = ok ? 'مفتاح Stripe شغال (' + (cfg.mode === 'live' ? 'حقيقي' : 'تجريبي') + ').' : 'Stripe رد برمز ' + c + ' — راجع Secret key ووضع تجريبي/حقيقي.'; }
            else { ok = true; msg = 'كل الخانات المطلوبة مكتملة ومحفوظة. المزود ده مالوش فحص قراءة آمن، فالتحقق النهائي بيكون بأول عملية حقيقية من الطابور بعد تفعيل الربط.'; }
          } catch (e) { ok = false; msg = 'مقدرناش نوصل للمزود (شبكة أو مهلة) — جرب تاني أو راجع الرابط الأساسي.'; }
        }
        db.settings.integrationTests = db.settings.integrationTests || {};
        db.settings.integrationTests[svc] = { ok, msg, mode, at: nowISO() };
        await saveDB();
        return sendJSON(res, 200, { ok, msg, mode, status: integrationStatus()[svc] });
      }
      if (p === '/api/admin/automation/run' && method === 'POST') {
        /* Processes due queued messages/calls. Without a connected provider
           this is an honest simulation: items are marked sent_simulated /
           due, never claimed as real sends. */
        const now = Date.now();
        let msgs = 0;
        db.messages.forEach((m) => {
          if (m.status === 'queued' && new Date(m.scheduledFor).getTime() <= now) { m.status = 'sent_simulated'; m.sentAt = nowISO(); msgs++; }
        });
        const dueCalls = db.calls.filter((c) => c.status === 'scheduled' && new Date(c.scheduledFor).getTime() <= now).length;
        await saveDB();
        return sendJSON(res, 200, { ok: true, messagesProcessed: msgs, callsDue: dueCalls, providerConnected: integrationStatus().whatsapp.connected });
      }
      if (p === '/api/admin/seed/clear' && method === 'POST') {
        for (const k of ['patients', 'bookings', 'invoices', 'packages', 'waitlist']) db[k] = db[k].filter((x) => !x.seed);
        await saveDB();
        return sendJSON(res, 200, { ok: true });
      }
      const collMatch = p.match(/^\/api\/admin\/([a-z]+)(?:\/([^/]+))?$/);
      if (collMatch && COLLECTIONS.includes(collMatch[1])) {
        const coll = collMatch[1]; const id = collMatch[2];
        if (method === 'GET' && !id) return sendJSON(res, 200, { items: coll === 'patients' ? db.patients.map(sanitizePatient) : db[coll] });
        const body = method === 'DELETE' ? {} : await readBody(req);
        delete body.passHash; delete body.passSalt;
        if (method === 'POST') delete body.newPassword;
        if (method === 'POST' && !id) {
          const item = { ...body, id: uid(coll.slice(0, 3)), createdAt: nowISO() };
          if (coll === 'invoices') {
            item.items = Array.isArray(body.items) && body.items.length ? body.items : [{ name: body.itemName || 'خدمة', qty: 1, price: Number(body.total) || 0 }];
            item.total = item.items.reduce((a, i) => a + (Number(i.qty) || 1) * (Number(i.price) || 0), 0);
            item.paid = Number(body.paid) || 0;
            item.status = item.paid >= item.total ? 'paid' : item.paid > 0 ? 'partial' : 'unpaid';
            db.counters.invoice += 1; item.number = 'INV-' + db.counters.invoice;
            item.date = body.date || dateStr(Date.now());
          }
          db[coll].unshift(item); await saveDB();
          return sendJSON(res, 201, { item: coll === 'patients' ? sanitizePatient(item) : item });
        }
        const item = byId(db[coll], id);
        if (!item) return sendJSON(res, 404, { error: 'العنصر غير موجود' });
        if (method === 'PUT') {
          const newPassword = body.newPassword; delete body.newPassword;
          Object.assign(item, body, { id: item.id });
          if (coll === 'patients' && newPassword) {
            if (String(newPassword).length < 8) return sendJSON(res, 400, { error: 'كلمة سر المريض 8 حروف على الأقل' });
            item.passSalt = crypto.randomBytes(8).toString('hex');
            item.passHash = hashPass(item.passSalt, String(newPassword));
            if (item.email) item.account = true;
          }
          if (coll === 'invoices') {
            if (Array.isArray(item.items)) item.total = item.items.reduce((a, i) => a + (Number(i.qty) || 1) * (Number(i.price) || 0), 0);
            item.paid = Number(item.paid) || 0;
            item.status = item.paid >= item.total ? 'paid' : item.paid > 0 ? 'partial' : 'unpaid';
          }
          if (coll === 'calls' && body.status && body.status !== 'scheduled') { item.attempts = (item.attempts || 0) + 1; item.completedAt = nowISO(); }
          await saveDB();
          return sendJSON(res, 200, { item: coll === 'patients' ? sanitizePatient(item) : item });
        }
        if (method === 'DELETE') {
          db[coll] = db[coll].filter((x) => x.id !== id); await saveDB();
          return sendJSON(res, 200, { ok: true });
        }
      }
      return sendJSON(res, 404, { error: 'مسار غير موجود' });
    }
    return sendJSON(res, 404, { error: 'مسار غير موجود' });
  } catch (e) {
    return sendJSON(res, e.code || 500, { error: e.msg || 'حصلت مشكلة، حاول تاني' });
  }
}

/* Serialize API requests inside one instance so the shared in-memory state
   can never be mutated by two requests at once; across instances the
   Supabase updated_at guard + retry below gives the same guarantee. */
let apiQueue = Promise.resolve();
function runApiExclusive(req, res, url) {
  const task = async () => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      saveConflict = false;
      try { await loadFreshDB(); }
      catch (e) { return sendJSON(res, e.code || 503, { error: e.msg || 'قاعدة البيانات مش متاحة حاليًا، حاول تاني.' }); }
      // Buffer the response so a save-conflict can re-run the whole request
      // against fresh state instead of answering from stale state.
      const captured = { status: 200, headers: {}, body: '' };
      const fakeRes = {
        setHeader(k, v) { captured.headers[k] = v; },
        writeHead(code, headers) { captured.status = code; Object.assign(captured.headers, headers || {}); },
        end(chunk) { if (chunk) captured.body += chunk; },
      };
      await api(req, fakeRes, url);
      if (saveConflict && attempt < 3) continue; // reload + re-run, body is cached
      for (const [k, v] of Object.entries(captured.headers)) res.setHeader(k, v);
      res.writeHead(captured.status);
      return res.end(captured.body);
    }
  };
  apiQueue = apiQueue.then(task, task);
  return apiQueue;
}

async function handlerImpl(req, res) {
  const url = new URL(req.url, 'http://localhost');
  // If a platform rewrite ever lands here as /api/index?__path=health,
  // restore the original API path so routing still works.
  const __path = url.searchParams.get('__path');
  if (__path && (url.pathname === '/api/index' || url.pathname === '/api/[...path]')) {
    url.pathname = '/api/' + __path.replace(/^\/+/, '');
    url.searchParams.delete('__path');
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (String(req.headers['x-forwarded-proto'] || '').includes('https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  // Health must answer even when the database is down/misconfigured, so it
  // is served before any DB load and never touches Supabase.
  if (url.pathname === '/api/health' && req.method === 'GET') {
    return sendJSON(res, 200, { ok: true, storage: USE_SUPABASE ? 'supabase' : 'file', persistent: USE_SUPABASE });
  }
  if (url.pathname.startsWith('/api/')) return runApiExclusive(req, res, url);
  let filePath = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : url.pathname;
  filePath = path.normalize(path.join(PUBLIC, filePath));
  if (!filePath.startsWith(PUBLIC)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      return fs.readFile(path.join(PUBLIC, 'index.html'), (e2, html) => {
        res.writeHead(200, { 'Content-Type': MIME['.html'] });
        res.end(html || '<!doctype html><meta charset="utf-8"><title>لؤلؤ لطب الأسنان</title><p><a href="/index.html">افتح الموقع</a></p>');
      });
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

/* Last-resort guard: no unexpected error may ever crash the function
   (FUNCTION_INVOCATION_FAILED). API errors answer safe JSON 500 and the
   real error goes to the platform log only. */
async function handler(req, res) {
  try {
    await handlerImpl(req, res);
  } catch (e) {
    console.error('[clinic] unhandled handler error:', e && e.stack || e);
    try {
      if (!res.headersSent) {
        const isApi = String(req.url || '').startsWith('/api/');
        if (isApi) sendJSON(res, 500, { error: 'حصلت مشكلة غير متوقعة، حاول تاني بعد لحظات.' });
        else { res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('حصلت مشكلة غير متوقعة، حاول تاني بعد لحظات.'); }
      } else if (!res.writableEnded) res.end();
    } catch (e2) { /* response already gone; nothing safe left to send */ }
  }
}

module.exports = { handler, PORT, USE_SUPABASE, DATA_FILE };
