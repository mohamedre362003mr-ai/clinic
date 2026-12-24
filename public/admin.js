'use strict';
const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => Number(n || 0).toLocaleString('ar-EG') + ' ج.م';
let DB = null; let SEC = 'dashboard';
const TITLES = { dashboard: 'الداشبورد', bookings: 'الحجوزات', patients: 'المرضى', doctors: 'الأطباء والجداول', services: 'الخدمات والأسعار', invoices: 'الفواتير والمدفوعات', packages: 'باقات الجلسات', messages: 'رسائل التأكيد والتنبيهات', calls: 'مكالمات AI', automations: 'قواعد الأوتوميشن', integrations: 'الربط والتكاملات', waitlist: 'قائمة الانتظار', reports: 'التقارير', settings: 'إعدادات العيادة والمحتوى' };
const ST = { pending: 'في انتظار التأكيد', confirmed: 'مؤكد', completed: 'تمت الزيارة', cancelled: 'ملغي', no_show: 'لم يحضر', queued: 'في الطابور', sent_simulated: 'أُرسلت (محاكاة)', sent: 'أُرسلت', scheduled: 'مجدولة', done: 'تمت', no_answer: 'لم يرد', rescheduled: 'طلب تأجيل', paid: 'مدفوعة', partial: 'مدفوعة جزئيًا', unpaid: 'غير مدفوعة', waiting: 'منتظر', offered: 'اتعرض عليه موعد', booked: 'حجز' };
const badge = (st) => `<span class="badge-st st-${st}">${ST[st] || esc(st)}</span>`;
const docName = (id) => (DB.doctors.find((d) => d.id === id) || {}).name || '—';
const srvName = (id) => (DB.services.find((s) => s.id === id) || {}).name || '—';
const patName = (id) => (DB.patients.find((p) => p.id === id) || {}).name || '—';

/* Session lives in an HttpOnly cookie (not readable by JS). localStorage
   keeps only a non-sensitive hint {exp} so refresh knows a session exists
   and opens the dashboard shell instantly — the login form is never
   painted for a signed-in admin. A legacy localStorage token from older
   versions is sent once, exchanged server-side for the cookie, deleted. */
const bootStartedAt = Date.now();
let preloaderHidden = false;
function hidePreloader() {
  if (preloaderHidden) return;
  const wait = Math.max(0, 1000 - (Date.now() - bootStartedAt));
  setTimeout(() => {
    if (preloaderHidden) return;
    preloaderHidden = true;
    const el = $('#preloader');
    if (el) { el.classList.add('done'); setTimeout(() => el.remove(), 550); }
  }, wait);
}
setTimeout(hidePreloader, 3500); // hard cap: never trap the user behind it
function sessionHint() {
  try {
    const hint = JSON.parse(localStorage.getItem('adminSession') || 'null');
    if (hint && hint.exp > Date.now()) return hint;
    const legacy = localStorage.getItem('adminToken') || '';
    const exp = Number(String(legacy).split('.')[0]);
    if (legacy && exp > Date.now()) return { exp, legacy: true };
  } catch (e) { /* storage unavailable */ }
  return null;
}
function saveSessionHint(exp) {
  try { localStorage.setItem('adminSession', JSON.stringify({ exp: exp || Date.now() + 86400000 })); } catch (e) {}
  try { localStorage.removeItem('adminToken'); } catch (e) {}
}
function clearSessionHint() {
  try { localStorage.removeItem('adminSession'); localStorage.removeItem('adminToken'); } catch (e) {}
}
async function api(path, opts = {}) {
  const legacy = localStorage.getItem('adminToken') || '';
  const r = await fetch(path, {
    method: opts.method || 'GET',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(legacy ? { 'x-admin-token': legacy } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(j.error || 'حصلت مشكلة');
    err.status = r.status;
    if (r.status === 401 && path !== '/api/admin/login') showLogin('انتهت جلستك، سجل دخولك تاني.');
    throw err;
  }
  if (legacy) saveSessionHint(sessionHint() ? sessionHint().exp : undefined);
  return j;
}
let toastTimer = null;
function toast(msg, err) {
  const t = $('#toast');
  t.innerHTML = '<span>' + esc(msg) + '</span><button type="button" class="toast-x" aria-label="إغلاق">✕</button>';
  t.className = 'toast' + (err ? ' err' : '');
  $('.toast-x', t).addEventListener('click', () => { clearTimeout(toastTimer); t.classList.add('hidden'); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), Math.min(8000, Math.max(4500, String(msg).length * 55)));
}
async function reload(keepSec) {
  DB = await api('/api/admin/all');
  updateBadges();
  render(keepSec ? SEC : SEC);
}
function updateBadges() {
  $('#badgeBookings').textContent = DB.bookings.filter((b) => b.status === 'pending').length || '';
  $('#badgeMessages').textContent = DB.messages.filter((m) => m.status === 'queued').length || '';
  $('#badgeCalls').textContent = DB.calls.filter((c) => c.status === 'scheduled').length || '';
}
function showLogin(msg) {
  clearSessionHint();
  $('#adminApp').classList.add('hidden');
  $('#loginWrap').classList.remove('hidden');
  if (msg) { const err = $('#loginError'); err.textContent = msg; err.classList.remove('hidden'); }
  hidePreloader();
}
async function enterAdmin() {
  // Shell first (behind the preloader), data verified in the background.
  // The login form stays hidden the whole time for a signed-in admin.
  $('#loginWrap').classList.add('hidden');
  $('#adminApp').classList.remove('hidden');
  $('#content').innerHTML = '<div class="boot-loading"><span class="preloader-spin"></span>بنفتح لوحة التحكم وبنحمل بيانات العيادة…</div>';
  try {
    DB = await api('/api/admin/all');
    if (!sessionHint()) saveSessionHint();
    updateBadges(); render('dashboard');
    hidePreloader();
  } catch (e) {
    if (e.status === 401) { showLogin('انتهت جلستك، سجل دخولك تاني.'); return; }
    hidePreloader();
    $('#content').innerHTML = '<div class="boot-loading"><p>مقدرناش نحمل البيانات دلوقتي (' + esc(e.message) + '). جلستك لسه موجودة.</p><button class="btn btn-primary" id="bootRetry" type="button">حاول تاني</button></div>';
    $('#bootRetry').addEventListener('click', enterAdmin);
  }
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#loginError'); err.classList.add('hidden');
  try {
    const r = await fetch('/api/admin/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('#loginEmail').value, password: $('#loginPass').value }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'بيانات الدخول غير صحيحة');
    saveSessionHint(j.expiresAt);
    $('#loginPass').value = '';
    enterAdmin();
  } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
});
$('#logoutBtn').addEventListener('click', async () => {
  try { await api('/api/admin/logout', { method: 'POST' }); } catch (e) {}
  showLogin();
  toast('تم تسجيل الخروج، نشوفك قريب 👋');
});
function setSidebar(open){ $('#sidebar').classList.toggle('open', open); document.body.classList.toggle('sidebar-open', open); }
$('#burger').addEventListener('click', () => setSidebar(!$('#sidebar').classList.contains('open')));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setSidebar(false); });
window.addEventListener('resize', () => { if (window.innerWidth > 960) setSidebar(false); });
$('#sidebarClose').addEventListener('click', () => setSidebar(false));
$('#sidebarScrim').addEventListener('click', () => setSidebar(false));
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'close-modal') closeModal();
  else if (b.dataset.act === 'goto-integrations') render('integrations');
  else if (b.dataset.act === 'new-booking') bookingModal();
});
$$('#sideNav button').forEach((b) => b.addEventListener('click', () => { render(b.dataset.sec); setSidebar(false); }));
$('#quickBooking').addEventListener('click', () => bookingModal());
$('#runAutomation').addEventListener('click', async () => {
  try {
    const r = await api('/api/admin/automation/run', { method: 'POST' });
    toast('الأوتوميشن شغال تلقائيًا على طول، والزر ده للتشغيل الفوري بس. دلوقتي اتجهزت ' + r.messagesProcessed + ' رسالة مستحقة في الطابور' + (r.providerConnected ? ' وهتتبعت عبر واتساب المربوط.' : ' — لسه ما اتبعتتش فعليًا لأن واتساب مش مربوط بعد.') + ' وفيه ' + r.callsDue + ' مكالمة AI مستحقة في الطابور.');
    reload(true);
  } catch (e) { toast(e.message, true); }
});

function render(sec) {
  SEC = sec;
  $$('#sideNav button').forEach((b) => b.classList.toggle('on', b.dataset.sec === sec));
  $('#secTitle').textContent = TITLES[sec];
  const fn = { dashboard: vDashboard, bookings: vBookings, patients: vPatients, doctors: vDoctors, services: vServices, invoices: vInvoices, packages: vPackages, messages: vMessages, calls: vCalls, automations: vAutomations, integrations: vIntegrations, waitlist: vWaitlist, reports: vReports, settings: vSettings }[sec];
  $('#content').innerHTML = fn();
  annotateTables($('#content'));
  bindSection(sec);
  window.scrollTo({ top: 0 });
}
function bindSection(sec) {
  const map = { dashboard: bDashboard, bookings: bBookings, patients: bPatients, doctors: bDoctors, services: bServices, invoices: bInvoices, packages: bPackages, messages: bMessages, calls: bCalls, automations: bAutomations, integrations: bIntegrations, waitlist: bWaitlist, settings: bSettings };
  if (map[sec]) map[sec]();
}

/* ---------- Modal form builder ---------- */
function annotateTables(root) {
  $$('table', root).forEach((t) => {
    const heads = $$('thead th', t).map((th) => th.textContent.trim());
    $$('tbody tr', t).forEach((tr) => [...tr.children].forEach((td, i) => {
      if (heads[i]) td.dataset.label = heads[i];
      if (!td.querySelector(':scope > .cell-val')) {
        const s = document.createElement('span'); s.className = 'cell-val';
        while (td.firstChild) s.appendChild(td.firstChild);
        td.appendChild(s);
      }
    }));
  });
}
function openModal(title, bodyHtml) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = bodyHtml;
  annotateTables($('#modalBody'));
  $('#modal').classList.remove('hidden');
}
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modalX').addEventListener('click', closeModal);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });

