'use strict';
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('en-US') + ' ج.م';
const ICONS = { implant: '🦷', braces: '😬', smile: '✨', sparkle: '💎', root: '🌿', fill: '🩹', crown: '👑', clean: '🫧', kid: '🧒', surgery: '⚕️' };
let DATA = null;
/* Patient session: HttpOnly cookie is the real session. localStorage
   holds only a non-sensitive hint {name, exp} so the account button and
   booking bar already show the signed-in state on refresh (session-boot.js
   marks <html> before first paint) — no guest/logged-in flicker. A legacy
   localStorage token is sent once, exchanged for the cookie, then deleted. */
const bootStartedAt = Date.now();
let preloaderHidden = false;
function hidePreloader() {
  if (preloaderHidden) return;
  const wait = Math.max(0, 1000 - (Date.now() - bootStartedAt));
  setTimeout(() => {
    if (preloaderHidden) return;
    preloaderHidden = true;
    const el = document.getElementById('preloader');
    if (el) { el.classList.add('done'); setTimeout(() => el.remove(), 550); }
  }, wait);
}
setTimeout(hidePreloader, 3500); // hard cap on slow networks
function patientHint() {
  try {
    const hint = JSON.parse(localStorage.getItem('patient_session') || 'null');
    if (hint && hint.exp > Date.now() && hint.name) return hint;
  } catch (e) { /* storage unavailable */ }
  return null;
}
let PATIENT = patientHint() ? { name: patientHint().name, phone: '', email: '' } : null;
let patientToken = '';
try { patientToken = localStorage.getItem('patient_token') || ''; } catch (e) {}
let toastTimer = null;
function toast(msg, err) {
  const t = document.getElementById('siteToast');
  if (!t) return;
  t.innerHTML = '<span>' + esc(msg) + '</span><button type="button" class="toast-x" aria-label="إغلاق">✕</button>';
  t.className = 'site-toast' + (err ? ' err' : '');
  t.querySelector('.toast-x').addEventListener('click', () => { clearTimeout(toastTimer); t.classList.add('hidden'); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), Math.min(8000, Math.max(4500, String(msg).length * 55)));
}
let pendingBooking = null;
const bk = { serviceId: '', doctorId: '', date: '', time: '' };

async function api(path, opts) {
  const headers = { 'Content-Type': 'application/json', ...(patientToken ? { 'x-patient-token': patientToken } : {}), ...((opts && opts.headers) || {}) };
  const r = await fetch(path, { credentials: 'same-origin', ...opts, headers });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(j.error || 'حصلت مشكلة، حاول تاني');
    err.status = r.status;
    throw err;
  }
  if (patientToken && path === '/api/patient/me') {
    patientToken = '';
    try { localStorage.removeItem('patient_token'); } catch (e) {}
  }
  return j;
}
function revealInit() {
  const io = new IntersectionObserver((es) => {
    es.filter((e) => e.isIntersecting).forEach((e, i) => {
      e.target.style.transitionDelay = Math.min(i, 3) * 45 + 'ms';
      e.target.classList.add('in'); io.unobserve(e.target);
      setTimeout(() => { e.target.style.transitionDelay = ''; }, 900);
    });
  }, { threshold: 0, rootMargin: '0px 0px 32% 0px' });
  $$('.reveal:not(.in)').forEach((el) => io.observe(el));
}
function countersInit() {
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    io.unobserve(e.target);
    const target = +e.target.dataset.count; const t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / 1100);
      e.target.textContent = (p >= 1 ? target : Math.round(target * (1 - Math.pow(1 - p, 3)))).toLocaleString('en-US');
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), { threshold: 0, rootMargin: '0px 0px 18% 0px' });
  $$('[data-count]').forEach((el) => io.observe(el));
}

/* Mobile carousels: arrows centred on the track, one card per tap, dots,
   disabled at both ends. RTL: content flows leftwards, scrollLeft goes
   negative in modern browsers, so "next" scrolls by -step. */
