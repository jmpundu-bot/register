// Cloudflare's Node HTTP bridge adapts the existing Express application to
// the Workers fetch API. Keep application routes shared with local/Vercel use.
import { httpServerHandler } from 'cloudflare:node';
import app from './server.js';

export default httpServerHandler({ port: 3000, host: '0.0.0.0' });
