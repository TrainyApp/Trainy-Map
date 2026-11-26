import express, {Request, Response, Router} from 'express';

export const ACCESS_COOKIE = 'authToken';
export const REFRESH_COOKIE = 'refreshToken';
export const SESSION_HEADER = 'x-trainy-session';

export function sessionRouter(): Router {
  const router = Router();

  router.use('/auth/session', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).end();
      return;
    }
    next();
  });

  router.get('/auth/session', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    res.json({
      accessToken: cookies[ACCESS_COOKIE] ?? null,
      refreshToken: cookies[REFRESH_COOKIE] ?? null,
    });
  });

  router.post('/auth/session', express.json({limit: '8kb'}), (req, res) => {
    const {accessToken, refreshToken} = req.body ?? {};
    if (req.get(SESSION_HEADER) !== '1' || !isJwt(accessToken) || !isJwt(refreshToken)) {
      res.status(400).end();
      return;
    }
    setTokenCookie(req, res, ACCESS_COOKIE, accessToken);
    setTokenCookie(req, res, REFRESH_COOKIE, refreshToken);
    res.status(204).end();
  });

  router.delete('/auth/session', (req, res) => {
    if (req.get(SESSION_HEADER) !== '1') {
      res.status(400).end();
      return;
    }
    for (const name of [ACCESS_COOKIE, REFRESH_COOKIE]) {
      res.clearCookie(name, {path: '/'});
      const domain = cookieDomain(req);
      if (domain) {
        res.clearCookie(name, {path: '/', domain});
      }
    }
    res.status(204).end();
  });

  return router;
}

function isSameOrigin(req: Request): boolean {
  const site = req.get('sec-fetch-site');
  if (site) {
    return site === 'same-origin';
  }
  const origin = req.get('origin');
  if (!origin) {
    return true;
  }
  try {
    return new URL(origin).host === req.get('host');
  } catch {
    return false;
  }
}

function setTokenCookie(req: Request, res: Response, name: string, token: string): void {
  const exp = jwtExpiry(token);
  res.cookie(name, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    domain: cookieDomain(req),
    ...(exp > Date.now() ? {expires: new Date(exp)} : {maxAge: 30 * 24 * 3600 * 1000}),
  });
}

function cookieDomain(req: Request): string | undefined {
  return req.hostname.endsWith('trainy.app') ? 'trainy.app' : undefined;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index > 0) {
      const name = part.slice(0, index).trim();
      try {
        result[name] = decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        result[name] = part.slice(index + 1).trim();
      }
    }
  }
  return result;
}

function isJwt(value: unknown): value is string {
  return typeof value === 'string' && value.length < 4096 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(value);
}

function jwtExpiry(jwt: string): number {
  try {
    return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).exp * 1000;
  } catch {
    return 0;
  }
}
