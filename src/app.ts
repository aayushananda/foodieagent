import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { Commerce } from './commerce.ts';
import { searchInput, tokenRequest } from './contract.ts';
import { authenticate, issueToken } from './identity.ts';
import { mcpEndpoint } from './mcp.ts';

export function createApp(db: Pool) {
  const app = express();
  const commerce = new Commerce(db);
  const mcp = mcpEndpoint(commerce);
  const json = express.json({ limit: '16kb' });
  app.disable('x-powered-by');
  app.disable('etag');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const host = req.get('host');
    const origin = req.get('origin');
    const port = req.socket.localPort;
    if ((host !== '127.0.0.1:' + port && host !== 'localhost:' + port) ||
        (origin !== undefined && origin !== 'http://' + host)) {
      res.status(403).json({ code: 'FORBIDDEN_ORIGIN' });
      return;
    }
    next();
  });

  app.post('/api/eval/token', json, async (req, res) => {
    const input = tokenRequest.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ code: 'INVALID_PROFILE' });
      return;
    }
    const result = await issueToken(db, input.data);
    if (!result) {
      res.status(400).json({ code: 'UNSUPPORTED_CITY' });
      return;
    }
    res.json(result);
  });

  const authorize: RequestHandler = async (req, res, next) => {
    const header = req.headersDistinct.authorization;
    const verified = header?.length === 1 && await authenticate(db, header[0]);
    if (!verified) {
      res.set('WWW-Authenticate', 'Bearer realm="twiggy"').status(401).json({ code: 'UNAUTHORIZED' });
      return;
    }
    res.locals.principal = verified.principal;
    // Only this middleware populates the SDK's request-local authentication context.
    Object.assign(req, { auth: {
      token: verified.token, clientId: 'twiggy-eval', scopes: ['search'],
      extra: { principal: verified.principal },
    } });
    next();
  };
  app.all('/mcp', authorize, (req, res) => mcp.handle(req, res));
  app.post('/api/search_restaurants', authorize, json, async (req, res) => {
    const input = searchInput.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ code: 'INVALID_SEARCH' });
      return;
    }
    res.json(await commerce.searchRestaurants(res.locals.principal, input.data));
  });
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.status >= 400 && error.status < 500) {
      res.status(error.status).json({ code: 'INVALID_REQUEST' });
      return;
    }
    res.status(503).json({ code: 'SERVICE_UNAVAILABLE' });
  };
  app.use(errors);
  return { app, close: mcp.close };
}
