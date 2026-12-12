// Cloudflare's Node HTTP bridge adapts the existing Express application to
// the Workers fetch API. Keep application routes shared with local/Vercel use.
import { handleAsNodeRequest } from 'cloudflare:node';
import { env } from 'cloudflare:workers';

// Copy Cloudflare string bindings into Node's environment before loading the
// CommonJS application, which reads these values during module initialization.
for (const [key, value] of Object.entries(env)) {
  if (typeof value === 'string') process.env[key] = value;
}

const { default: app } = await import('./server.js');

// Start the Node HTTP bridge during Worker initialization. Database schema
// setup is deferred until an actual request has a live Worker context.
app.listen(3000, '0.0.0.0');

let pdfLogoLoad;
async function ensurePdfLogo(request, assets) {
  if (globalThis.CAMFED_PDF_LOGO) return;
  if (!pdfLogoLoad) {
    const logoUrl = new URL('/images/camfed-logo.png', request.url);
    pdfLogoLoad = assets.fetch(new Request(logoUrl))
      .then(async response => {
        if (!response.ok) throw new Error(`Could not load the CAMFED logo for PDF generation (${response.status}).`);
        globalThis.CAMFED_PDF_LOGO = Buffer.from(await response.arrayBuffer());
      })
      .catch(error => { pdfLogoLoad = null; throw error; });
  }
  return pdfLogoLoad;
}

export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (/^\/api\/(?:admin|user)\/events\/[^/]+\/pdf$/.test(pathname)) {
      try { await ensurePdfLogo(request, env.ASSETS); }
      catch (error) { console.error('PDF logo unavailable; continuing without the logo:', error.message); }
    }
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
