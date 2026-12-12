// Cloudflare's Node HTTP bridge adapts the existing Express application to
// the Workers fetch API. Keep application routes shared with local/Vercel use.
import { httpServerHandler } from 'cloudflare:node';
import app from './server.js';

// httpServerHandler requires the Node HTTP server to be listening before the
// fetch bridge accepts requests. Wait for schema initialization first.
await app.locals.databaseReady.catch(() => {});
app.listen(3000, '0.0.0.0');

export default httpServerHandler({ port: 3000, host: '0.0.0.0' });