/* fields: {k,label,type:text|number|textarea|select|checkbox|date|time|password,options:[[v,l]],help,full,dir} */
function formModal(title, fields, values, onSubmit, submitLabel) {
  const html = '<form id="genForm"><div class="form-grid">' + fields.map((f) => {
    const v = values[f.k] ?? '';
    let input;
    if (f.type === 'textarea') input = `<textarea name="${f.k}" rows="${f.rows || 3}" placeholder="${esc(f.ph || '')}">${esc(v)}</textarea>`;
    else if (f.type === 'select') input = `<select name="${f.k}">${f.options.map(([val, lab]) => `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
    else if (f.type === 'checkbox') input = `<label style="display:flex;gap:9px;align-items:center;background:var(--mint);padding:12px 15px;border-radius:12px;cursor:pointer"><input type="checkbox" name="${f.k}" ${v ? 'checked' : ''} style="width:auto"> ${esc(f.label)}</label>`;
    else input = `<input name="${f.k}" type="${f.type || 'text'}" value="${esc(v)}" placeholder="${esc(f.ph || '')}" ${f.dir ? `dir="${f.dir}" style="text-align:left"` : ''}>`;
    return `<div class="${f.full || f.type === 'textarea' ? 'full' : ''}">${f.type === 'checkbox' ? '' : `<label>${esc(f.label)}</label>`}${input}${f.help ? `<p class="help">${esc(f.help)}</p>` : ''}</div>`;
  }).join('') + `</div><p class="form-error hidden" id="genErr" style="margin-top:15px"></p>
    <div class="modal-actions"><button class="btn btn-primary" type="submit">${submitLabel || 'حفظ'}</button>
    <button class="btn btn-ghost" type="button" data-act="close-modal">إلغاء</button></div></form>`;
  openModal(title, html);
  $('#genForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target); const out = {};
    fields.forEach((f) => {
      if (f.type === 'checkbox') out[f.k] = !!fd.get(f.k);
      else if (f.type === 'number') out[f.k] = Number(fd.get(f.k)) || 0;
      else out[f.k] = String(fd.get(f.k) ?? '').trim();
    });
    try { await onSubmit(out); closeModal(); }
    catch (ex) { const er = $('#genErr'); er.textContent = ex.message; er.classList.remove('hidden'); }
  });
}
async function crudSave(coll, id, data) {
  if (id) await api('/api/admin/' + coll + '/' + id, { method: 'PUT', body: data });
  else await api('/api/admin/' + coll, { method: 'POST', body: data });
  toast('اتحفظ بنجاح ✅'); await reload(true);
}
async function crudDelete(coll, id, label) {
  if (!confirm('متأكد إنك عايز تحذف ' + (label || 'العنصر ده') + '؟')) return;
  try { await api('/api/admin/' + coll + '/' + id, { method: 'DELETE' }); toast('اتحذف'); await reload(true); }
  catch (e) { toast(e.message, true); }
}

