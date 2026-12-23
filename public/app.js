'use strict';
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
const ICONS = { implant: '🦷', braces: '😬', smile: '✨', sparkle: '💎', root: '🌿', fill: '🩹', crown: '👑', clean: '🫧', kid: '🧒', surgery: '⚕️' };
let DATA = null;
const bk = { serviceId: '', doctorId: '', date: '', time: '' };

async function api(path, opts) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'حصلت مشكلة، حاول تاني');
  return j;
}
function revealInit() {
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
  $$('.reveal:not(.in)').forEach((el) => io.observe(el));
}
function countersInit() {
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    const target = +e.target.dataset.count; const t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / 1500);
      e.target.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString('ar-EG');
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { threshold: .4 });
  $$('[data-count]').forEach((el) => io.observe(el));
}
function render() {
  const s = DATA.settings;
  document.title = s.clinicName + ' | زراعة وتقويم وتجميل ابتسامة';
  const wa = 'https://wa.me/' + s.whatsapp + '?text=' + encodeURIComponent('أهلًا ' + s.clinicName + '، حابب أحجز موعد.');
  ['heroWa', 'waFloat', 'whyWa', 'emergWa'].forEach((id) => { const el = document.getElementById(id); if (el) el.href = wa; });
  $('#headerPhone').href = 'tel:+' + s.whatsapp;
  $('#headerPhone span').textContent = s.phone;
  $('#cAddress').textContent = s.address; $('#fAddress').textContent = s.address;
  $('#cHours').textContent = s.hoursText; $('#fHours').textContent = s.hoursText;
  $('#cPhone').textContent = s.phone; $('#cPhone').href = 'tel:+' + s.whatsapp;
  $('#fPhone').textContent = s.phone; $('#fPhone').href = 'tel:+' + s.whatsapp;
  $('#cEmail').textContent = s.email; $('#cEmail').href = 'mailto:' + s.email;
  $('#cMap').href = s.mapUrl;
  $('#year').textContent = new Date().getFullYear();

  $('#servicesGrid').innerHTML = DATA.services.map((x) => `
    <article class="service-card reveal">
      <div class="service-ic">${ICONS[x.icon] || '🦷'}</div>
      <h3>${esc(x.name)}</h3><p>${esc(x.desc)}</p>
      <div class="service-foot">
        <div class="price"><small>${esc(x.priceNote || '')}</small><b>${money(x.price)}</b></div>
        <button class="book-link" data-book-service="${x.id}">احجز ←</button>
      </div>
    </article>`).join('');
  $('#footerServices').innerHTML = DATA.services.slice(0, 6).map((x) => `<li><a href="#services">${esc(x.name)}</a></li>`).join('');

  const dayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  $('#doctorsGrid').innerHTML = DATA.doctors.map((d) => `
    <article class="doctor-card reveal">
      <div class="doc-img"><img src="${esc(d.photo)}" alt="${esc(d.name)}" loading="lazy"></div>
      <div class="doc-body">
        <h3>${esc(d.name)}</h3><div class="doc-title">${esc(d.title)}</div>
        <div class="doc-meta"><span>⭐ ${d.rating} (${d.reviews} تقييم)</span><span>خبرة ${d.exp} سنة</span></div>
        <div class="doc-meta"><span>🗓️ ${d.days.map((x) => dayNames[x]).join('، ')}</span></div>
        <p>${esc(d.bio)}</p>
        <button class="btn btn-primary btn-block" data-book-doctor="${d.id}">احجز مع ${esc(d.name.replace('د. ', 'د. '))}</button>
      </div>
    </article>`).join('');

  $('#offersGrid').innerHTML = DATA.content.offers.map((o) => `
    <article class="offer-card reveal">
      <span class="offer-until">${esc(o.until || 'عرض خاص')}</span>
      <h3 style="margin-top:22px">${esc(o.title)}</h3>
      <div class="offer-price"><b>${money(o.price)}</b>${o.oldPrice ? `<s>${money(o.oldPrice)}</s>` : ''}</div>
      <p>${esc(o.note)}</p>
      <a class="btn btn-gold" href="#booking">استفيد بالعرض</a>
    </article>`).join('');

  $('#galleryGrid').innerHTML = DATA.content.gallery.map((g) => `
    <figure class="gallery-card reveal"><img src="${esc(g.img)}" alt="${esc(g.title)}" loading="lazy"><figcaption>${esc(g.title)}</figcaption></figure>`).join('');

  $('#testiTrack').innerHTML = DATA.content.testimonials.map((t) => `
    <article class="testi-card">
      <img src="${esc(t.photo)}" alt="${esc(t.name)}" loading="lazy">
      <div class="stars">${'★'.repeat(t.stars || 5)}</div>
      <p>“${esc(t.text)}”</p><b>${esc(t.name)}</b><small>${esc(t.service)}</small>
    </article>`).join('');
  $('#testiDots').innerHTML = DATA.content.testimonials.map((_, i) => `<span data-i="${i}" class="${i === 0 ? 'on' : ''}"></span>`).join('');

  $('#faqList').innerHTML = DATA.content.faqs.map((f) => `
    <div class="faq-item reveal">
      <button class="faq-q" type="button">${esc(f.q)}<span class="arr">▾</span></button>
      <div class="faq-a"><p>${esc(f.a)}</p></div>
    </div>`).join('');
  $$('.faq-item').forEach((item) => {
    $('.faq-q', item).addEventListener('click', () => {
      const open = item.classList.contains('open');
      $$('.faq-item.open').forEach((x) => { x.classList.remove('open'); $('.faq-a', x).style.maxHeight = '0'; });
      if (!open) { item.classList.add('open'); const a = $('.faq-a', item); a.style.maxHeight = a.scrollHeight + 'px'; }
    });
  });

  renderBookingPickers();
  $$('[data-book-service]').forEach((b) => b.addEventListener('click', () => { selectService(b.dataset.bookService); scrollToBooking(); }));
  $$('[data-book-doctor]').forEach((b) => b.addEventListener('click', () => { selectDoctor(b.dataset.bookDoctor); scrollToBooking(); }));
  revealInit(); countersInit(); testiInit();
}
function scrollToBooking() { document.getElementById('booking').scrollIntoView({ behavior: 'smooth' }); }

