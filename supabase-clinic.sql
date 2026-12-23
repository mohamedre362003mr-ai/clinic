-- لؤلؤ لطب الأسنان — تخزين حالة النظام على Supabase (لنشر Vercel)
-- شغّل الملف ده مرة واحدة في Supabase ← SQL Editor ← New query ← Run.
--
-- جدول واحد بيحفظ حالة العيادة كلها (حجوزات، مرضى، أطباء، خدمات، فواتير،
-- رسائل، مكالمات AI، إعدادات ومفاتيح التكاملات) كـ JSON في صف واحد id='main'.
-- السيرفر بيقرأ الصف طازج قبل كل طلب وبيكتب بحارس updated_at عشان
-- الحجوزات المتزامنة من أكتر من نسخة سيرفر ما تدهسش بعضها.

create table if not exists public.clinic_state (
  id         text primary key,
  data       jsonb       not null,
  updated_at timestamptz not null default now()
);

comment on table public.clinic_state is
  'LULU Dental full system state (single row id=main). Server-only access via service_role key.';

-- RLS مفعّلة ومن غير أي policies عامة: مفيش وصول من المتصفح (anon/authenticated)
-- نهائيًا. الوصول الوحيد من سيرفر الموقع بمفتاح service_role، وهو بيعدي RLS.
-- عشان كده مفتاح service_role سر سيرفر فقط: يتحط في متغيرات بيئة Vercel بس،
-- وممنوع يظهر في أي كود واجهة أو يترفع على GitHub.
alter table public.clinic_state enable row level security;

revoke all on table public.clinic_state from anon;
revoke all on table public.clinic_state from authenticated;