/* ---------- Dashboard ---------- */
const INT_LABELS = { calls: '📞 مكالمات AI', whatsapp: '💬 واتساب', sms: '✉️ SMS', payments: '💳 الدفع', email: '📧 البريد', ai: '🤖 الذكاء الاصطناعي', google: '🗓️ جوجل والتحليلات', storage: '🗄️ التخزين' };
function connBadge(st) {
  if (!st) return '<span class="conn-badge conn-off">غير مربوط</span>';
  if (st.connected) return '<span class="conn-badge conn-on">مربوط ✓</span>';
  if (st.configured) return '<span class="conn-badge conn-partial">جاهز — فعّله</span>';
  return '<span class="conn-badge conn-off">غير مربوط</span>';
}
function vDashboard() {
  const d = DB.dashboard;
  const maxBar = Math.max(1, ...d.last7.map((x) => x.bookings));
  return `
  <div class="cards">
    <div class="stat"><span class="ic">📅</span><small>حجوزات النهاردة</small><b>${d.todayBookings}</b></div>
    <div class="stat"><span class="ic">⏳</span><small>حجوزات قادمة</small><b>${d.upcoming}</b><small>${d.pendingConfirm} في انتظار التأكيد</small></div>
    <div class="stat"><span class="ic">🧑‍🤝‍🧑</span><small>إجمالي المرضى</small><b>${d.patients}</b></div>
    <div class="stat"><span class="ic">💰</span><small>إيراد الشهر (محصّل)</small><b>${money(d.monthRevenue)}</b><small>متبقي عند المرضى: ${money(d.outstanding)}</small></div>
    <div class="stat"><span class="ic">🚫</span><small>نسبة عدم الحضور</small><b>${d.noShowRate}%</b></div>
    <div class="stat"><span class="ic">🤖</span><small>مكالمات AI مجدولة</small><b>${d.scheduledCalls}</b><small>${d.queuedMessages} رسالة في الطابور</small></div>
  </div>
  <div class="panel">
    <div class="panel-head"><h3>🔌 حالة الربط والتكاملات</h3><button class="btn btn-ghost btn-sm" data-act="goto-integrations">إدارة الربط والمفاتيح</button></div>
    <div class="int-status-grid">
      ${Object.entries(INT_LABELS).map(([k, label]) => `<button class="int-status" data-act="goto-integrations"><span>${label}</span>${connBadge(d.integrations[k])}</button>`).join('')}
    </div>
    <p class="help" style="margin-top:13px">الخدمات غير المربوطة بتشتغل كطابور ومحاكاة داخل النظام — مفيش رسالة أو مكالمة حقيقية بتتبعت غير لما تربط المزود بمفاتيحك من صفحة الربط والتكاملات وتفعّلها.</p>
  </div>
  <div class="grid-2">
    <div class="panel"><h3>حجوزات آخر 7 أيام</h3>
      <div class="bars">${d.last7.map((x) => `<div class="bar-col"><b>${x.bookings}</b><div class="bar" style="height:${Math.max(4, x.bookings / maxBar * 105)}px"></div><small>${x.label}</small></div>`).join('')}</div>
    </div>
    <div class="panel"><h3>الأكثر طلبًا</h3>
      <div class="list-rows">
        ${d.topServices.map((x) => `<div class="list-row"><span>🦷 ${esc(x.name)}</span><b>${x.n} حجز</b></div>`).join('') || '<p class="empty">لسه مفيش حجوزات</p>'}
        ${d.topDoctors.map((x) => `<div class="list-row"><span>👨‍⚕️ ${esc(x.name)}</span><b>${x.n} حجز</b></div>`).join('')}
      </div>
    </div>
  </div>
  <div class="panel">
    <div class="panel-head"><h3>حجوزات النهاردة</h3><button class="btn btn-primary btn-sm" data-act="new-booking">+ حجز جديد</button></div>
    ${d.todayList.length ? `<div class="table-wrap"><table><thead><tr><th>الموعد</th><th>المريض</th><th>الدكتور</th><th>الخدمة</th><th>الشكوى</th><th>الحالة</th></tr></thead>
      <tbody>${d.todayList.map((b) => `<tr><td><b>${esc(b.timeLabel)}</b></td><td><b>${esc(b.patientName)}</b><br><small class="muted" dir="ltr">${esc(b.phone)}</small>${b.patientEmail ? `<br><small class="muted" dir="ltr">${esc(b.patientEmail)}</small>` : ''}</td><td>${esc(b.doctorName)}</td><td>${esc(b.serviceName)}</td><td>${esc(b.complaint || '—')}</td><td>${badge(b.status)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="empty">مفيش حجوزات النهاردة لسه — شارك رابط الحجز أو ضيف حجز يدوي.</p>'}
  </div>
  <div class="panel">
    <h3>بيانات تجريبية</h3>
    <p class="muted">النظام جاي بمرضى وحجوزات وفواتير تجريبية عشان تشوف الشكل شغال. لما تجهز للتشغيل الفعلي احذفها مرة واحدة.</p>
    <button class="btn btn-danger btn-sm" id="clearSeed" style="margin-top:13px">حذف البيانات التجريبية</button>
  </div>`;
}
function bDashboard() {
  const b = $('#clearSeed');
  if (b) b.addEventListener('click', async () => {
    if (!confirm('هيتم حذف المرضى والحجوزات والفواتير والباقات التجريبية بس. متأكد؟')) return;
    await api('/api/admin/seed/clear', { method: 'POST' });
    toast('اتحذفت البيانات التجريبية'); reload(true);
  });
}

/* ---------- Bookings ---------- */
let bkFilter = { status: '', q: '', date: '' };
function vBookings() {
  let list = DB.bookings.filter((b) =>
    (!bkFilter.status || b.status === bkFilter.status) &&
    (!bkFilter.date || b.date === bkFilter.date) &&
    (!bkFilter.q || (b.patientName + b.phone + (b.patientEmail || '') + b.code + b.doctorName + b.serviceName + (b.complaint || '')).includes(bkFilter.q)));
  return `
  <div class="toolbar">
    <input id="bkQ" placeholder="🔎 ابحث باسم المريض أو الموبايل أو كود الحجز" value="${esc(bkFilter.q)}">
    <select id="bkStatus"><option value="">كل الحالات</option>${['pending', 'confirmed', 'completed', 'cancelled', 'no_show'].map((s) => `<option value="${s}" ${bkFilter.status === s ? 'selected' : ''}>${ST[s]}</option>`).join('')}</select>
    <input id="bkDate" type="date" value="${esc(bkFilter.date)}">
    <button class="btn btn-primary" data-act="new-booking">+ حجز جديد</button>
  </div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>الموعد</th><th>المريض</th><th>الدكتور / الخدمة</th><th>الشكوى</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
  ${list.map((b) => `<tr>
    <td><b>${esc(b.dateLabel)}</b><br>${esc(b.timeLabel)}<br><small class="muted">${esc(b.code)}</small></td>
    <td><b>${esc(b.patientName)}</b><br><small dir="ltr">${esc(b.phone)}</small>${b.patientEmail ? `<br><small class="muted" dir="ltr">${esc(b.patientEmail)}</small>` : ''}</td>
    <td>${esc(b.doctorName)}<br><small class="muted">${esc(b.serviceName)}</small></td>
    <td style="max-width:220px">${esc(b.complaint || '—')}</td>
    <td>${badge(b.status)}</td>
    <td><div class="row-actions">
      ${b.status === 'pending' ? `<button class="icon-btn ok" data-bk-status="${b.id}|confirmed">تأكيد</button>` : ''}
      ${['pending', 'confirmed'].includes(b.status) ? `<button class="icon-btn ok" data-bk-status="${b.id}|completed">حضر وتم</button>
      <button class="icon-btn" data-bk-reschedule="${b.id}">إعادة جدولة</button>
      <button class="icon-btn danger" data-bk-status="${b.id}|no_show">لم يحضر</button>
      <button class="icon-btn danger" data-bk-status="${b.id}|cancelled">إلغاء</button>` : ''}
      <a class="icon-btn" target="_blank" href="https://wa.me/${b.phone.replace(/^0/, '20')}?text=${encodeURIComponent('أهلًا ' + b.patientName + '، معاك عيادة لؤلؤ لطب الأسنان بخصوص حجزك ' + b.code)}">واتساب</a>
    </div></td></tr>`).join('') || '<tr><td colspan="6"><p class="empty">مفيش حجوزات مطابقة</p></td></tr>'}
  </tbody></table></div></div>
  <p class="help">كل تغيير حالة بيولّد رسائله ومكالماته تلقائيًا: التأكيد يبعت للمريض، الإلغاء يعرض الموعد على قائمة الانتظار، وإتمام الزيارة يجدول متابعة وطلب تقييم.</p>`;
}
function bBookings() {
  $('#bkQ').addEventListener('input', (e) => { bkFilter.q = e.target.value; const pos = e.target.selectionStart; render('bookings'); const el = $('#bkQ'); el.focus(); el.setSelectionRange(pos, pos); });
  $('#bkStatus').addEventListener('change', (e) => { bkFilter.status = e.target.value; render('bookings'); });
  $('#bkDate').addEventListener('change', (e) => { bkFilter.date = e.target.value; render('bookings'); });
  $$('[data-bk-status]').forEach((btn) => btn.addEventListener('click', async () => {
    const [id, status] = btn.dataset.bkStatus.split('|');
    if (['cancelled', 'no_show'].includes(status) && !confirm('متأكد؟ هيتولد رسائل/مكالمات متابعة تلقائيًا.')) return;
    try { await api('/api/admin/bookings/' + id + '/status', { method: 'POST', body: { status } }); toast('اتحدثت حالة الحجز'); await reload(true); }
    catch (e) { toast(e.message, true); }
  }));
  $$('[data-bk-reschedule]').forEach((btn) => btn.addEventListener('click', () => rescheduleModal(btn.dataset.bkReschedule)));
}
function bookingModal() {
  formModal('حجز جديد', [
    { k: 'patientName', label: 'اسم المريض *' },
    { k: 'phone', label: 'رقم الموبايل (واتساب) *', dir: 'ltr' },
    { k: 'serviceId', label: 'الخدمة', type: 'select', options: DB.services.filter((s) => s.active).map((s) => [s.id, s.name]) },
    { k: 'doctorId', label: 'الدكتور', type: 'select', options: DB.doctors.filter((d) => d.active).map((d) => [d.id, d.name + ' — ' + d.specialty]) },
    { k: 'date', label: 'التاريخ', type: 'date' },
    { k: 'time', label: 'الوقت (مثال 17:30)', ph: '17:30', dir: 'ltr', help: 'لازم يكون ضمن جدول الدكتور ومش محجوز — النظام هيتحقق ويرفض التكرار.' },
    { k: 'complaint', label: 'شكوى المريض / حالته', type: 'textarea', full: true, help: 'بتوصل للدكتور في تنبيه الحجز قبل الزيارة.' },
  ], { date: new Date().toISOString().slice(0, 10) }, async (out) => {
    const r = await api('/api/admin/bookings', { method: 'POST', body: out });
    toast('اتعمل الحجز ' + r.booking.code + ' واتولدت رسالة التأكيد وتنبيه الدكتور ومكالمة AI');
    await reload(true);
  }, 'إنشاء الحجز');
}
function rescheduleModal(id) {
  const b = DB.bookings.find((x) => x.id === id);
  formModal('إعادة جدولة — ' + b.patientName, [
    { k: 'date', label: 'التاريخ الجديد', type: 'date' },
    { k: 'time', label: 'الوقت الجديد (مثال 18:00)', dir: 'ltr', help: 'مع ' + b.doctorName + ' — لازم يكون موعد فاضي في جدوله.' },
  ], { date: b.date, time: b.time }, async (out) => {
    await api('/api/admin/bookings/' + id + '/reschedule', { method: 'POST', body: out });
    toast('اتعدل الموعد واتبعتت رسالة للمريض'); await reload(true);
  }, 'تثبيت الموعد الجديد');
}

/* ---------- Patients ---------- */
let patQ = '';
function vPatients() {
  const list = DB.patients.filter((p) => !patQ || (p.name + p.phone + (p.email || '')).includes(patQ));
  return `
  <div class="toolbar">
    <input id="patQ" placeholder="🔎 ابحث باسم المريض أو الموبايل" value="${esc(patQ)}">
    <button class="btn btn-primary" id="addPatient">+ مريض جديد</button>
  </div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>المريض</th><th>العمر / النوع</th><th>تنبيهات طبية</th><th>زيارات</th><th>حجوزات</th><th>خطة علاج</th><th>إجراءات</th></tr></thead><tbody>
  ${list.map((p) => {
    const bks = DB.bookings.filter((b) => b.patientId === p.id);
    const next = bks.filter((b) => ['pending', 'confirmed'].includes(b.status)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    return `<tr>
    <td><b>${esc(p.name)}</b>${p.account ? ' <span class="badge-st st-confirmed">👤 صاحب حساب</span>' : ''}<br><small dir="ltr">${esc(p.phone)}</small>${p.email ? '<br><small dir="ltr">' + esc(p.email) + '</small>' : ''}${p.seed ? ' <span class="badge-st st-pending">تجريبي</span>' : ''}</td>
    <td>${p.age || '—'} ${esc(p.gender || '')}</td>
    <td>${p.allergies ? '⚠️ ' + esc(p.allergies) : '—'}${p.conditions ? '<br>' + esc(p.conditions) : ''}</td>
    <td>${(p.visits || []).length}</td>
    <td>${bks.length}${next ? '<br><small class="muted">القادم: ' + esc(next.dateLabel) + ' ' + esc(next.timeLabel) + '</small>' : ''}</td>
    <td>${(p.plan || []).map((pl) => esc(pl.title) + ' (' + pl.done + '/' + pl.total + ')').join('<br>') || '—'}</td>
    <td><div class="row-actions">
      <button class="icon-btn" data-pat-view="${p.id}">الملف</button>
      <button class="icon-btn" data-pat-edit="${p.id}">تعديل</button>
      <button class="icon-btn danger" data-pat-del="${p.id}">حذف</button>
    </div></td></tr>`;
  }).join('') || '<tr><td colspan="7"><p class="empty">مفيش مرضى</p></td></tr>'}
  </tbody></table></div></div>`;
}
function patientFields() {
  return [
    { k: 'name', label: 'الاسم بالكامل *' }, { k: 'phone', label: 'الموبايل', dir: 'ltr' },
    { k: 'age', label: 'العمر', type: 'number' },
    { k: 'gender', label: 'النوع', type: 'select', options: [['', '—'], ['ذكر', 'ذكر'], ['أنثى', 'أنثى']] },
    { k: 'email', label: 'البريد الإلكتروني', dir: 'ltr' },
    { k: 'allergies', label: 'حساسية (تنبيه مهم)', ph: 'مثال: بنسلين' },
    { k: 'conditions', label: 'أمراض مزمنة / أدوية', type: 'textarea', full: true },
    { k: 'notes', label: 'ملاحظات داخلية', type: 'textarea', full: true },
    { k: 'newPassword', label: 'تعيين / إعادة تعيين كلمة سر حساب المريض (اختياري)', type: 'password', full: true, help: 'سيبها فاضية لو مش عايز تغيرها. لو كتبت كلمة سر جديدة والمريض عنده إيميل، هيقدر يدخل بيها على حسابه في الموقع.' },
  ];
}
function bPatients() {
  $('#patQ').addEventListener('input', (e) => { patQ = e.target.value; const pos = e.target.selectionStart; render('patients'); const el = $('#patQ'); el.focus(); el.setSelectionRange(pos, pos); });
  $('#addPatient').addEventListener('click', () => formModal('مريض جديد', patientFields(), {}, (out) => crudSave('patients', null, { ...out, visits: [], plan: [] })));
  $$('[data-pat-edit]').forEach((b) => b.addEventListener('click', () => {
    const p = DB.patients.find((x) => x.id === b.dataset.patEdit);
    formModal('تعديل — ' + p.name, patientFields(), p, (out) => crudSave('patients', p.id, out));
  }));
  $$('[data-pat-del]').forEach((b) => b.addEventListener('click', () => crudDelete('patients', b.dataset.patDel, 'المريض')));
  $$('[data-pat-view]').forEach((b) => b.addEventListener('click', () => patientFile(b.dataset.patView)));
}
function patientFile(id) {
  const p = DB.patients.find((x) => x.id === id);
  const bks = DB.bookings.filter((x) => x.patientId === id);
  const invs = DB.invoices.filter((x) => x.patientId === id);
  const pkgs = DB.packages.filter((x) => x.patientId === id);
  openModal('ملف المريض', `
    <div class="patient-head"><div class="avatar">${esc(p.name.trim()[0] || 'م')}</div>
      <div><b style="font-size:1.3rem;color:var(--deep)">${esc(p.name)}</b><br>
      <span class="muted" dir="ltr">${esc(p.phone)}</span>${p.email ? ' · <span class="muted" dir="ltr">' + esc(p.email) + '</span>' : ''} · ${p.age || '—'} سنة · ${esc(p.gender || '')}${p.account ? ' · <span class="badge-st st-confirmed">👤 صاحب حساب</span>' : ''}
      ${p.allergies ? '<br><span style="color:#A12B2B;font-weight:900">⚠️ حساسية: ' + esc(p.allergies) + '</span>' : ''}
      ${p.conditions ? '<br>' + esc(p.conditions) : ''}</div></div>
    <h4 style="color:var(--deep);margin:14px 0 9px">خطة العلاج</h4>
    ${(p.plan || []).length ? (p.plan || []).map((pl, i) => `<div class="list-row" style="margin-bottom:9px"><span>${esc(pl.title)}<br><small class="muted">${(pl.steps || []).join(' ← ')}</small></span><span><b>${pl.done}/${pl.total}</b> <button class="icon-btn ok" data-plan-step="${i}">أنجز خطوة ✓</button></span></div>`).join('') : '<p class="muted">مفيش خطة علاج مسجلة.</p>'}
    <button class="btn btn-ghost btn-sm" id="addPlan">+ إضافة خطة علاج</button>
    <h4 style="color:var(--deep);margin:20px 0 9px">الزيارات السابقة</h4>
    ${(p.visits || []).length ? (p.visits || []).map((v) => `<div class="list-row" style="margin-bottom:9px"><span>${esc(v.service)} — ${esc(v.doctor)}<br><small class="muted">${esc(v.note || '')}</small></span><b>${esc(v.date)}</b></div>`).join('') : '<p class="muted">لسه مفيش زيارات مكتملة.</p>'}
    <h4 style="color:var(--deep);margin:20px 0 9px">الحجوزات</h4>
    ${bks.length ? bks.map((b) => `<div class="list-row" style="margin-bottom:9px"><span>${esc(b.serviceName)} مع ${esc(b.doctorName)}<br><small class="muted">${esc(b.complaint || '')}</small></span><span>${esc(b.dateLabel)} ${esc(b.timeLabel)} ${badge(b.status)}</span></div>`).join('') : '<p class="muted">مفيش حجوزات.</p>'}
    <h4 style="color:var(--deep);margin:20px 0 9px">الفواتير والباقات</h4>
    ${invs.map((i) => `<div class="list-row" style="margin-bottom:9px"><span>${esc(i.number)} — ${(i.items || []).map((x) => esc(x.name)).join('، ')}</span><span><b>${money(i.paid)} / ${money(i.total)}</b> ${badge(i.status)}</span></div>`).join('')}
    ${pkgs.map((x) => `<div class="list-row" style="margin-bottom:9px"><span>🎟️ ${esc(x.name)}</span><b>متبقي ${x.totalSessions - x.usedSessions} جلسة</b></div>`).join('')}
    ${!invs.length && !pkgs.length ? '<p class="muted">مفيش فواتير أو باقات.</p>' : ''}
    ${p.notes ? '<h4 style="color:var(--deep);margin:20px 0 9px">ملاحظات</h4><p>' + esc(p.notes) + '</p>' : ''}
  `);
  $$('[data-plan-step]').forEach((btn) => btn.addEventListener('click', async () => {
    const plan = JSON.parse(JSON.stringify(p.plan || []));
    const pl = plan[+btn.dataset.planStep];
    if (pl.done < pl.total) pl.done += 1;
    await api('/api/admin/patients/' + p.id, { method: 'PUT', body: { plan } });
    toast('اتسجلت الخطوة'); await reload(true); patientFile(id);
  }));
  $('#addPlan').addEventListener('click', () => {
    formModal('خطة علاج جديدة — ' + p.name, [
      { k: 'title', label: 'عنوان الخطة', full: true, ph: 'مثال: زراعة ضرس + تاج زيركون' },
      { k: 'steps', label: 'الخطوات (كل خطوة في سطر)', type: 'textarea', full: true, rows: 4 },
    ], {}, async (out) => {
      const steps = out.steps.split('\n').map((s) => s.trim()).filter(Boolean);
      const plan = [...(p.plan || []), { id: 'pl_' + Date.now(), title: out.title, steps, done: 0, total: Math.max(1, steps.length) }];
      await api('/api/admin/patients/' + p.id, { method: 'PUT', body: { plan } });
      toast('اتضافت خطة العلاج'); await reload(true); patientFile(id);
    });
  });
}

/* ---------- Doctors / Services ---------- */
const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
function vDoctors() {
  return `<div class="toolbar"><button class="btn btn-primary" id="addDoctor">+ دكتور جديد</button></div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>الدكتور</th><th>التخصص</th><th>أيام العمل</th><th>المواعيد</th><th>مدة الكشف</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
  ${DB.doctors.map((d) => `<tr>
    <td><div style="display:flex;gap:11px;align-items:center"><img src="${esc(d.photo)}" style="width:46px;height:46px;border-radius:50%;object-fit:cover;object-position:top"><span><b>${esc(d.name)}</b><br><small class="muted">${esc(d.title)}</small></span></div></td>
    <td>${esc(d.specialty)}<br><small class="muted">خبرة ${d.exp} سنة · ⭐ ${d.rating}</small></td>
    <td>${d.days.map((x) => DAY_NAMES[x]).join('، ')}</td>
    <td dir="ltr" style="text-align:right">${esc(d.start)} – ${esc(d.end)}</td>
    <td>${d.slot} دقيقة</td>
    <td>${d.active ? '<span class="badge-st st-confirmed">شغال</span>' : '<span class="badge-st st-cancelled">موقوف</span>'}${(d.offDates || []).length ? '<br><small class="muted">إجازة: ' + d.offDates.join('، ') + '</small>' : ''}</td>
    <td><div class="row-actions"><button class="icon-btn" data-doc-edit="${d.id}">تعديل الجدول</button><button class="icon-btn danger" data-doc-del="${d.id}">حذف</button></div></td>
  </tr>`).join('')}</tbody></table></div></div>
  <p class="help">جدول الدكتور هو اللي بيحدد المواعيد الفاضية في صفحة الحجز. أيام الإجازة الاستثنائية بتتقفل تلقائيًا من الحجز.</p>`;
}
function doctorModal(d) {
  const isNew = !d;
  d = d || { days: [6, 0, 1, 2, 3, 4], start: '14:00', end: '22:00', slot: 30, active: true, exp: 5, rating: 4.9, reviews: 0, photo: '' };
  openModal(isNew ? 'دكتور جديد' : 'تعديل — ' + d.name, `
    <form id="docForm"><div class="form-grid">
      <div><label>الاسم</label><input name="name" value="${esc(d.name || '')}" required></div>
      <div><label>المسمى الوظيفي</label><input name="title" value="${esc(d.title || '')}"></div>
      <div><label>التخصص</label><input name="specialty" value="${esc(d.specialty || '')}"></div>
      <div><label>موبايل الدكتور (لتنبيهات الحجز)</label><input name="phone" dir="ltr" style="text-align:left" value="${esc(d.phone || '')}"></div>
      <div><label>سنوات الخبرة</label><input name="exp" type="number" value="${d.exp}"></div>
      <div><label>التقييم</label><input name="rating" type="number" step="0.1" min="0" max="5" value="${d.rating}"></div>
      <div class="full"><label>رابط الصورة</label><input name="photo" dir="ltr" style="text-align:left" value="${esc(d.photo || '')}"></div>
      <div class="full"><label>نبذة</label><textarea name="bio" rows="2">${esc(d.bio || '')}</textarea></div>
      <div class="full"><label>أيام العمل</label><div class="days-pick">
        ${DAY_NAMES.map((n, i) => `<label><input type="checkbox" name="day${i}" ${d.days.includes(i) ? 'checked' : ''}> ${n}</label>`).join('')}
      </div></div>
      <div><label>من الساعة</label><input name="start" type="time" value="${esc(d.start)}"></div>
      <div><label>إلى الساعة</label><input name="end" type="time" value="${esc(d.end)}"></div>
      <div><label>مدة الكشف (دقيقة)</label><input name="slot" type="number" min="10" step="5" value="${d.slot}"></div>
      <div><label>أيام إجازة استثنائية</label><input name="offDates" dir="ltr" style="text-align:left" value="${esc((d.offDates || []).join(', '))}" placeholder="2026-12-31, 2027-01-01"><p class="help">تواريخ بصيغة YYYY-MM-DD مفصولة بفاصلة.</p></div>
      <div class="full"><label style="display:flex;gap:9px;align-items:center;background:var(--mint);padding:12px 15px;border-radius:12px;cursor:pointer"><input type="checkbox" name="active" ${d.active ? 'checked' : ''} style="width:auto"> الدكتور متاح للحجز على الموقع</label></div>
    </div>
    <div class="modal-actions"><button class="btn btn-primary" type="submit">حفظ</button>
    <button class="btn btn-ghost" type="button" data-act="close-modal">إلغاء</button></div></form>`);
  $('#docForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const out = {
      name: fd.get('name'), title: fd.get('title'), specialty: fd.get('specialty'), phone: fd.get('phone'),
      exp: Number(fd.get('exp')) || 0, rating: Number(fd.get('rating')) || 0, reviews: d.reviews || 0,
      photo: fd.get('photo'), bio: fd.get('bio'), start: fd.get('start'), end: fd.get('end'),
      slot: Number(fd.get('slot')) || 30, active: !!fd.get('active'),
      days: DAY_NAMES.map((_, i) => i).filter((i) => fd.get('day' + i)),
      offDates: String(fd.get('offDates') || '').split(',').map((s) => s.trim()).filter(Boolean),
    };
    try { await crudSave('doctors', isNew ? null : d.id, out); closeModal(); }
    catch (ex) { toast(ex.message, true); }
  });
}
function bDoctors() {
  $('#addDoctor').addEventListener('click', () => doctorModal(null));
  $$('[data-doc-edit]').forEach((b) => b.addEventListener('click', () => doctorModal(DB.doctors.find((d) => d.id === b.dataset.docEdit))));
  $$('[data-doc-del]').forEach((b) => b.addEventListener('click', () => crudDelete('doctors', b.dataset.docDel, 'الدكتور')));
}
function vServices() {
  return `<div class="toolbar"><button class="btn btn-primary" id="addService">+ خدمة جديدة</button></div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>الخدمة</th><th>التصنيف</th><th>السعر</th><th>المدة</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
  ${DB.services.map((s) => `<tr>
    <td><b>${esc(s.name)}</b><br><small class="muted">${esc(s.desc)}</small></td>
    <td>${esc(s.category)}</td>
    <td><b>${money(s.price)}</b><br><small class="muted">${esc(s.priceNote || '')}</small></td>
    <td>${s.duration} دقيقة</td>
    <td>${s.active ? '<span class="badge-st st-confirmed">ظاهرة</span>' : '<span class="badge-st st-cancelled">مخفية</span>'}</td>
    <td><div class="row-actions"><button class="icon-btn" data-srv-edit="${s.id}">تعديل</button><button class="icon-btn danger" data-srv-del="${s.id}">حذف</button></div></td>
  </tr>`).join('')}</tbody></table></div></div>`;
}
function serviceFields() {
  return [
    { k: 'name', label: 'اسم الخدمة *' },
    { k: 'category', label: 'التصنيف', type: 'select', options: ['جراحة', 'تقويم', 'تجميل', 'علاج', 'تركيبات', 'وقاية', 'أطفال'].map((x) => [x, x]) },
    { k: 'price', label: 'السعر (جنيه)', type: 'number' },
    { k: 'priceNote', label: 'ملحوظة السعر', ph: 'تبدأ من / للضرس الواحد' },
    { k: 'duration', label: 'المدة (دقيقة)', type: 'number' },
    { k: 'icon', label: 'الأيقونة', type: 'select', options: [['implant', '🦷 زراعة'], ['braces', '😬 تقويم'], ['smile', '✨ ابتسامة'], ['sparkle', '💎 تبييض'], ['root', '🌿 جذور'], ['fill', '🩹 حشو'], ['crown', '👑 تاج'], ['clean', '🫧 تنظيف'], ['kid', '🧒 أطفال'], ['surgery', '⚕️ جراحة']] },
    { k: 'desc', label: 'الوصف اللي يظهر للعميل', type: 'textarea', full: true },
    { k: 'active', label: 'ظاهرة على الموقع ومتاحة للحجز', type: 'checkbox', full: true },
  ];
}
function bServices() {
  $('#addService').addEventListener('click', () => formModal('خدمة جديدة', serviceFields(), { active: true, duration: 30 }, (out) => crudSave('services', null, out)));
  $$('[data-srv-edit]').forEach((b) => b.addEventListener('click', () => {
    const s = DB.services.find((x) => x.id === b.dataset.srvEdit);
    formModal('تعديل — ' + s.name, serviceFields(), s, (out) => crudSave('services', s.id, out));
  }));
  $$('[data-srv-del]').forEach((b) => b.addEventListener('click', () => crudDelete('services', b.dataset.srvDel, 'الخدمة')));
}

