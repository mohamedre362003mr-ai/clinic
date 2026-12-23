'use strict';
/* Runs synchronously in <head> before first paint: if a patient session
   hint (non-sensitive: first name + expiry only, never the token) or a
   legacy token exists, mark the page so the account button already reads
   «حجوزاتي» — no guest/logged-in flicker on refresh. The real session is
   the HttpOnly cookie, verified by app.js in the background. */
(function () {
  try {
    var raw = localStorage.getItem('patient_session');
    var hint = raw ? JSON.parse(raw) : null;
    var legacy = localStorage.getItem('patient_token');
    if ((hint && hint.exp > Date.now()) || legacy) {
      document.documentElement.classList.add('patient-session');
    }
  } catch (e) { /* storage unavailable: guest UI, app.js re-checks */ }
})();
