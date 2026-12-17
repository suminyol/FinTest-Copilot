import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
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
    if (!file.startsWith(runDir + path.sep) || !existsSync(file) || !statSync(file).isFile()) {
      throw new AppError(404, 'ARTIFACT_NOT_FOUND', 'Artifact not found');
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('Cache-Control', 'private, max-age=600');
    if (file.endsWith('.html')) res.setHeader('Content-Security-Policy', REPORT_CSP);
    if (file.endsWith('.zip')) res.attachment(path.basename(file));
    res.sendFile(file, { dotfiles: 'deny' });
  });
  return router;
}