/* ---------- Invoices / Packages ---------- */
function vInvoices() {
  const total = DB.invoices.reduce((a, i) => a + i.total, 0);
  const paid = DB.invoices.reduce((a, i) => a + i.paid, 0);
  return `<div class="cards">
    <div class="stat"><small>إجمالي الفواتير</small><b>${money(total)}</b></div>
    <div class="stat"><small>المحصّل</small><b>${money(paid)}</b></div>
    <div class="stat"><small>المتبقي</small><b>${money(total - paid)}</b></div>
  </div>
  <div class="toolbar"><button class="btn btn-primary" id="addInvoice">+ فاتورة جديدة</button></div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>الفاتورة</th><th>المريض</th><th>البنود</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
  ${DB.invoices.map((i) => `<tr>
    <td><b>${esc(i.number)}</b><br><small class="muted">${esc(i.date)}</small></td>
    <td>${esc(i.patientName)}</td>
    <td>${(i.items || []).map((x) => esc(x.name) + ' × ' + (x.qty || 1)).join('<br>')}</td>
    <td>${money(i.total)}</td><td>${money(i.paid)}</td><td><b>${money(Math.max(0, i.total - i.paid))}</b></td>
    <td>${badge(i.status)}</td>
    <td><div class="row-actions">
      ${i.paid < i.total ? `<button class="icon-btn ok" data-inv-pay="${i.id}">تسجيل دفعة</button>` : ''}
      <button class="icon-btn danger" data-inv-del="${i.id}">حذف</button>
    </div></td></tr>`).join('') || '<tr><td colspan="8"><p class="empty">مفيش فواتير</p></td></tr>'}
  </tbody></table></div></div>
  <p class="help">الدفع الأونلاين (Paymob/Fawry/Stripe) بيتربط من صفحة «الربط والتكاملات» — لحد ما يتربط، تسجيل الدفعات هنا يدوي (كاش/فيزا في العيادة).</p>`;
}
function bInvoices() {
  $('#addInvoice').addEventListener('click', () => formModal('فاتورة جديدة', [
    { k: 'patientId', label: 'المريض', type: 'select', options: DB.patients.map((p) => [p.id, p.name]) },
    { k: 'itemName', label: 'البند / الخدمة' },
    { k: 'total', label: 'الإجمالي (جنيه)', type: 'number' },
    { k: 'paid', label: 'المدفوع الآن (جنيه)', type: 'number' },
  ], { paid: 0 }, (out) => crudSave('invoices', null, { ...out, patientName: patName(out.patientId) })));
  $$('[data-inv-pay]').forEach((b) => b.addEventListener('click', () => {
    const inv = DB.invoices.find((i) => i.id === b.dataset.invPay);
    formModal('تسجيل دفعة — ' + inv.number, [
      { k: 'amount', label: 'قيمة الدفعة (المتبقي ' + money(inv.total - inv.paid) + ')', type: 'number' },
    ], { amount: inv.total - inv.paid }, (out) => crudSave('invoices', inv.id, { paid: inv.paid + out.amount }));
  }));
  $$('[data-inv-del]').forEach((b) => b.addEventListener('click', () => crudDelete('invoices', b.dataset.invDel, 'الفاتورة')));
}
function vPackages() {
  return `<div class="toolbar"><button class="btn btn-primary" id="addPackage">+ باقة جلسات</button></div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>المريض</th><th>الباقة</th><th>الجلسات</th><th>المتبقي</th><th>السعر</th><th>تنتهي</th><th>إجراءات</th></tr></thead><tbody>
  ${DB.packages.map((p) => `<tr>
    <td><b>${esc(p.patientName)}</b></td><td>${esc(p.name)}</td>
    <td>${p.usedSessions} / ${p.totalSessions}
      <div style="height:8px;background:var(--mint2);border-radius:99px;margin-top:6px;min-width:110px"><div style="height:100%;width:${Math.min(100, p.usedSessions / Math.max(1, p.totalSessions) * 100)}%;background:linear-gradient(90deg,var(--teal),var(--aqua));border-radius:99px"></div></div></td>
    <td><b>${p.totalSessions - p.usedSessions} جلسة</b></td>
    <td>${money(p.price)}</td><td>${esc(p.expiry || '—')}</td>
    <td><div class="row-actions">
      <button class="icon-btn ok" data-pkg-use="${p.id}">استخدام جلسة ✓</button>
      <button class="icon-btn danger" data-pkg-del="${p.id}">حذف</button>
    </div></td></tr>`).join('') || '<tr><td colspan="7"><p class="empty">مفيش باقات</p></td></tr>'}
  </tbody></table></div></div>`;
}
function bPackages() {
  $('#addPackage').addEventListener('click', () => formModal('باقة جلسات جديدة', [
    { k: 'patientId', label: 'المريض', type: 'select', options: DB.patients.map((p) => [p.id, p.name]) },
    { k: 'name', label: 'اسم الباقة', ph: 'مثال: تقويم شفاف — 18 مرحلة' },
    { k: 'totalSessions', label: 'عدد الجلسات', type: 'number' },
    { k: 'price', label: 'السعر (جنيه)', type: 'number' },
    { k: 'expiry', label: 'تاريخ الانتهاء', type: 'date' },
  ], { totalSessions: 6 }, (out) => crudSave('packages', null, { ...out, patientName: patName(out.patientId), usedSessions: 0 })));
  $$('[data-pkg-use]').forEach((b) => b.addEventListener('click', async () => {
    const p = DB.packages.find((x) => x.id === b.dataset.pkgUse);
    if (p.usedSessions >= p.totalSessions) return toast('الباقة خلصت جلساتها', true);
    await crudSave('packages', p.id, { usedSessions: p.usedSessions + 1 });
  }));
  $$('[data-pkg-del]').forEach((b) => b.addEventListener('click', () => crudDelete('packages', b.dataset.pkgDel, 'الباقة')));
}

