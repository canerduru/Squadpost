import net from 'node:net';
import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function parseHost(value: string): URL | null {
  try {
    return new URL(`http://${value}`);
  } catch {
    return null;
  }
}

// Blocks DNS rebinding (a domain name resolving to 127.0.0.1) and cross-site writes such as a
// bodiless form POST to /api/workspace/reset-demo. Returns the reason to refuse, or null.
export function checkLocalRequest(req: { method: string; host?: string; origin?: string }): string | null {
  const host = req.host ? parseHost(req.host) : null;
  const hostname = host?.hostname.replace(/^\[|\]$/g, '') ?? '';
  if (!host || (hostname !== 'localhost' && net.isIP(hostname) === 0)) {
    return 'Open Squadpost via localhost or an IP address.';
  }
  if (SAFE_METHODS.has(req.method.toUpperCase()) || req.origin === undefined) {
    return null;
  }
  let originHost: string | null = null;
  try {
    originHost = new URL(req.origin).host;
  } catch {
    originHost = null;
  }
  return originHost === host.host ? null : 'Cross-origin request refused.';
}

export function localRequestGuard(req: Request, res: Response, next: NextFunction): void {
  const reason = checkLocalRequest({ method: req.method, host: req.headers.host, origin: req.headers.origin });
  if (reason) {
    res.status(403).json({ error: reason });
    return;
  }
  next();
}