function carouselInit() {
  $$('[data-carousel]').forEach((track) => {
    if (track.dataset.carReady) return;
    track.dataset.carReady = '1';
    const wrap = document.createElement('div');
    wrap.className = 'carousel-wrap';
    track.parentNode.insertBefore(wrap, track);
    wrap.appendChild(track);
    const mk = (cls, glyph, label) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'car-btn ' + cls; b.textContent = glyph;
      b.setAttribute('aria-label', label); wrap.appendChild(b); return b;
    };
    const prev = mk('car-prev', '›', 'السابق');
    const next = mk('car-next', '‹', 'التالي');
    const dots = document.createElement('div');
    dots.className = 'car-dots'; dots.setAttribute('aria-hidden', 'true');
    wrap.appendChild(dots);
    const items = () => [...track.children];
    const step = () => {
      const it = items();
      if (it.length > 1) { const d = Math.abs(it[1].offsetLeft - it[0].offsetLeft); if (d > 0) return d; }
      return it[0] ? it[0].getBoundingClientRect().width + 14 : track.clientWidth * .85;
    };
    const update = () => {
      const max = track.scrollWidth - track.clientWidth;
      const x = Math.abs(track.scrollLeft);
      prev.disabled = x <= 4;
      next.disabled = x >= max - 4;
      wrap.classList.toggle('car-static', max <= 4);
      const n = items().length;
      if (dots.children.length !== n) dots.innerHTML = items().map(() => '<span></span>').join('');
      const idx = Math.max(0, Math.min(n - 1, Math.round(x / Math.max(1, step()))));
      [...dots.children].forEach((d, i) => d.classList.toggle('on', i === idx));
    };
    next.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: 'smooth' }));
    prev.addEventListener('click', () => track.scrollBy({ left: step(), behavior: 'smooth' }));
    let raf = 0;
    track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); }, { passive: true });
    new MutationObserver(update).observe(track, { childList: true });
    window.addEventListener('resize', update);
    update(); setTimeout(update, 700);
  });
}
/* Keep the WhatsApp float off booking cards and under/away from modals. */
function waFloatGuard() {
  const booking = document.getElementById('booking');
  const sync = () => {
    const modalOpen = $$('.modal').some((m) => !m.classList.contains('hidden'));
    document.body.classList.toggle('hide-wa', modalOpen || document.body.dataset.bookingInView === '1' || document.body.dataset.footerInView === '1');
  };
  if ('IntersectionObserver' in window) {
    const watch = (el, key) => {
      if (!el) return;
      new IntersectionObserver((es) => es.forEach((e) => {
        document.body.dataset[key] = e.isIntersecting ? '1' : '';
        sync();
      }), { threshold: .08 }).observe(el);
    };
    watch(booking, 'bookingInView');
    watch(document.querySelector('.footer'), 'footerInView');
  }
  $$('.modal').forEach((m) => new MutationObserver(sync).observe(m, { attributes: true, attributeFilter: ['class'] }));
  sync();
}
function render() {
  const s = DATA.settings;
  document.title = s.clinicName + ' | زراعة وتقويم وتجميل ابتسامة';
  const wa = 'https://wa.me/' + s.whatsapp + '?text=' + encodeURIComponent('أهلًا ' + s.clinicName + '، حابب أحجز موعد.');
  ['heroWa', 'whyWa', 'emergWa'].forEach((id) => { const el = document.getElementById(id); if (el) el.href = wa; });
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
      <div class="doc-img"><img src="${esc(d.photo)}" alt="${esc(d.name)}" loading="lazy" decoding="async"></div>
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
    <figure class="gallery-card reveal"><img src="${esc(g.img)}" alt="${esc(g.title)}" loading="lazy" decoding="async"><figcaption>${esc(g.title)}</figcaption></figure>`).join('');

  $('#testiTrack').innerHTML = DATA.content.testimonials.map((t) => `
    <article class="testi-card">
      <img src="${esc(t.photo)}" alt="${esc(t.name)}" loading="lazy" decoding="async">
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
  revealInit(); countersInit(); testiInit(); carouselInit();
}
function scrollToBooking() { document.getElementById('booking').scrollIntoView({ behavior: 'smooth' }); }

