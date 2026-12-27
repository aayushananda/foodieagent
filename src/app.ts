import express, { type ErrorRequestHandler, type Request, type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { Commerce } from './commerce.ts';
import type { Clock } from './policy.ts';
import { tools, type ToolName, tokenRequest } from './contract.ts';
import { loginRequest, signupRequest, updateRequest, publicProfile } from './profile.ts';
import { Problem } from './errors.ts';
import { ZodError } from 'zod';
import { authenticate, issueToken, login, logout, updateProfile } from './identity.ts';
import { mcpEndpoint } from './mcp.ts';
import { pages, smallerJson } from './pages.ts';

import { Controller } from './genie/controller.ts';
import { Conversations } from './genie/store.ts';
import { disabled, type Provider } from './genie/provider.ts';
import { chatRoutes } from './genie/routes.ts';
import type { Hooks } from './genie/client.ts';
import { tableRoutes } from './table/routes.ts';
import { voiceRoutes } from './voice/routes.ts';
import { services, type Services } from './voice/services.ts';

function renderSite(value: string | undefined) {
  if (value === undefined) return;
  const site = URL.parse(value);
  if (!site || site.protocol !== 'https:' || site.username || site.password ||
      site.pathname !== '/' || site.search || site.hash) {
    throw new Error('RENDER_EXTERNAL_URL must be an HTTPS origin.');
  }
  return site;
}

export function createApp(db: Pool, clock?: Clock, provider: Provider = disabled, hooks?: Hooks, voice: Services = services({})) {
  const site = renderSite(process.env.RENDER_EXTERNAL_URL);
  const app = express();
  const commerce = new Commerce(db, clock);
  const mcp = mcpEndpoint(commerce);
  const json = express.json({ limit: '16kb' });
  app.disable('x-powered-by');
  app.disable('etag');
  // Render may use an internal Host for its health probe. No SQL or authentication here.
  app.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ commit: process.env.RENDER_GIT_COMMIT ?? 'local' });
  });
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const host = req.get('host')?.toLowerCase();
    const origin = req.get('origin');
    const port = req.socket.localPort;
    const local = host === '127.0.0.1:' + port || host === 'localhost:' + port;
    const expected = local ? 'http://' + host : site && host === site.host ? site.origin : undefined;
    const web = req.get('X-Twiggy-Web') === '1';
    if (!expected || req.headersDistinct.host?.length !== 1 ||
        (origin !== undefined && origin !== expected) || (web && req.method !== 'GET' && !origin)) {
      res.status(403).json({ code: 'FORBIDDEN_ORIGIN' });
      return;
    }
    res.locals.web = web;
    next();
  });

  app.use('/api', smallerJson);
  app.post('/api/eval/token', json, async (req, res) => {
    const input = tokenRequest.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ code: 'INVALID_PROFILE' });
      return;
    }
    res.json(await issueToken(db, input.data));
  });

  const cookie = { secure: !!site, httpOnly: true, sameSite: 'strict' as const, path: '/api', maxAge: 86_400_000 };
  app.post('/api/auth/signup', json, async (req, res) => {
    const result = await issueToken(db, signupRequest.parse(req.body), res.locals.web);
    if (res.locals.web) res.cookie('twiggy_session', result.token, cookie);
    res.status(201).json(res.locals.web ? { signed_in: true } : result);
  });
  app.post('/api/auth/login', json, async (req, res) => {
    const result = await login(db, loginRequest.parse(req.body), res.locals.web);
    if (res.locals.web) res.cookie('twiggy_session', result.token, cookie);
    res.status(200).json(res.locals.web ? { signed_in: true } : result);
  });

  const signedIn = (req: Request) => {
    const token = /(?:^|; *)twiggy_session=([a-zA-Z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    return token && !req.headersDistinct.authorization ? authenticate(db, 'Bearer ' + token, true) : null;
  };
  const authorize: RequestHandler = async (req, res, next) => {
    const header = req.headersDistinct.authorization;
    // Use the registered route even when Express accepts a trailing slash or alternate case.
    const route: string = req.route.path;
    const webOnly = route.startsWith('/api/genie') || route.startsWith('/api/table/');
    const webRoute = webOnly || ['/api/profile','/api/auth/logout'].includes(route);
    const browser = webRoute && (res.locals.web || route === '/api/genie/progress');
    const verified = browser ? await signedIn(req) : header?.length === 1 && await authenticate(db, header[0]);
    if (!verified) {
      res.set('WWW-Authenticate', 'Bearer realm="twiggy"').status(401).json({ code: 'UNAUTHORIZED' });
      return;
    }
    if ((webRoute && verified.grant) || (webOnly && !browser)) {
      res.status(403).json({ code: 'FORBIDDEN' });
      return;
    }
    res.locals.grant = verified.grant;
    res.locals.principal = verified.principal;
    res.locals.token = verified.token;
    // Only this middleware populates the SDK's request-local authentication context.
    Object.assign(req, { auth: {
      token: verified.token, clientId: 'twiggy', scopes: ['commerce'],
      extra: { owner: verified.principal.id, grant: verified.grant },
    } });
    next();
  };
  // The opening works without an account, so not being signed in is no error here.
  const visitor: RequestHandler = async (req, res, next) => {
    const verified = res.locals.web && await signedIn(req);
    if (verified) res.locals.principal = verified.principal;
    next();
  };
  app.post('/api/auth/logout', authorize, async (_req, res) => {
    await logout(db, res.locals.token);
    if (res.locals.web) res.clearCookie('twiggy_session', { secure: !!site, path: '/api' });
    res.sendStatus(204);
  });
  app.get('/api/profile', authorize, (_req, res) => {
    res.json(publicProfile(res.locals.principal));
  });
  app.patch('/api/profile', authorize, json, async (req, res) => {
    res.json(await updateProfile(db, res.locals.principal.id, updateRequest.parse(req.body)));
  });
  const stopTracking = chatRoutes(app, authorize, json, new Controller(new Conversations(db), provider, hooks));
  const stopStreams = tableRoutes(app, authorize, visitor, json, commerce, provider, hooks, voiceRoutes(app, authorize, json, db, voice));
  app.all('/mcp', authorize, (req, res) => mcp.handle(req, res));
  for (const name of Object.keys(tools) as ToolName[]) {
    app.post('/api/' + name, authorize, json, async (req, res) => {
      res.json(await commerce.execute(name, res.locals.principal.id, req.body ?? {}, res.locals.grant));
    });
  }
  app.use(...pages());
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof Problem) {
      if (error.status === 429 && error.code === 'BUSY') res.set('Retry-After', '1');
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
  return { app, async close() {
    stopTracking();
    stopStreams();
    await mcp.close();
  } };
}