/* ---------- Messages / Calls ---------- */
let msgFilter = '';
function vMessages() {
  const list = DB.messages.filter((m) => !msgFilter || m.status === msgFilter || m.type === msgFilter);
  const typeLabel = { patient_confirm: 'تأكيد للمريض', doctor_alert: 'تنبيه الدكتور', reminder_24h: 'تذكير', confirmed: 'تأكيد نهائي', cancelled: 'إلغاء', rescheduled: 'تعديل موعد', followup: 'متابعة', review: 'طلب تقييم', waitlist_offer: 'عرض قائمة انتظار', no_show: 'إعادة حجز' };
  return `<div class="toolbar">
    <select id="msgFilter"><option value="">كل الرسائل</option>
      <option value="queued" ${msgFilter === 'queued' ? 'selected' : ''}>في الطابور</option>
      <option value="doctor_alert" ${msgFilter === 'doctor_alert' ? 'selected' : ''}>تنبيهات الدكتور</option>
      <option value="patient_confirm" ${msgFilter === 'patient_confirm' ? 'selected' : ''}>تأكيدات المرضى</option>
    </select>
    <button class="btn btn-ghost" id="runAuto2">▶ تشغيل الأوتوميشن الآن</button>
  </div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>النوع</th><th>إلى</th><th>نص الرسالة</th><th>مجدولة</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
  ${list.map((m) => `<tr>
    <td><b>${typeLabel[m.type] || esc(m.type)}</b><br><small class="muted">${esc(m.channel)}</small></td>
    <td>${esc(m.toName)}<br><small dir="ltr">${esc(m.to)}</small></td>
    <td style="max-width:380px;white-space:pre-wrap">${esc(m.text)}</td>
    <td><small>${new Date(m.scheduledFor).toLocaleString('ar-EG')}</small></td>
    <td>${badge(m.status)}</td>
    <td><div class="row-actions">
      ${m.waLink ? `<a class="icon-btn ok" target="_blank" href="${esc(m.waLink)}">إرسال واتساب ↗</a>` : ''}
      ${m.status === 'queued' ? `<button class="icon-btn" data-msg-sent="${m.id}">تعليم كمرسلة</button>` : ''}
      <button class="icon-btn danger" data-msg-del="${m.id}">حذف</button>
    </div></td></tr>`).join('') || '<tr><td colspan="6"><p class="empty">مفيش رسائل لسه — أول حجز جديد هيولّد تأكيد المريض وتنبيه الدكتور هنا.</p></td></tr>'}
  </tbody></table></div></div>
  <p class="help">دي رسائل مولّدة تلقائيًا من الأوتوميشن. لو واتساب Business API مربوط ومفعّل من صفحة التكاملات بتتبعت من الطابور، ولو مش مربوط تقدر تبعتها يدويًا بزرار «إرسال واتساب» أو تعلّمها كمرسلة. «أُرسلت (محاكاة)» معناها اتعالجت داخل النظام بس، مش إرسال حقيقي.</p>`;
}
function bMessages() {
  $('#msgFilter').addEventListener('change', (e) => { msgFilter = e.target.value; render('messages'); });
  $('#runAuto2').addEventListener('click', () => $('#runAutomation').click());
  $$('[data-msg-sent]').forEach((b) => b.addEventListener('click', () => crudSave('messages', b.dataset.msgSent, { status: 'sent_simulated', sentAt: new Date().toISOString() })));
  $$('[data-msg-del]').forEach((b) => b.addEventListener('click', () => crudDelete('messages', b.dataset.msgDel, 'الرسالة')));
}
let callFilter = '';
function vCalls() {
  const list = DB.calls.filter((c) => !callFilter || c.status === callFilter);
  const typeLabel = { confirm: 'تأكيد موعد', reminder: 'تذكير', followup: 'متابعة بعد علاج', rebook: 'إعادة حجز' };
  const st = DB.settings.integrationStatus.calls;
  return `<div class="panel" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
    <span style="font-size:1.7rem">🤖</span>
    <div style="flex:1;min-width:240px"><b style="color:var(--deep)">مركز مكالمات AI</b>
    <p class="muted">${st && st.connected ? 'مزود المكالمات مربوط ومفعّل — المكالمات المستحقة بتتنفذ من الطابور ده.' : 'مزود المكالمات مش مربوط بعد: المكالمات بتتجدول هنا بسكريبتها الكامل، وتسجل نتيجتها يدويًا، وأول ما تربط المزود من صفحة التكاملات هتتنفذ فعليًا من نفس الطابور.'}</p></div>
    ${connBadge(st)}
    <button class="btn btn-ghost btn-sm" data-act="goto-integrations">ربط مزود المكالمات</button>
  </div>
  <div class="toolbar">
    <select id="callFilter"><option value="">كل المكالمات</option>
      ${['scheduled', 'done', 'confirmed', 'rescheduled', 'no_answer', 'cancelled'].map((s) => `<option value="${s}" ${callFilter === s ? 'selected' : ''}>${ST[s]}</option>`).join('')}
    </select>
    <button class="btn btn-primary" id="addCall">+ مكالمة يدوية</button>
  </div>
  <div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>المريض</th><th>النوع</th><th>مجدولة</th><th>السكريبت</th><th>الحالة</th><th>تسجيل النتيجة</th></tr></thead><tbody>
  ${list.map((c) => `<tr>
    <td><b>${esc(c.patientName)}</b><br><small dir="ltr">${esc(c.phone)}</small><br><small class="muted">${esc(docName(c.doctorId))}</small></td>
    <td>${typeLabel[c.type] || esc(c.type)}</td>
    <td><small>${new Date(c.scheduledFor).toLocaleString('ar-EG')}</small><br><small class="muted">محاولات: ${c.attempts || 0}</small></td>
    <td style="max-width:340px"><button class="icon-btn" data-call-script="${c.id}">عرض السكريبت</button></td>
    <td>${badge(c.status)}</td>
    <td><div class="row-actions">
      ${c.status === 'scheduled' ? `
      <button class="icon-btn ok" data-call-out="${c.id}|confirmed">أكّد ✓</button>
      <button class="icon-btn" data-call-out="${c.id}|rescheduled">طلب تأجيل</button>
      <button class="icon-btn" data-call-out="${c.id}|no_answer">لم يرد</button>
      <button class="icon-btn danger" data-call-out="${c.id}|cancelled">ألغى</button>` : ''}
      <a class="icon-btn" href="tel:${esc(c.phone)}">اتصال يدوي</a>
    </div></td></tr>`).join('') || '<tr><td colspan="6"><p class="empty">مفيش مكالمات مجدولة — أول حجز هيجدول مكالمة تأكيد AI هنا تلقائيًا.</p></td></tr>'}
  </tbody></table></div></div>`;
}
function bCalls() {
  $('#callFilter').addEventListener('change', (e) => { callFilter = e.target.value; render('calls'); });
  $('#addCall').addEventListener('click', () => formModal('مكالمة AI يدوية', [
    { k: 'patientName', label: 'اسم المريض' }, { k: 'phone', label: 'رقم الموبايل', dir: 'ltr' },
    { k: 'type', label: 'نوع المكالمة', type: 'select', options: [['confirm', 'تأكيد موعد'], ['reminder', 'تذكير'], ['followup', 'متابعة بعد علاج'], ['rebook', 'إعادة حجز']] },
    { k: 'script', label: 'سكريبت المكالمة', type: 'textarea', full: true, rows: 4 },
  ], { script: 'أهلًا، مع حضرتك عيادة لؤلؤ لطب الأسنان. بنتصل نطمن على حضرتك ونأكد موعدك القادم. هل الوقت مناسب؟' },
  (out) => crudSave('calls', null, { ...out, status: 'scheduled', attempts: 0, scheduledFor: new Date().toISOString() })));
  $$('[data-call-script]').forEach((b) => b.addEventListener('click', () => {
    const c = DB.calls.find((x) => x.id === b.dataset.callScript);
    openModal('سكريبت المكالمة — ' + c.patientName, `<div class="script-box">${esc(c.script)}</div>
      <p class="help" style="margin-top:13px">ده النص اللي المساعد الصوتي هيقوله، متخصص باسم المريض وموعد والدكتور. تقدر تعدل قوالب المكالمات من «قواعد الأوتوميشن».</p>
      <div class="modal-actions"><button class="btn btn-primary" data-act="close-modal">تمام</button></div>`);
  }));
  $$('[data-call-out]').forEach((b) => b.addEventListener('click', async () => {
    const [id, status] = b.dataset.callOut.split('|');
    await crudSave('calls', id, { status });
    if (status === 'confirmed') toast('المريض أكّد — متنساش تأكد الحجز من صفحة الحجوزات');
  }));
}

