'use strict';
/* لؤلؤ لطب الأسنان — local entry point: `node server.js`
   All logic lives in lib/server.js. This file only starts the HTTP server
   when run directly, and re-exports the handler in every shape a platform
   might look for (function export, .handler, .default) so that if a host
   picks server.js up as its entrypoint it still gets a valid handler. */
const http = require('http');
const { handler, PORT, USE_SUPABASE, DATA_FILE } = require('./lib/server.js');

if (require.main === module) {
  const server = http.createServer(handler);
  server.listen(PORT, () => console.log('لؤلؤ لطب الأسنان شغال على http://localhost:' + PORT + '  |  الأدمن: /admin' +
    (USE_SUPABASE ? '  |  التخزين: Supabase' : '  |  التخزين: ملف محلي ' + DATA_FILE)));
}

module.exports = handler;
module.exports.handler = handler;
module.exports.default = handler;