function renderBookingPickers() {
  $('#serviceChips').innerHTML = DATA.services.map((s) => `<button type="button" class="chip ${bk.serviceId === s.id ? 'on' : ''}" data-srv="${s.id}"><span class="chip-name">${ICONS[s.icon] || '🦷'} ${esc(s.name)}</span><small class="chip-meta"><span class="num" dir="ltr">${Number(s.price || 0).toLocaleString('en-US')}</span> ج.م · ${s.duration || 30} دقيقة</small></button>`).join('');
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
  if (!PATIENT) { pendingBooking = { submit: true }; openAuth('register'); return; }
  if (!bk.serviceId) return bkError('اختار الخدمة الأول');
  if (!bk.doctorId) return bkError('اختار الدكتور');
  if (!bk.date || !bk.time) return bkError('اختار اليوم والموعد الفاضي');
  const complaint = $('#bkComplaint').value.trim();
  if (complaint.length < 2) { bkError('اكتب بتشتكي من ايه عشان الدكتور يعرف حالتك قبل الزيارة'); $('#bkComplaint').focus(); return; }
  const name = PATIENT.name; const phone = PATIENT.phone;
  const btn = $('#bkSubmit'); btn.disabled = true; btn.textContent = 'بنثبت حجزك…';
  try {
    const { booking } = await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({ patientName: name, phone, doctorId: bk.doctorId, serviceId: bk.serviceId, date: bk.date, time: bk.time, complaint }),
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
  } catch (err) { if (err.status === 401) { setPatient(null); pendingBooking = { submit: true }; openAuth('login'); } else bkError(err.message); }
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
        toast('تم إلغاء حجزك بنجاح');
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
    closeModals(); toast(r.message);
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
  /* Auto-advance only while the slider is actually on screen and the tab is
     visible, so it never churns layout/paint while the user is elsewhere
     (e.g. reading the footer at the very bottom). */
  let testiVisible = false;
  const tw = document.querySelector('.testi-wrap');
  if (tw && 'IntersectionObserver' in window) {
    new IntersectionObserver((es) => es.forEach((e) => { testiVisible = e.isIntersecting; }), { threshold: .25 }).observe(tw);
  } else testiVisible = true;
  testiTimer = setInterval(() => { if (testiVisible && !document.hidden) testiGo(testiIdx + 1); }, 6000);
}


