// Cloudflare's Node HTTP bridge adapts the existing Express application to
// the Workers fetch API. Keep application routes shared with local/Vercel use.
import { handleAsNodeRequest } from 'cloudflare:node';
import app from './server.js';

// httpServerHandler requires the Node HTTP server to be listening before the
// fetch bridge accepts requests. Wait for schema initialization first.
await app.locals.databaseReady.catch(() => {});
app.listen(3000, '0.0.0.0');

export default {
  async fetch(request, env) {
    const response = await handleAsNodeRequest(3000, request);
    const assetPath = response.headers.get('x-camfed-public-asset');

    if (assetPath) {
      const assetRequest = new Request(new URL(assetPath, request.url), request);
      const asset = await env.ASSETS.fetch(assetRequest);
      return new Response(asset.body, {
        status: response.status === 404 ? 404 : asset.status,
        statusText: asset.statusText,
        headers: asset.headers,
      });
    }

    // With run_worker_first enabled, serve ordinary static assets after the
    // Express application has had the opportunity to match application routes.
    if (response.status === 404 && request.method === 'GET') {
      const asset = await env.ASSETS.fetch(request);
      if (asset.status !== 404) return asset;
    }
    return response;
  },
};
