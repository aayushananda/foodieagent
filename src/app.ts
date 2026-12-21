import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { Commerce } from './commerce.ts';
import { searchInput, tokenRequest } from './contract.ts';
import { loginRequest, signupRequest, updateRequest, publicProfile } from './profile.ts';
import { Problem } from './errors.ts';
import { ZodError } from 'zod';
import { authenticate, issueToken, login, logout, updateProfile } from './identity.ts';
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
    res.json(await issueToken(db, input.data));
  });

  app.post('/api/auth/signup', json, async (req, res) => {
    res.status(201).json(await issueToken(db, signupRequest.parse(req.body)));
  });
  app.post('/api/auth/login', json, async (req, res) => {
    res.json(await login(db, loginRequest.parse(req.body)));
  });

  const authorize: RequestHandler = async (req, res, next) => {
    const header = req.headersDistinct.authorization;
    const verified = header?.length === 1 && await authenticate(db, header[0]);
    if (!verified) {
      res.set('WWW-Authenticate', 'Bearer realm="twiggy"').status(401).json({ code: 'UNAUTHORIZED' });
      return;
    }
    res.locals.principal = verified.principal;
    res.locals.token = verified.token;
    // Only this middleware populates the SDK's request-local authentication context.
    Object.assign(req, { auth: {
      token: verified.token, clientId: 'twiggy', scopes: ['commerce'],
      extra: { principal: verified.principal },
    } });
    next();
  };
  app.post('/api/auth/logout', authorize, async (_req, res) => {
    await logout(db, res.locals.token);
    res.sendStatus(204);
  });
  app.get('/api/profile', authorize, (_req, res) => {
    res.json(publicProfile(res.locals.principal));
  });
  app.patch('/api/profile', authorize, json, async (req, res) => {
    res.json(await updateProfile(db, res.locals.principal.id, updateRequest.parse(req.body)));
  });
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
    if (error instanceof Problem) {
      res.status(error.status).json(error.body());
      return;
    }
    if (error instanceof ZodError) {
      res.status(400).json({ code: 'INVALID_INPUT' });
      return;
    }
    if (error.status >= 400 && error.status < 500) {
      res.status(error.status).json({ code: 'INVALID_REQUEST' });
      return;
    }
    res.status(503).json({ code: 'SERVICE_UNAVAILABLE' });
  };
  app.use(errors);
  return { app, close: mcp.close };
}