/* ---------- Patient account ---------- */
function setPatient(patient) {
  PATIENT = patient || null;
  try {
    if (PATIENT) {
      localStorage.setItem('patient_session', JSON.stringify({ name: PATIENT.name, exp: Date.now() + 7 * 86400000 }));
      localStorage.removeItem('patient_token');
      patientToken = '';
      document.documentElement.classList.add('patient-session');
    } else {
      localStorage.removeItem('patient_session');
      localStorage.removeItem('patient_token');
      patientToken = '';
      document.documentElement.classList.remove('patient-session');
    }
  } catch (e) { /* storage unavailable */ }
  updateAccountUI();
}
function updateAccountUI() {
  const barText = $('#accountBarText'); const barBtn = $('#accountBarBtn');
  if (barText && PATIENT) {
    barText.textContent = '✅ الحجز هيتسجل باسم حسابك: ' + PATIENT.name + (PATIENT.phone ? ' — ' + PATIENT.phone : '') + (PATIENT.email ? ' — ' + PATIENT.email : '');
    if (barBtn) barBtn.textContent = 'حجوزاتي';
  } else if (barText) {
    barText.textContent = '🔐 الحجز بحساب مريض عشان توصلك التأكيدات وتشوف حجوزاتك وتتابعها من حسابك.';
    if (barBtn) barBtn.textContent = 'دخول / إنشاء حساب';
  }
  if (PATIENT && PATIENT.phone) {
    const n = $('#bkName'); const ph = $('#bkPhone');
    if (n) { n.value = PATIENT.name; n.readOnly = true; }
    if (ph) { ph.value = PATIENT.phone; ph.readOnly = true; }
  }
}
function openAuth(tab) {
  closeModals();
  const reg = tab !== 'login';
  $('#registerForm').classList.toggle('hidden', !reg);
  $('#loginForm').classList.toggle('hidden', reg);
  $('#tabRegister').classList.toggle('on', reg);
  $('#tabLogin').classList.toggle('on', !reg);
  $('#authTitle').textContent = reg ? 'اعمل حسابك واحجز' : 'أهلًا بيك من جديد';
  openModal('authModal');
}
function authError(id, msg) {
  const el = $(id);
  if (!msg) { el.classList.add('hidden'); return; }
  el.textContent = msg; el.classList.remove('hidden');
}
async function afterAuth(patient) {
  setPatient(patient);
  closeModals();
  const pending = pendingBooking; pendingBooking = null;
  if (pending && pending.serviceId) selectService(pending.serviceId);
  if (pending && pending.doctorId) selectDoctor(pending.doctorId);
  scrollToBooking();
  if (pending && pending.submit && bk.serviceId && bk.doctorId && bk.date && bk.time) {
    bkError('تمام يا ' + patient.name.split(' ')[0] + '، حسابك جاهز واختياراتك محفوظة — اضغط «تأكيد الحجز» لإتمام الحجز.');
  }
}
async function submitRegister(e) {
  e.preventDefault(); authError('#regError', '');
  const name = $('#regName').value.trim(), email = $('#regEmail').value.trim(),
    phone = $('#regPhone').value.trim(), password = $('#regPass').value;
  if (name.length < 3) return authError('#regError', 'اكتب اسمك بالكامل');
  if (!email) return authError('#regError', 'الإيميل إجباري عشان تعمل حساب');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return authError('#regError', 'صيغة الإيميل غير صحيحة');
  if (!phone) return authError('#regError', 'رقم الفون إجباري عشان تعمل حساب');
  if (password.length < 8) return authError('#regError', 'كلمة السر 8 حروف على الأقل');
  const btn = $('#regSubmit'); btn.disabled = true; btn.textContent = 'بنعمل حسابك…';
  try {
    const r = await api('/api/patient/register', { method: 'POST', body: JSON.stringify({ name, email, phone, password }) });
    await afterAuth(r.patient);
  } catch (err) { authError('#regError', err.message); }
  btn.disabled = false; btn.textContent = 'إنشاء الحساب ومتابعة الحجز';
}
async function submitLogin(e) {
  e.preventDefault(); authError('#logError', '');
  const email = $('#logEmail').value.trim(), password = $('#logPass').value;
  if (!email || !password) return authError('#logError', 'اكتب الإيميل وكلمة السر');
  const btn = $('#logSubmit'); btn.disabled = true; btn.textContent = 'بندخلك…';
  try {
    const r = await api('/api/patient/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    await afterAuth(r.patient);
  } catch (err) { authError('#logError', err.message); }
  btn.disabled = false; btn.textContent = 'تسجيل الدخول ومتابعة الحجز';
}
const BK_STATUS = { pending: 'في انتظار التأكيد', confirmed: 'مؤكد ✅', completed: 'تمت الزيارة', cancelled: 'ملغي', no_show: 'لم يتم الحضور' };
async function openMyBookings() {
  if (!PATIENT) return openAuth('login');
  closeModals(); openModal('myBookingsModal');
  $('#myPatientInfo').innerHTML = '<b>' + esc(PATIENT.name) + '</b><br><span dir="ltr">' + esc(PATIENT.phone) + '</span>' +
    (PATIENT.email ? '<br><span dir="ltr">' + esc(PATIENT.email) + '</span>' : '');
  const list = $('#myBookingsList');
  list.innerHTML = '<p class="muted">بنحمل حجوزاتك…</p>';
  try {
    const r = await api('/api/patient/me');
    setPatient(r.patient);
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = r.bookings.filter((b) => b.date >= today && ['pending', 'confirmed'].includes(b.status));
    const past = r.bookings.filter((b) => !upcoming.includes(b));
    const row = (b) => `<div class="my-booking">
      <div><b>${esc(b.serviceName)}</b> مع ${esc(b.doctorName)}<br>
      <small>📅 ${esc(b.dateLabel)} — ${esc(b.timeLabel)} · 🧾 ${esc(b.code)}</small>
      ${b.complaint ? '<br><small class="muted">' + esc(b.complaint) + '</small>' : ''}</div>
      <div class="my-booking-side"><span class="status-badge st-${b.status}">${BK_STATUS[b.status] || esc(b.status)}</span>
      ${['pending', 'confirmed'].includes(b.status) && b.date >= today ? '<button class="btn btn-ghost btn-sm" data-cancel-mine="' + b.id + '">إلغاء</button>' : ''}</div>
    </div>`;
    list.innerHTML =
      '<h4>حجوزات قادمة</h4>' + (upcoming.length ? upcoming.map(row).join('') : '<p class="muted">مفيش حجوزات قادمة. احجز موعدك من تحت 👇</p>') +
      '<h4 style="margin-top:20px">حجوزات سابقة</h4>' + (past.length ? past.map(row).join('') : '<p class="muted">لسه مفيش حجوزات سابقة.</p>');
    $$('[data-cancel-mine]', list).forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm('متأكد إنك عايز تلغي الحجز ده؟')) return;
      btn.disabled = true;
      try { await api('/api/patient/bookings/' + btn.dataset.cancelMine + '/cancel', { method: 'POST', body: '{}' }); toast('تم إلغاء الحجز بنجاح'); openMyBookings(); loadSlots(); }
      catch (err) { alert(err.message); btn.disabled = false; }
    }));
  } catch (err) {
    if (err.status === 401) { setPatient(null); openAuth('login'); }
    else list.innerHTML = '<p class="form-error">' + esc(err.message) + '</p>';
  }
}
async function initPatient() {
  updateAccountUI();
  if (!PATIENT && !patientToken) return;
  try {
    const r = await api('/api/patient/me');
    setPatient(r.patient);
  } catch (e) {
    if (e.status === 401) setPatient(null);
    // Network/server hiccup: keep the cached signed-in UI, retry on use.
  }
}
/* Booking gate: any booking CTA sends guests to auth first, preserving
   the service/doctor they picked so they continue where they left off. */
