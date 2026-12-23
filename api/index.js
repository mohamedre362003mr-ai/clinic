'use strict';
/* Vercel Serverless entry point for /api/* (see rewrites in vercel.json).
   The real logic lives in ../lib/server.js, which is bundled into this
   function via functions.includeFiles in vercel.json. Static files in
   ../public are served by Vercel directly, not by this function.
   State persists in Supabase when SUPABASE_URL +
   SUPABASE_SERVICE_ROLE_KEY are set in Vercel env vars. */
const { handler } = require('../lib/server.js');

module.exports = handler;
module.exports.handler = handler;
module.exports.default = handler;
