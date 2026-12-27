import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { brotliCompress, constants, gzip } from 'node:zlib';
import express, { type Request, type RequestHandler, type Response } from 'express';

const encoding = (req: Request) => req.acceptsEncodings('br') ? 'br' : req.acceptsEncodings('gzip') ? 'gzip' : '';
const endings = { br: '.br', gzip: '.gz' };

// These names change whenever the contents do. A browser never has to ask for the same one twice.
const permanent = /[\\/](?:assets|twiggy[\\/]\d+)[\\/][^\\/]+$/;

export function pages(dir = 'dist'): RequestHandler[] {
  // The build leaves compressed copies beside each script, style and page.
  const compressed: RequestHandler = (req, res, next) => {
    const path = req.path === '/' ? '/index.html' : req.path;
    if (!/^(?:\/[\w-][\w.-]*)+\.(?:js|css|html)$/.test(path)) return next();
    res.vary('Accept-Encoding');
    const kind = encoding(req);
    if (kind && existsSync(join(dir, path + endings[kind]))) {
      res.set('Content-Encoding', kind);
      req.url = path + endings[kind];
    }
    next();
  };
  const files = express.static(dir, { dotfiles: 'ignore', setHeaders(response, path) {
    const res = response as Response;
    const original = path.replace(/\.(?:br|gz)$/, '');
    if (original !== path) res.type(extname(original));
    res.set({
      'Cache-Control': permanent.test(original) ? 'public, max-age=31536000, immutable' : 'no-cache',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    });
  } });
  return [compressed, files];
}

// Compress larger JSON answers. Event streams never pass through here, so nothing can hold one back.
export const smallerJson: RequestHandler = (req, res, next) => {
  const plain = res.json.bind(res);
  res.json = body => {
    const bytes = Buffer.from(JSON.stringify(body) ?? '');
    const kind = bytes.length > 1024 && encoding(req);
    if (!kind) return plain(body);
    const send = (error: Error | null, result: Buffer) => {
      if (res.closed || res.headersSent) return;
      if (error) plain(body);
      else res.vary('Accept-Encoding').set('Content-Encoding', kind).type('json').send(result);
    };
    if (kind === 'br') brotliCompress(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }, send);
    else gzip(bytes, send);
    return res;
  };
  next();
};
