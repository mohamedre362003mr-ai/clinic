'use strict';
/* Vercel Serverless entry point.
   All /api/* traffic is rewritten here (see vercel.json); the real logic
   lives in ../server.js, which also runs standalone with `node server.js`.
   Static files in ../public are served by Vercel directly, not by this
   function. State persists in Supabase when SUPABASE_URL +
   SUPABASE_SERVICE_ROLE_KEY are set in Vercel env vars. */
module.exports = require('../server.js').handler;
