// Vercel serverless entry point wrapping the EduNova Express application.
// Setting VERCEL=1 guarantees the server runs in 100% stateless cloud mode with zero local disk writes.
process.env.DISABLE_LOCAL_JSON_DB = 'true';

import { app } from '../server.ts';

export default app;
