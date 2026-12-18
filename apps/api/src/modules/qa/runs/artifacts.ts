import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { AppError } from '../../../lib/errors.js';

/**
 * Run artifacts (screenshots, traces, the Playwright HTML report) are served
 * through short-lived signed URLs, because <img> tags and the report's own
 * links cannot send the bearer token. A signature covers one run directory
 * and expires; paths are confined to that directory.
 */
export interface ArtifactSigner {
  baseUrl(runCode: string): string;
  verify(runCode: string, expires: number, signature: string): boolean;
  readonly dir: string;
}

const RUN_CODE = /^RUN-\d{4,}$/;

export function createArtifactSigner(
  secret: string,
  dir: string,
  ttlSeconds = 3600,
): ArtifactSigner {
  const key = createHash('sha256').update(`artifacts:${secret}`).digest();
  const sign = (run: string, exp: number) =>
    createHmac('sha256', key).update(`${run}:${exp}`).digest('base64url');
  return {
    dir,
    baseUrl(runCode) {
      // Round the expiry so URLs stay stable (and cacheable) for a while.
      const exp = Math.ceil(Date.now() / 1000 / 600) * 600 + ttlSeconds;
      return `/api/artifacts/${runCode}/${exp}/${sign(runCode, exp)}/`;
    },
    verify(runCode, expires, signature) {
      if (!RUN_CODE.test(runCode) || !Number.isInteger(expires) || expires < Date.now() / 1000)
        return false;
      const expected = Buffer.from(sign(runCode, expires));
      const given = Buffer.from(signature);
      return expected.length === given.length && timingSafeEqual(expected, given);
    },
  };
}

const REPORT_CSP = [
  'sandbox allow-scripts allow-popups allow-downloads',
  "default-src 'self' data: blob:",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "frame-ancestors 'self'",
].join('; ');

/**
 * The report is served with a CSP sandbox and no allow-same-origin, so its
 * scripts cannot read the app's session token: they run in an opaque origin
 * where Web Storage throws. Playwright's report reads localStorage on load
 * (for its settings) and showed a blank page. This script, run first, swaps
 * storage that throws for an in-memory copy that is discarded with the page,
 * so the report works and the sandbox stays in place.
 */
const STORAGE_SHIM = `<script data-fintest-storage-shim>(function () {
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      void window[name].length;
    } catch {
      const items = new Map();
      const storage = {
        getItem: (k) => (items.has(String(k)) ? items.get(String(k)) : null),
        setItem: (k, v) => void items.set(String(k), String(v)),
        removeItem: (k) => void items.delete(String(k)),
        clear: () => items.clear(),
        key: (i) => Array.from(items.keys())[i] ?? null,
        get length() { return items.size; },
      };
      Object.defineProperty(window, name, { value: storage, configurable: true });
    }
  }
})();</script>`;

/** Inserts the storage shim at the start of <head>, before any of the report's scripts. */
export function withStorageShim(html: string): string {
  const head = /<head[^>]*>/i.exec(html);
  if (!head) return STORAGE_SHIM + html;
  const at = head.index + head[0].length;
  return html.slice(0, at) + STORAGE_SHIM + html.slice(at);
}

export function artifactsRouter(signer: ArtifactSigner): Router {
  const router = Router();
  router.get('/:run/:exp/:sig/{*file}', (req, res) => {
    const { run, exp, sig } = req.params;
    if (!signer.verify(run, Number(exp), sig)) {
      throw new AppError(
        403,
        'ARTIFACT_LINK_INVALID',
        'This artifact link is invalid or has expired',
      );
    }
    const parts = (req.params as { file?: string[] }).file ?? [];
    const relative = parts.length ? parts.join('/') : 'html/index.html';
    const runDir = path.resolve(signer.dir, run);
    const file = path.resolve(runDir, relative);
    const hidden = path
      .relative(runDir, file)
      .split(path.sep)
      .some((part) => part.startsWith('.'));
    if (
      hidden ||
      !file.startsWith(runDir + path.sep) ||
      !existsSync(file) ||
      !statSync(file).isFile()
    ) {
      throw new AppError(404, 'ARTIFACT_NOT_FOUND', 'Artifact not found');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // The sandboxed report runs in an opaque ("null") origin, so its fetch() and
    // module-script loads of its own files count as cross-origin. These responses
    // carry no credentials (the signed URL is the only key), so any origin may read
    // them; this gives nothing beyond what holding the URL already gives.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Cache-Control', 'private, max-age=600');
    if (file.endsWith('.html')) {
      res.setHeader('Content-Security-Policy', REPORT_CSP);
      res.type('html').send(withStorageShim(readFileSync(file, 'utf8')));
      return;
    }
    if (file.endsWith('.zip')) res.attachment(path.basename(file));
    res.sendFile(file, { dotfiles: 'deny' });
  });
  return router;
}