document.addEventListener('click', (e) => {
  const svc = e.target.closest('[data-book-service]');
  const doc = e.target.closest('[data-book-doctor]');
  const link = e.target.closest('a[href="#booking"]');
  if (!svc && !doc && !link) return;
  if (PATIENT) return;
  e.preventDefault(); e.stopPropagation();
  pendingBooking = {
    serviceId: svc ? svc.dataset.bookService : '',
    doctorId: doc ? doc.dataset.bookDoctor : '',
  };
  openAuth('register');
}, true);


/* ---------- WhatsApp popup ---------- */
function waNumber() { return (DATA && DATA.settings && DATA.settings.whatsapp) || '201039266807'; }
function openWhatsApp(text) {
  window.open('https://wa.me/' + waNumber() + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
}
function toggleWaPopup(force) {
  const pop = $('#waPopup'); const btn = $('#waFloat');
  const open = force !== undefined ? force : pop.classList.contains('hidden');
  pop.classList.toggle('hidden', !open);
  btn.setAttribute('aria-expanded', String(open));
  if (open) setTimeout(() => { const i = $('#waInput'); if (i && innerWidth > 760) i.focus(); }, 250);
}
$('#waFloat').addEventListener('click', (e) => { e.stopPropagation(); toggleWaPopup(); });
$('#waClose').addEventListener('click', () => toggleWaPopup(false));
$$('#waPopup [data-wa-msg]').forEach((b) => b.addEventListener('click', () => openWhatsApp(b.dataset.waMsg)));
$('#waForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#waInput').value.trim();
  openWhatsApp(v ? 'أهلًا عيادة لؤلؤ، ' + v : 'أهلًا عيادة لؤلؤ، حابب أستفسر عن الحجز والخدمات.');
});
document.addEventListener('click', (e) => {
  const pop = $('#waPopup');
  if (!pop.classList.contains('hidden') && !pop.contains(e.target) && !$('#waFloat').contains(e.target)) toggleWaPopup(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleWaPopup(false); });

/* Smooth scrolling only for in-page anchor links. Page-wide
   scroll-behavior:smooth made every programmatic/anchoring adjustment
   animate across the whole page, which felt like being yanked back up
   after reaching the bottom. */
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const id = a.getAttribute('href').slice(1);
  const target = id && document.getElementById(id);
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  history.replaceState(null, '', '#' + id);
});
window.addEventListener('scroll', () => $('#header').classList.toggle('scrolled', scrollY > 30), { passive: true });
const navScrim = document.createElement('div');
navScrim.className = 'nav-scrim'; navScrim.setAttribute('aria-hidden', 'true');
document.body.appendChild(navScrim);
function setNav(open) {
  $('#nav').classList.toggle('open', open);
  navScrim.classList.toggle('on', open);
  $('#burger').setAttribute('aria-expanded', open ? 'true' : 'false');
}
$('#burger').addEventListener('click', () => setNav(!$('#nav').classList.contains('open')));
$('#navClose').addEventListener('click', () => setNav(false));
navScrim.addEventListener('click', () => setNav(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setNav(false); });
window.addEventListener('resize', () => { if (window.innerWidth > 1024) setNav(false); });
$$('#nav a').forEach((a) => a.addEventListener('click', () => setNav(false)));
$('#navAccountBtn').addEventListener('click', () => { setNav(false); $('#accountBtn').click(); });
$('#bookingForm').addEventListener('submit', submitBooking);
$('#trackBtn').addEventListener('click', track);
$('#waitlistBtn').addEventListener('click', () => { if (!PATIENT) { pendingBooking = { waitlist: true }; openAuth('register'); } else openModal('waitlistModal'); });
$('#accountBtn').addEventListener('click', () => PATIENT ? openMyBookings() : openAuth('login'));
$('#accountBarBtn').addEventListener('click', () => PATIENT ? openMyBookings() : openAuth('register'));
$('#tabRegister').addEventListener('click', () => openAuth('register'));
$('#tabLogin').addEventListener('click', () => openAuth('login'));
$('#goLogin').addEventListener('click', () => openAuth('login'));
$('#goRegister').addEventListener('click', () => openAuth('register'));
$('#registerForm').addEventListener('submit', submitRegister);
$('#loginForm').addEventListener('submit', submitLogin);
$('#logoutBtn').addEventListener('click', async () => {
  try { await api('/api/patient/logout', { method: 'POST', body: '{}' }); } catch (e) {}
  setPatient(null); closeModals(); toast('تم تسجيل الخروج، نشوفك قريب 👋');
  const n = $('#bkName'); const ph = $('#bkPhone');
  if (n) { n.value = ''; n.readOnly = false; } if (ph) { ph.value = ''; ph.readOnly = false; }
});
$('#myNewBooking').addEventListener('click', () => closeModals());
$('#wlSubmit').addEventListener('click', submitWaitlist);
$$('[data-close]').forEach((b) => b.addEventListener('click', closeModals));
$$('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) closeModals(); }));

/* Touch press zoom: while a finger rests on a banner/card, add
   .is-pressing so CSS zooms only the photo smoothly from its centre.
   Removed on release/cancel, or as soon as the finger moves enough to
   mean scroll/swipe — so vertical scrolling and carousel swipes feel
   normal and the photo settles back instead of being dragged around.
   Passive listeners only: clicks and scrolling are never prevented. */
(function pressZoomInit() {
  const SEL = '.hero-banner,.banner-card,.wide-banner,.split-img,.contact-img,' +
    '.gallery-card,.doctor-card,.service-card,.offer-card';
  let pressed = null; let start = null;
  const clear = () => { if (pressed) pressed.classList.remove('is-pressing'); pressed = null; start = null; };
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    const el = e.target.closest(SEL);
    if (!el) return;
    clear();
    pressed = el; start = { id: e.pointerId, x: e.clientX, y: e.clientY };
    el.classList.add('is-pressing');
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (!pressed || !start || e.pointerId !== start.id) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) clear();
  }, { passive: true });
  ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, (e) => {
    if (start && e.pointerId === start.id) clear();
  }, { passive: true }));
  window.addEventListener('blur', clear);
  /* No ghost image drag / long-press callout menu on banners. */
  document.addEventListener('dragstart', (e) => { if (e.target.closest(SEL)) e.preventDefault(); });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest(SEL)) e.preventDefault(); });
})();

revealInit(); countersInit(); carouselInit(); waFloatGuard();
initPatient();
api('/api/public/bootstrap').then((d) => { DATA = d; render(); loadSlots(); updateAccountUI(); hidePreloader(); })
  .catch(() => { hidePreloader(); toast('حصلت مشكلة في تحميل البيانات، حدّث الصفحة أو كلمنا واتساب.', true); });