/* ---------- Automations / Waitlist ---------- */
function fmtWhen(iso) {
  if (!iso) return 'لسه ما اشتغلش';
  const d = new Date(iso);
  return d.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'numeric' }) + ' — ' +
    d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
}
function vAutomations() {
  const a = (DB.dashboard && DB.dashboard.automation) || {};
  return `<div class="panel">
    <div class="panel-head"><h3>🤖 الأوتوميشن شغال تلقائيًا</h3><span class="badge-st st-confirmed">مفعّل على طول</span></div>
    <p class="help" style="font-size:.95rem">مش لازم تشغّله كل مرة: القواعد المفعّلة تحت بتفضل شغالة. الحجز الجديد والتأكيد والإلغاء وإتمام الزيارة بيولّدوا رسالة المريض وتنبيه الدكتور ومكالمة التأكيد لحظيًا، والحاجات المجدولة (تذكير قبل الموعد، متابعة، طلب تقييم، مكالمات مستحقة) بتتنفذ لوحدها بالجدولة. زر «تشغيل الأوتوميشن الآن» فوق للتشغيل الفوري والاختبار بس.</p>
    <div class="cards" style="margin:16px 0 4px">
      <div class="stat"><small>قواعد مفعّلة</small><b>${a.enabledRules ?? '—'} / ${a.totalRules ?? '—'}</b></div>
      <div class="stat"><small>رسائل في الطابور</small><b>${a.queuedMessages ?? '—'}</b><small>${a.providerConnected ? 'واتساب مربوط والإرسال فعلي' : 'لسه تجهيز/محاكاة — واتساب مش مربوط'}</small></div>
      <div class="stat"><small>مكالمات AI مجدولة</small><b>${a.scheduledCalls ?? '—'}</b><small>${a.callsProviderConnected ? 'مزود المكالمات مربوط' : 'لسه في الطابور — مزود المكالمات مش مربوط'}</small></div>
      <div class="stat"><small>آخر تشغيل</small><b style="font-size:1.05rem;line-height:1.7">${esc(fmtWhen(a.lastRunAt))}</b><small>${a.lastRunAt ? 'اتجهزت ' + (a.lastProcessed || 0) + ' رسالة مستحقة' : 'هيشتغل مع أول حاجة مستحقة'}</small></div>
      <div class="stat"><small>أقرب حاجة مجدولة</small><b style="font-size:1.05rem;line-height:1.7">${a.nextScheduledAt ? esc(fmtWhen(a.nextScheduledAt)) : 'مفيش حاجة مجدولة دلوقتي'}</b></div>
    </div>
  </div>
  <p class="muted" style="margin-bottom:20px">كل قاعدة تقدر تشغلها أو توقفها وتعدل نصها وتوقيتها. المتغيرات المتاحة في النص: <b dir="ltr">{name} {doctor} {service} {date} {time} {clinic} {code} {complaint} {address}</b></p>
  <div class="auto-grid">
  ${DB.automations.map((a) => `<article class="auto-card">
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start">
      <h3>${esc(a.name)}</h3>
      <label class="switch"><input type="checkbox" data-auto-toggle="${a.id}" ${a.enabled ? 'checked' : ''}><span class="track"></span></label>
    </div>
    <p>${esc(a.desc)}</p>
    <p><b style="color:var(--teal-dark)">التوقيت:</b> ${esc(a.timing)}</p>
    <div class="auto-tpl">${esc(a.template)}</div>
    <div class="row-actions" style="margin-top:15px"><button class="icon-btn" data-auto-edit="${a.id}">تعديل النص والتوقيت</button></div>
  </article>`).join('')}
  </div>`;
}
function bAutomations() {
  $$('[data-auto-toggle]').forEach((t) => t.addEventListener('change', async () => {
    await api('/api/admin/automations/' + t.dataset.autoToggle, { method: 'PUT', body: { enabled: t.checked } });
    toast(t.checked ? 'القاعدة اشتغلت' : 'القاعدة وقفت');
    DB = await api('/api/admin/all'); updateBadges();
  }));
  $$('[data-auto-edit]').forEach((b) => b.addEventListener('click', () => {
    const a = DB.automations.find((x) => x.id === b.dataset.autoEdit);
    formModal('تعديل — ' + a.name, [
      { k: 'timing', label: 'التوقيت', full: true },
      { k: 'template', label: 'نص الرسالة / سكريبت المكالمة', type: 'textarea', full: true, rows: 6, help: 'المتغيرات: {name} {doctor} {service} {date} {time} {clinic} {code} {complaint} {address} {reviewUrl}' },
      { k: 'enabled', label: 'القاعدة شغالة', type: 'checkbox', full: true },
    ], a, (out) => crudSave('automations', a.id, out));
  }));
}
function vWaitlist() {
  return `<div class="panel" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:none;border-radius:0">
  <table><thead><tr><th>المريض</th><th>الدكتور</th><th>الخدمة</th><th>اليوم المطلوب</th><th>ملحوظة</th><th>الحالة</th><th>إجراءات</th></tr></thead><tbody>
  ${DB.waitlist.map((w) => `<tr>
    <td><b>${esc(w.name)}</b><br><small dir="ltr">${esc(w.phone)}</small></td>
    <td>${esc(docName(w.doctorId))}</td><td>${esc(srvName(w.serviceId))}</td>
    <td>${esc(w.date || 'أقرب موعد')}</td><td>${esc(w.note || '—')}</td><td>${badge(w.status)}</td>
    <td><div class="row-actions">
      <a class="icon-btn ok" target="_blank" href="https://wa.me/${w.phone.replace(/^0/, '20')}?text=${encodeURIComponent('أهلًا ' + w.name + '، معاك عيادة لؤلؤ. فضي موعد مناسب لحضرتك، تحب نثبته؟')}">واتساب</a>
      ${w.status !== 'booked' ? `<button class="icon-btn" data-wl-booked="${w.id}">تم الحجز ✓</button>` : ''}
      <button class="icon-btn danger" data-wl-del="${w.id}">حذف</button>
    </div></td></tr>`).join('') || '<tr><td colspan="7"><p class="empty">قائمة الانتظار فاضية</p></td></tr>'}
  </tbody></table></div></div>
  <p class="help">أول ما حجز يتلغي، أول مريض منتظر لنفس الدكتور بيوصله عرض الموعد تلقائيًا في رسائل التأكيد والتنبيهات.</p>`;
}
function bWaitlist() {
  $$('[data-wl-booked]').forEach((b) => b.addEventListener('click', () => crudSave('waitlist', b.dataset.wlBooked, { status: 'booked' })));
  $$('[data-wl-del]').forEach((b) => b.addEventListener('click', () => crudDelete('waitlist', b.dataset.wlDel, 'طلب الانتظار')));
}

/* ---------- Reports ---------- */
function vReports() {
  const d = DB.dashboard;
  const byStatus = {};
  DB.bookings.forEach((b) => { byStatus[b.status] = (byStatus[b.status] || 0) + 1; });
  return `<div class="cards">
    <div class="stat"><small>إيراد الشهر المحصّل</small><b>${money(d.monthRevenue)}</b></div>
    <div class="stat"><small>متبقي عند المرضى</small><b>${money(d.outstanding)}</b></div>
    <div class="stat"><small>نسبة عدم الحضور</small><b>${d.noShowRate}%</b></div>
    <div class="stat"><small>إجمالي الحجوزات</small><b>${DB.bookings.length}</b></div>
    <div class="stat"><small>رسائل مولّدة بالأوتوميشن</small><b>${DB.messages.length}</b></div>
    <div class="stat"><small>مكالمات AI</small><b>${DB.calls.length}</b><small>${DB.calls.filter((c) => c.status === 'confirmed').length} أكدت الحضور</small></div>
  </div>
  <div class="grid-2">
    <div class="panel"><h3>الحجوزات حسب الحالة</h3><div class="list-rows">
      ${Object.entries(byStatus).map(([s, n]) => `<div class="list-row"><span>${badge(s)}</span><b>${n}</b></div>`).join('') || '<p class="empty">لا بيانات</p>'}
    </div></div>
    <div class="panel"><h3>أكثر الخدمات والأطباء طلبًا</h3><div class="list-rows">
      ${d.topServices.map((x) => `<div class="list-row"><span>🦷 ${esc(x.name)}</span><b>${x.n} حجز</b></div>`).join('')}
      ${d.topDoctors.map((x) => `<div class="list-row"><span>👨‍⚕️ ${esc(x.name)}</span><b>${x.n} حجز</b></div>`).join('')}
    </div></div>
  </div>
  <div class="panel"><h3>حجوزات آخر 7 أيام</h3>
    <div class="bars">${d.last7.map((x) => `<div class="bar-col"><b>${x.bookings}</b><div class="bar" style="height:${Math.max(4, x.bookings / Math.max(1, ...d.last7.map((y) => y.bookings)) * 105)}px"></div><small>${x.label}<br>${money(x.revenue)}</small></div>`).join('')}</div>
  </div>`;
}

/* ---------- Integrations ---------- */
/* secret:true => masked after save, show/hide eye, clear button.
   Values are stored server-side only, never in the repo or seed. */