function renderBookingPickers() {
  $('#serviceChips').innerHTML = DATA.services.map((s) => `<button type="button" class="chip ${bk.serviceId === s.id ? 'on' : ''}" data-srv="${s.id}">${ICONS[s.icon] || '🦷'} ${esc(s.name)}</button>`).join('');
  $$('#serviceChips .chip').forEach((c) => c.addEventListener('click', () => selectService(c.dataset.srv)));
  $('#doctorPick').innerHTML = DATA.doctors.map((d) => `
    <button type="button" class="doc-pick ${bk.doctorId === d.id ? 'on' : ''}" data-doc="${d.id}">
      <img src="${esc(d.photo)}" alt=""><span><b>${esc(d.name)}</b><small>${esc(d.specialty)} · ⭐ ${d.rating}</small></span>
    </button>`).join('');
  $$('#doctorPick .doc-pick').forEach((c) => c.addEventListener('click', () => selectDoctor(c.dataset.doc)));
  renderDays();
}
function selectService(id) { bk.serviceId = id; renderBookingPickers(); }
function selectDoctor(id) { bk.doctorId = id; bk.time = ''; renderBookingPickers(); loadSlots(); }
function renderDays() {
  const dayNames = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const doc = DATA.doctors.find((d) => d.id === bk.doctorId);
  let html = ''; let first = '';
  for (let i = 0; i < 14; i++) {
    const d = new Date(Date.now() + i * 86400000);
    const ds = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    if (doc && !doc.days.includes(d.getDay())) continue;
    if (i === 0 && doc) { const [eh, em] = doc.end.split(':').map(Number); const now = new Date(); if (now.getHours() * 60 + now.getMinutes() >= eh * 60 + em - 30) { if (bk.date === ds) bk.date = ''; continue; } }
    if (!first) first = ds;
    html += `<button type="button" class="day-chip ${bk.date === ds ? 'on' : ''}" data-date="${ds}"><b>${i === 0 ? 'النهاردة' : i === 1 ? 'بكرة' : dayNames[d.getDay()]}</b><small>${d.getDate()}/${d.getMonth() + 1}</small></button>`;
  }
  $('#dayChips').innerHTML = html || '<p class="muted">اختار الدكتور الأول.</p>';
  if (!bk.date && first) bk.date = first;
  $$('#dayChips .day-chip').forEach((c) => {
    if (c.dataset.date === bk.date) c.classList.add('on');
    c.addEventListener('click', () => { bk.date = c.dataset.date; bk.time = ''; renderDays(); loadSlots(); });
  });
}
async function loadSlots() {
  const box = $('#slots');
  $('#waitlistBtn').classList.add('hidden');
  if (!bk.doctorId || !bk.date) { box.innerHTML = '<p class="muted">اختار الدكتور واليوم عشان نعرض المواعيد الفاضية.</p>'; return; }
  box.innerHTML = '<p class="muted">بنراجع المواعيد الفاضية…</p>';
  try {
    const { slots } = await api('/api/availability?doctorId=' + bk.doctorId + '&date=' + bk.date);
    if (!slots.length) { box.innerHTML = '<p class="muted">الدكتور مش شغال اليوم ده، اختار يوم تاني.</p>'; return; }
    box.innerHTML = slots.map((s) => `<button type="button" class="slot ${bk.time === s.time ? 'on' : ''}" data-time="${s.time}" ${s.available ? '' : 'disabled'}>${s.label}</button>`).join('');
    $$('#slots .slot:not(:disabled)').forEach((b) => b.addEventListener('click', () => {
      bk.time = b.dataset.time;
      $$('#slots .slot').forEach((x) => x.classList.toggle('on', x.dataset.time === bk.time));
    }));
    if (!slots.some((s) => s.available)) $('#waitlistBtn').classList.remove('hidden');
    else $('#waitlistBtn').classList.remove('hidden');
  } catch (e) { box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; }
}
function bkError(msg) {
  const el = $('#bkError');
  if (!msg) { el.classList.add('hidden'); return; }
  el.textContent = msg; el.classList.remove('hidden');
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
async function submitBooking(e) {
  e.preventDefault(); bkError('');
  if (!bk.serviceId) return bkError('اختار الخدمة الأول');
  if (!bk.doctorId) return bkError('اختار الدكتور');
  if (!bk.date || !bk.time) return bkError('اختار اليوم والموعد الفاضي');
  const name = $('#bkName').value.trim(); const phone = $('#bkPhone').value.trim();
  if (name.length < 3) return bkError('اكتب اسمك بالكامل');
  if (!/^(\+?20)?0?1[0125]\d{8}$/.test(phone.replace(/[^\d]/g, ''))) return bkError('اكتب رقم موبايل مصري صحيح عشان يوصلك التأكيد على واتساب');
  const btn = $('#bkSubmit'); btn.disabled = true; btn.textContent = 'بنثبت حجزك…';
  try {
    const { booking } = await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({ patientName: name, phone, doctorId: bk.doctorId, serviceId: bk.serviceId, date: bk.date, time: bk.time, complaint: $('#bkComplaint').value.trim() }),
    });
    $('#sucName').textContent = booking.patientName.split(' ')[0];
    $('#sucDetails').innerHTML = `
      <div>🧾 رقم الحجز: <b>${esc(booking.code)}</b></div>
      <div>🦷 الخدمة: ${esc(booking.serviceName)}</div>
      <div>👨‍⚕️ الدكتور: ${esc(booking.doctorName)}</div>
      <div>📅 الموعد: ${esc(booking.dateLabel)} — ${esc(booking.timeLabel)}</div>
      <div>📍 ${esc(DATA.settings.address)}</div>`;
    $('#sucWa').href = 'https://wa.me/' + DATA.settings.whatsapp + '?text=' + encodeURIComponent('أهلًا، أنا ' + booking.patientName + ' وحجزت موعد رقم ' + booking.code + ' يوم ' + booking.dateLabel + ' الساعة ' + booking.timeLabel + '. حابب أكد الحجز.');
    openModal('successModal');
    bk.time = ''; loadSlots();
  } catch (err) { bkError(err.message); }
  btn.disabled = false; btn.textContent = 'تأكيد الحجز';
}
function openModal(id) { document.getElementById(id).classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
function closeModals() { $$('.modal').forEach((m) => m.classList.add('hidden')); document.body.style.overflow = ''; }

async function track() {
  const phone = $('#trackPhone').value.trim(); const code = $('#trackCode').value.trim();
  const box = $('#trackResult');
  if (!phone || !code) { box.innerHTML = '<div class="track-card">اكتب رقم الموبايل وكود الحجز.</div>'; return; }
  box.innerHTML = '<div class="track-card">بندور على حجزك…</div>';
  try {
    const { booking: b } = await api('/api/bookings/track?phone=' + encodeURIComponent(phone) + '&code=' + encodeURIComponent(code));
    const st = { pending: 'في انتظار التأكيد', confirmed: 'مؤكد ✅', completed: 'تمت الزيارة', cancelled: 'ملغي', no_show: 'لم يتم الحضور' }[b.status] || b.status;
    box.innerHTML = `<div class="track-card">
      <b>${esc(b.patientName)}</b> · <span class="status-badge st-${b.status}">${st}</span><br>
      ${esc(b.serviceName)} مع ${esc(b.doctorName)}<br>
      📅 ${esc(b.dateLabel)} — ${esc(b.timeLabel)}<br>🧾 ${esc(b.code)}
      ${['pending', 'confirmed'].includes(b.status) ? '<br><button class="btn btn-ghost btn-sm" id="cancelBk" style="margin-top:12px">إلغاء الحجز</button>' : ''}
    </div>`;
    const cb = $('#cancelBk');
    if (cb) cb.addEventListener('click', async () => {
      if (!confirm('متأكد إنك عايز تلغي الحجز؟')) return;
      try {
        await api('/api/bookings/cancel', { method: 'POST', body: JSON.stringify({ phone, code }) });
        box.innerHTML = '<div class="track-card">تم إلغاء حجزك. لو حابب موعد بديل، احجز من النموذج أو كلمنا واتساب.</div>';
        loadSlots();
      } catch (e) { box.innerHTML = '<div class="track-card">' + esc(e.message) + '</div>'; }
    });
  } catch (e) { box.innerHTML = '<div class="track-card">' + esc(e.message) + '</div>'; }
}
async function submitWaitlist() {
  const err = $('#wlError'); err.classList.add('hidden');
  try {
    const r = await api('/api/waitlist', {
      method: 'POST',
      body: JSON.stringify({ name: $('#wlName').value.trim(), phone: $('#wlPhone').value.trim(), doctorId: bk.doctorId, serviceId: bk.serviceId, date: bk.date, note: $('#wlNote').value.trim() }),
    });
    closeModals(); alert(r.message);
  } catch (e) { err.textContent = e.message; err.classList.remove('hidden'); }
}
let testiIdx = 0; let testiTimer;
function testiGo(i) {
  const n = DATA.content.testimonials.length;
  testiIdx = (i + n) % n;
  $('#testiTrack').style.transform = 'translateX(' + (testiIdx * 100) + '%)';
  $$('#testiDots span').forEach((d, j) => d.classList.toggle('on', j === testiIdx));
}
function testiInit() {
  $('#testiNext').addEventListener('click', () => testiGo(testiIdx + 1));
  $('#testiPrev').addEventListener('click', () => testiGo(testiIdx - 1));
  $$('#testiDots span').forEach((d) => d.addEventListener('click', () => testiGo(+d.dataset.i)));
  clearInterval(testiTimer);
  testiTimer = setInterval(() => testiGo(testiIdx + 1), 6000);
}

window.addEventListener('scroll', () => $('#header').classList.toggle('scrolled', scrollY > 30), { passive: true });
$('#burger').addEventListener('click', () => $('#nav').classList.toggle('open'));
$$('#nav a').forEach((a) => a.addEventListener('click', () => $('#nav').classList.remove('open')));
$('#bookingForm').addEventListener('submit', submitBooking);
$('#trackBtn').addEventListener('click', track);
$('#waitlistBtn').addEventListener('click', () => openModal('waitlistModal'));
$('#wlSubmit').addEventListener('click', submitWaitlist);
$$('[data-close]').forEach((b) => b.addEventListener('click', closeModals));
$$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));

api('/api/public/bootstrap').then((d) => { DATA = d; render(); loadSlots(); })
  .catch(() => { document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;bottom:90px;inset-inline:16px;background:#FDECEC;color:#A12B2B;padding:14px;border-radius:14px;text-align:center;font-weight:800;z-index:99">حصلت مشكلة في تحميل البيانات، حدّث الصفحة أو كلمنا واتساب.</div>'); });
