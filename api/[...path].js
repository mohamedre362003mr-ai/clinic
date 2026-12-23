'use strict';
/* Vercel Serverless catch-all entry point: every /api/* request lands here
   with its original path intact (no rewrite, so req.url is never rewritten
   to /api/index and routing/health keep working).
   The real logic lives in ../lib/server.js, which is bundled into this
   function via functions.includeFiles in vercel.json. Static files in
   ../public are served by Vercel directly, not by this function.
   State persists in Supabase when SUPABASE_URL +
   SUPABASE_SERVICE_ROLE_KEY are set in Vercel env vars. */
const { handler } = require('../lib/server.js');

module.exports = handler;
module.exports.handler = handler;
module.exports.default = handler;