const INTEGRATIONS = [
  { key: 'calls', icon: '📞', title: 'مكالمات AI الصوتية', desc: 'المساعد الصوتي اللي بيتصل بالمرضى يأكد المواعيد ويتابع بعد العلاج.', fields: [
    { k: 'provider', label: 'اسم المزود', ph: 'مثال: Vapi / Retell / Twilio / Bland', help: 'اعمل حساب عند مزود مكالمات صوتية بالذكاء الاصطناعي، واكتب اسمه هنا.' },
    { k: 'apiKey', label: 'API Key', secret: true, help: 'من لوحة تحكم المزود ← Settings / API Keys. انسخه والصقه هنا.' },
    { k: 'apiSecret', label: 'API Secret', secret: true, help: 'لو المزود بيديك Secret منفصل (زي Twilio Auth Token) حطه هنا، ولو مفيش سيبه فاضي.' },
    { k: 'callerId', label: 'رقم المتصل / Caller ID', dir: 'ltr', ph: '+2010xxxxxxxx', help: 'الرقم اللي هيظهر للمريض وهو بيستقبل المكالمة — بتشتريه أو توثّقه من عند المزود.' },
    { k: 'voiceId', label: 'Voice ID / الصوت', dir: 'ltr', help: 'معرّف الصوت العربي اللي اخترته عند المزود (من مكتبة الأصوات عنده).' },
    { k: 'language', label: 'لغة المكالمة', ph: 'ar-EG', help: 'ar-EG للهجة المصرية، أو ar للفصحى.' },
    { k: 'baseUrl', label: 'رابط API الأساسي', dir: 'ltr', ph: 'https://api.example.com', help: 'من وثائق المزود (API Base URL). سيبه فاضي لو المزود معروف من اسمه.' },
    { k: 'webhookUrl', label: 'Webhook URL', dir: 'ltr', help: 'الرابط اللي المزود هيبعت عليه نتيجة كل مكالمة (أكد/أجل/لم يرد). انسخ رابط موقعك + ‎/api/webhooks/calls وحطه عند المزود كمان.' },
    { k: 'webhookSecret', label: 'Webhook Secret', secret: true, help: 'كلمة سر توقيع الويب هوك من عند المزود، عشان النظام يتأكد إن النتائج جاية منه فعلًا.' },
  ] },
  { key: 'whatsapp', icon: '💬', title: 'واتساب Business API', desc: 'إرسال تأكيدات وتذكيرات ومتابعات واتساب رسمية من رقم العيادة.', fields: [
    { k: 'token', label: 'WhatsApp Business API Token', secret: true, help: 'من Meta for Developers ← تطبيقك ← WhatsApp ← API Setup: انسخ الـ Access Token (واعمل توكن دائم من System User للإنتاج).' },
    { k: 'phoneNumberId', label: 'Phone Number ID', dir: 'ltr', help: 'من نفس صفحة API Setup عند ميتا، تحت رقم العيادة المسجل.' },
    { k: 'wabaId', label: 'WABA ID (WhatsApp Business Account ID)', dir: 'ltr', help: 'من Meta Business Suite ← إعدادات واتساب ← حساب واتساب للأعمال.' },
    { k: 'clinicNumber', label: 'رقم واتساب العيادة', dir: 'ltr', ph: '2010xxxxxxxx', help: 'الرقم المسجل في واتساب API بصيغة دولية من غير +.' },
    { k: 'webhookVerifyToken', label: 'Webhook Verify Token', secret: true, help: 'أي كلمة سر تختارها انت، وتحطها هي هي عند ميتا في إعداد الويب هوك عشان التحقق ينجح.' },
  ] },
  { key: 'sms', icon: '✉️', title: 'رسائل SMS', desc: 'رسائل نصية احتياطية للتأكيد والتذكير لو واتساب مش متاح.', fields: [
    { k: 'provider', label: 'اسم المزود', ph: 'مثال: Twilio / VictoryLink / SMS Misr', help: 'حساب عند مزود رسائل نصية يدعم مصر.' },
    { k: 'apiKey', label: 'API Key / Account SID', secret: true, help: 'من لوحة تحكم المزود ← API / Credentials.' },
    { k: 'apiSecret', label: 'API Secret / Auth Token', secret: true, help: 'السر المرافق للمفتاح من نفس صفحة بيانات الاعتماد.' },
    { k: 'senderId', label: 'Sender ID (اسم المرسل)', dir: 'ltr', ph: 'LULU', help: 'الاسم اللي يظهر للمريض كمرسل — لازم يكون معتمد ومسجل عند المزود/الجهاز القومي.' },
  ] },
  { key: 'payments', icon: '💳', title: 'بوابة الدفع', desc: 'دفع أونلاين للحجوزات والباقات والفواتير: Paymob أو Fawry أو Stripe وغيرها.', fields: [
    { k: 'provider', label: 'بوابة الدفع', type: 'select', options: [['paymob', 'Paymob'], ['fawry', 'Fawry'], ['stripe', 'Stripe'], ['paytabs', 'PayTabs'], ['other', 'أخرى']], help: 'اختار البوابة اللي فتحت حساب عندها.' },
    { k: 'apiKey', label: 'API Key', secret: true, help: 'Paymob: من Dashboard ← Developers ← API Keys. Stripe: Publishable/Secret من Developers. Fawry: من بوابة التاجر.' },
    { k: 'secretKey', label: 'Secret Key', secret: true, help: 'المفتاح السري من نفس صفحة المفاتيح عند البوابة — ما يشاركش مع حد.' },
    { k: 'publicKey', label: 'Public Key', dir: 'ltr', help: 'المفتاح العام اللي بيستخدم في صفحة الدفع (Stripe pk_… / Paymob Public Key).' },
    { k: 'integrationId', label: 'Integration ID', dir: 'ltr', help: 'Paymob: رقم تكامل الدفع بالبطاقة من Developers ← Payment Integrations. سيبه فاضي لغير Paymob.' },
    { k: 'hmacSecret', label: 'HMAC Secret', secret: true, help: 'Paymob: من Developers ← HMAC، وبيستخدم للتحقق إن إشعارات الدفع جاية من البوابة فعلًا.' },
    { k: 'mode', label: 'الوضع', type: 'select', options: [['test', 'تجريبي (Test)'], ['live', 'حقيقي (Live)']], help: 'ابدأ تجريبي بمفاتيح الاختبار، وبعد ما تتأكد حوّل لحقيقي بمفاتيح الإنتاج.' },
    { k: 'webhookUrl', label: 'Webhook URL', dir: 'ltr', help: 'رابط إشعارات نتيجة الدفع: انسخ رابط موقعك + ‎/api/webhooks/payments وحطه في إعدادات البوابة (Transaction Processed Callback).' },
  ] },
  { key: 'email', icon: '📧', title: 'البريد الإلكتروني SMTP / Resend', desc: 'فواتير وتأكيدات وتقارير على الإيميل.', fields: [
    { k: 'provider', label: 'طريقة الإرسال', type: 'select', options: [['resend', 'Resend API'], ['smtp', 'SMTP']], help: 'Resend أسهل: مفتاح واحد. SMTP لو عندك بريد شركة على دومينك.' },
    { k: 'apiKey', label: 'Resend API Key', secret: true, help: 'من resend.com ← API Keys ← Create. ووثّق دومينك هناك عشان الإيميل ما يروحش سبام.' },
    { k: 'host', label: 'SMTP Host', dir: 'ltr', ph: 'smtp.gmail.com', help: 'من مزود بريدك (لـ SMTP بس).' },
    { k: 'port', label: 'SMTP Port', dir: 'ltr', ph: '587', help: '587 غالبًا مع TLS، أو 465 مع SSL.' },
    { k: 'user', label: 'SMTP User', dir: 'ltr', help: 'اسم مستخدم/بريد حساب الإرسال.' },
    { k: 'pass', label: 'SMTP Password', secret: true, help: 'كلمة سر البريد أو App Password لو الحساب مفعل تحقق بخطوتين.' },
    { k: 'fromEmail', label: 'البريد المرسل (From)', dir: 'ltr', ph: 'clinic@lulu.dental', help: 'العنوان اللي يظهر للمريض، ولازم يكون على دومين موثّق عند المزود.' },
  ] },
  { key: 'ai', icon: '🤖', title: 'الذكاء الاصطناعي النصي والصوتي', desc: 'تلخيص شكاوى، صياغة رسائل، ومساعد حجز — OpenAI أو Gemini أو Claude.', fields: [
    { k: 'provider', label: 'المزود', type: 'select', options: [['openai', 'OpenAI'], ['gemini', 'Google Gemini'], ['claude', 'Anthropic Claude'], ['other', 'أخرى']], help: 'اختار المزود اللي عندك حساب ومفتاح عنده.' },
    { k: 'apiKey', label: 'API Key', secret: true, help: 'OpenAI: platform.openai.com ← API Keys. Gemini: Google AI Studio ← Get API Key. Claude: console.anthropic.com ← API Keys.' },
    { k: 'model', label: 'الموديل', dir: 'ltr', ph: 'gpt-4o-mini / gemini-2.0-flash / claude-sonnet-4-5', help: 'اسم الموديل بالضبط زي ما هو عند المزود. سيبه فاضي لاستخدام الافتراضي.' },
  ] },
  { key: 'google', icon: '🗓️', title: 'جوجل والتحليلات والإعلانات', desc: 'مزامنة تقويم، خرائط، قياس زيارات وإعلانات.', fields: [
    { k: 'calendarId', label: 'Google Calendar ID', dir: 'ltr', help: 'من Google Calendar ← إعدادات التقويم ← دمج التقويم ← Calendar ID. شارك التقويم مع حساب الخدمة لو هتزامن الحجوزات.' },
    { k: 'calendarApiKey', label: 'Calendar / Google API Key', secret: true, help: 'من Google Cloud Console ← APIs & Services ← Credentials، بعد تفعيل Calendar API.' },
    { k: 'mapsApiKey', label: 'Google Maps API Key', secret: true, help: 'من Google Cloud Console بعد تفعيل Maps JavaScript API، وقيّد المفتاح على دومين موقعك.' },
    { k: 'analyticsId', label: 'Google Analytics Measurement ID', dir: 'ltr', ph: 'G-XXXXXXXXXX', help: 'من Google Analytics ← Admin ← Data Streams ← موقعك.' },
    { k: 'pixelId', label: 'Meta Pixel ID', dir: 'ltr', help: 'من Meta Events Manager ← مصدر البيانات ← Pixel ID، لقياس إعلانات فيسبوك وإنستجرام.' },
  ] },
  { key: 'storage', icon: '🗄️', title: 'تخزين وقاعدة بيانات خارجية', desc: 'اختياري: لو هتنقل البيانات لخدمة سحابية أو ترفع صور وأشعة على تخزين خارجي.', fields: [
    { k: 'databaseUrl', label: 'Database URL', secret: true, help: 'رابط اتصال قاعدة البيانات من مزودك (Supabase/Neon/Railway) — فيه كلمة سر، فبيتعامل كسر ومقنّع.' },
    { k: 'storageUrl', label: 'Storage / Bucket URL', dir: 'ltr', help: 'رابط باكت التخزين (Supabase Storage / S3) لصور الأشعة والمرفقات.' },
    { k: 'storageKey', label: 'Storage Key', secret: true, help: 'مفتاح الوصول للتخزين من لوحة تحكم المزود.' },
  ] },
];
function vIntegrations() {
  const ints = DB.settings.integrations || {};
  const status = DB.settings.integrationStatus || {};
  return `<div class="panel">
    <h3>🔌 اربط خدماتك بنفسك من هنا</h3>
    <p class="muted">كل خدمة ليها خاناتها وشرح بيجيب المفتاح منين تحت كل خانة. املأ، احفظ، فعّل مفتاح التشغيل، واضغط «اختبار الاتصال». الأسرار بتتحفظ على السيرفر وبتظهر مقنّعة بعد الحفظ، ومش بتدخل الريبو ولا البيانات التجريبية. أي خدمة مش مربوطة أو مش مفعّلة، الأوتوميشن بتاعها يفضل طابور ومحاكاة داخل النظام — مفيش رسالة أو مكالمة أو دفع حقيقي بيحصل من غير ربطك.</p>
  </div>
  <div class="int-grid">
  ${INTEGRATIONS.map((svc) => {
    const cfg = ints[svc.key] || {};
    const st = status[svc.key];
    const test = st && st.lastTest;
    return `<article class="int-card" data-int="${svc.key}">
      <div class="int-head"><span class="ic">${svc.icon}</span>
        <div><h3>${svc.title}</h3><p>${svc.desc}</p></div>
        ${connBadge(st)}
      </div>
      ${st && st.missing && st.missing.length ? `<p class="help">⚠️ ناقص للربط: ${esc(st.missing.map((k)=>({provider:'اسم المزود',apiKey:'API Key',callerId:'رقم المتصل',token:'توكن واتساب',phoneNumberId:'Phone Number ID',senderId:'Sender ID',secretKey:'Secret Key',fromEmail:'البريد المرسل'}[k]||k)).join('، '))}</p>` : ''}
      ${svc.fields.map((f) => {
        const val = cfg[f.k] ?? '';
        const isSet = cfg[f.k + 'Set'];
        let input;
        if (f.type === 'select') {
          input = `<select data-int-field="${f.k}">${f.options.map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
        } else if (f.secret) {
          input = `<div class="secret-row">
            <input data-int-field="${f.k}" data-secret="1" type="password" dir="ltr" autocomplete="off"
              placeholder="${isSet ? '•••••••• محفوظ — اكتب جديد للتغيير' : 'الصق المفتاح هنا'}">
            <button type="button" class="icon-btn" data-eye title="إظهار/إخفاء">👁️</button>
            ${isSet ? `<button type="button" class="icon-btn danger" data-clear="${f.k}" title="مسح السر المحفوظ">مسح</button>` : ''}
          </div>`;
        } else {
          input = `<input data-int-field="${f.k}" value="${esc(val)}" placeholder="${esc(f.ph || '')}" ${f.dir ? 'dir="ltr" style="text-align:left"' : ''}>`;
        }
        return `<div class="field"><label>${esc(f.label)}${f.secret && isSet ? ' <span class="badge-st st-confirmed">محفوظ ✓</span>' : ''}</label>${input}${f.help ? `<p class="help">${esc(f.help)}</p>` : ''}</div>`;
      }).join('')}
      <div class="switch-row"><span>تفعيل الربط</span>
        <label class="switch"><input type="checkbox" data-int-enabled ${cfg.enabled ? 'checked' : ''}><span class="track"></span></label>
      </div>
      <div class="int-actions">
        <button class="btn btn-primary btn-sm" data-int-save="${svc.key}">💾 حفظ الإعدادات</button>
        <button class="btn btn-ghost btn-sm" data-int-test="${svc.key}">اختبار الاتصال</button>
      </div>
      <div class="test-result ${test ? (test.ok ? 'ok' : 'fail') : ''}" data-int-result>
        ${test ? (test.ok ? '✅ ' : '❌ ') + esc(test.msg) + '<br><small>' + esc(test.mode) + ' · ' + new Date(test.at).toLocaleString('ar-EG') + '</small>' : ''}
      </div>
    </article>`;
  }).join('')}
  </div>`;
}
function bIntegrations() {
  $$('[data-eye]').forEach((b) => b.addEventListener('click', () => {
    const input = b.parentElement.querySelector('input');
    input.type = input.type === 'password' ? 'text' : 'password';
  }));
  $$('[data-clear]').forEach((b) => b.addEventListener('click', async () => {
    const card = b.closest('[data-int]');
    if (!confirm('متأكد إنك عايز تمسح السر المحفوظ ده؟ الخدمة هتقف لحد ما تحط مفتاح جديد.')) return;
    try {
      await api('/api/admin/settings', { method: 'PUT', body: { integrations: { [card.dataset.int]: { [b.dataset.clear]: '__CLEAR__' } } } });
      toast('اتمسح السر'); await reload(true);
    } catch (e) { toast(e.message, true); }
  }));
  $$('[data-int-save]').forEach((b) => b.addEventListener('click', async () => {
    const card = b.closest('[data-int]');
    const svc = card.dataset.int;
    const data = { enabled: card.querySelector('[data-int-enabled]').checked };
    card.querySelectorAll('[data-int-field]').forEach((input) => {
      const k = input.dataset.intField;
      if (input.dataset.secret) { if (input.value.trim()) data[k] = input.value.trim(); }
      else data[k] = input.value.trim();
    });
    b.disabled = true; b.textContent = 'بيحفظ…';
    try {
      await api('/api/admin/settings', { method: 'PUT', body: { integrations: { [svc]: data } } });
      toast('اتحفظت إعدادات ' + svc + ' — الأسرار مقنّعة ومش هتظهر كاملة');
      await reload(true);
    } catch (e) { toast(e.message, true); b.disabled = false; b.textContent = '💾 حفظ الإعدادات'; }
  }));
  $$('[data-int-test]').forEach((b) => b.addEventListener('click', async () => {
    const card = b.closest('[data-int]');
    const box = card.querySelector('[data-int-result]');
    b.disabled = true; b.textContent = 'بيختبر…';
    box.className = 'test-result ok'; box.textContent = 'بنفحص الإعدادات من غير ما نبعت رسالة أو مكالمة أو عملية دفع…';
    try {
      const r = await api('/api/admin/integrations/test', { method: 'POST', body: { service: b.dataset.intTest } });
      box.className = 'test-result ' + (r.ok ? 'ok' : 'fail');
      box.innerHTML = (r.ok ? '✅ ' : '❌ ') + esc(r.msg) + '<br><small>' + esc(r.mode) + '</small>';
      DB = await api('/api/admin/all'); updateBadges();
    } catch (e) {
      box.className = 'test-result fail'; box.textContent = '❌ ' + e.message;
    }
    b.disabled = false; b.textContent = 'اختبار الاتصال';
  }));
}

/* ---------- Settings / content ---------- */
function vSettings() {
  const s = DB.settings;
  return `<div class="grid-2">
  <div class="panel"><h3>🏥 بيانات العيادة</h3>
    <form id="clinicForm"><div class="form-grid">
      <div><label>اسم العيادة</label><input name="clinicName" value="${esc(s.clinicName)}"></div>
      <div><label>الاسم بالإنجليزية</label><input name="clinicNameEn" dir="ltr" style="text-align:left" value="${esc(s.clinicNameEn)}"></div>
      <div class="full"><label>الشعار / وصف قصير</label><input name="tagline" value="${esc(s.tagline)}"></div>
      <div><label>رقم الهاتف المعروض</label><input name="phone" value="${esc(s.phone)}"></div>
      <div><label>رقم الواتساب (دولي من غير +)</label><input name="whatsapp" dir="ltr" style="text-align:left" value="${esc(s.whatsapp)}"></div>
      <div><label>البريد الإلكتروني</label><input name="email" dir="ltr" style="text-align:left" value="${esc(s.email)}"></div>
      <div><label>رابط التقييم (جوجل)</label><input name="reviewUrl" dir="ltr" style="text-align:left" value="${esc(s.reviewUrl)}"></div>
      <div class="full"><label>العنوان</label><input name="address" value="${esc(s.address)}"></div>
      <div class="full"><label>ساعات العمل</label><input name="hoursText" value="${esc(s.hoursText)}"></div>
      <div class="full"><label>رابط الخريطة</label><input name="mapUrl" dir="ltr" style="text-align:left" value="${esc(s.mapUrl)}"></div>
    </div>
    <div class="modal-actions"><button class="btn btn-primary" type="submit">حفظ بيانات العيادة</button></div></form>
  </div>
  <div>
    <div class="panel"><h3>🔐 حساب الأدمن</h3>
      <form id="adminForm"><div class="form-grid">
        <div class="full"><label>بريد الدخول</label><input name="adminEmail" dir="ltr" style="text-align:left" value="${esc(s.adminEmail)}"></div>
        <div class="full"><label>كلمة سر جديدة</label><input name="newPassword" type="password" placeholder="سيبها فاضية لو مش هتغيرها">
        <p class="help">8 حروف على الأقل. بعد التغيير سجل دخول بالجديدة المرة الجاية.</p></div>
      </div>
      <div class="modal-actions"><button class="btn btn-primary" type="submit">حفظ حساب الأدمن</button></div></form>
    </div>
    <div class="panel"><h3>🔌 الربط والتكاملات</h3>
      <p class="muted">مفاتيح مكالمات AI وواتساب والدفع والبريد والذكاء الاصطناعي وجوجل والتخزين كلها في صفحة واحدة مخصصة، بشرح كل خانة واختبار اتصال.</p>
      <div class="int-status-grid" style="margin-top:15px">
        ${Object.entries(INT_LABELS).map(([k, label]) => `<button class="int-status" data-act="goto-integrations"><span>${label}</span>${connBadge(s.integrationStatus[k])}</button>`).join('')}
      </div>
    </div>
  </div></div>
  <div class="panel"><h3>📝 محتوى الموقع (عروض / آراء / أسئلة / معرض)</h3>
    <p class="muted">المحتوى بصيغة JSON منظمة — عدّل النصوص والأسعار والصور واحفظ. لو الصيغة غلط النظام هيرفض الحفظ ومش هيبوظ الموقع.</p>
    <div class="field"><label>العروض offers</label><textarea id="contentOffers" rows="7" dir="ltr" style="text-align:left;font-size:.85rem">${esc(JSON.stringify(DB.content.offers, null, 2))}</textarea></div>
    <div class="field"><label>آراء المرضى testimonials</label><textarea id="contentTesti" rows="7" dir="ltr" style="text-align:left;font-size:.85rem">${esc(JSON.stringify(DB.content.testimonials, null, 2))}</textarea></div>
    <div class="field"><label>الأسئلة الشائعة faqs</label><textarea id="contentFaqs" rows="7" dir="ltr" style="text-align:left;font-size:.85rem">${esc(JSON.stringify(DB.content.faqs, null, 2))}</textarea></div>
    <div class="field"><label>المعرض gallery</label><textarea id="contentGallery" rows="5" dir="ltr" style="text-align:left;font-size:.85rem">${esc(JSON.stringify(DB.content.gallery, null, 2))}</textarea></div>
    <div class="modal-actions"><button class="btn btn-primary" id="saveContent">حفظ المحتوى</button></div>
  </div>`;
}
function bSettings() {
  $('#clinicForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = Object.fromEntries(new FormData(e.target).entries());
    try { await api('/api/admin/settings', { method: 'PUT', body: out }); toast('اتحفظت بيانات العيادة'); await reload(true); }
    catch (ex) { toast(ex.message, true); }
  });
  $('#adminForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const out = Object.fromEntries(new FormData(e.target).entries());
    if (!out.newPassword) delete out.newPassword;
    try { await api('/api/admin/settings', { method: 'PUT', body: out }); toast('اتحفظ حساب الأدمن'); await reload(true); }
    catch (ex) { toast(ex.message, true); }
  });
  $('#saveContent').addEventListener('click', async () => {
    try {
      const content = {
        offers: JSON.parse($('#contentOffers').value),
        testimonials: JSON.parse($('#contentTesti').value),
        faqs: JSON.parse($('#contentFaqs').value),
        gallery: JSON.parse($('#contentGallery').value),
      };
      await api('/api/admin/settings', { method: 'PUT', body: { content } });
      toast('اتحفظ محتوى الموقع'); await reload(true);
    } catch (e) { toast('صيغة JSON غلط: ' + e.message, true); }
  });
}

(function bootAdmin() {
  const hint = sessionHint();
  if (hint) enterAdmin();
  else {
    const hadHint = (() => { try { return !!(localStorage.getItem('adminSession') || localStorage.getItem('adminToken')); } catch (e) { return false; } })();
    showLogin(hadHint ? 'انتهت جلستك، سجل دخولك تاني.' : '');
  }
})();
