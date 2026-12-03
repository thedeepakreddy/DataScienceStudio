/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 *
 * "Email me a sign-in link": signing in without a password.
 *
 * The person types their email; the server emails them a link that works once, for 15 minutes.
 * Opening it shows a small page with one button ("Sign in"), so a mail scanner that opens links
 * by itself can't use up or use the link. The link is signed with a secret of its own, and holds
 * nothing but the address, a random id, its expiry and where to return.
 *
 * Settings: RESEND_API_KEY (an API key from resend.com) and EMAIL_FROM (an address on a domain
 * verified with Resend, e.g. "Data Science Studio <signin@example.com>").
 */
import { randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import { emailProblem, now, purposeSecret, sign, unsign, userSession, writeSession, type AuthConfig } from './auth';

const LINK_MINUTES = 15;
const PER_ADDRESS = 3;          // links per address per 15 minutes
const PER_SESSION = 5;          // links per browser per 15 minutes
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;

type Link = { e: string; n: string; exp: number; r: string };
export type EmailDeps = { fetch: typeof fetch; log?: (msg: string) => void };

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const safeReturn = (r: unknown) => (typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') && r.length < 512 ? r : '/');

export function createEmailSignIn(cfg: AuthConfig, deps: EmailDeps = { fetch }) {
  const secret = purposeSecret(cfg, 'email-link');
  const used = new Map<string, number>();                 // link ids already used, until they expire
  const sent = new Map<string, number[]>();               // recent sends per address and per session
  const base = (req: Request) => cfg.publicUrl ?? `${req.protocol}://${req.get('host')}`;

  const allow = (key: string, max: number) => {
    const t = Date.now();
    const recent = (sent.get(key) ?? []).filter(x => t - x < LINK_MINUTES * 60_000);
    if (recent.length >= max) return false;
    sent.set(key, [...recent, t]);
    if (sent.size > 10_000) sent.clear();
    return true;
  };

  /** POST /api/auth/email/start { email, returnTo } */
  async function start(req: Request, res: Response) {
    if (!cfg.email) return res.status(404).json({ error: 'Email sign-in is not set up on this studio.' });
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (email.length > 254 || !EMAIL_RE.test(email)) return res.status(400).json({ error: 'That doesn’t look like an email address.' });
    const problem = emailProblem(cfg, email);
    if (problem === 'domain_not_allowed') return res.status(403).json({ error: 'That email’s domain can’t sign in to this studio.', code: problem });
    if (!allow(`s:${req.session?.sid}`, PER_SESSION) || !allow(`e:${email}`, PER_ADDRESS)) {
      return res.status(429).json({ error: 'Several links were sent already. Check your inbox (and spam), or try again in 15 minutes.' });
    }
    const link: Link = { e: email, n: randomBytes(12).toString('base64url'), exp: now() + LINK_MINUTES * 60, r: safeReturn(req.body?.returnTo) };
    const url = `${base(req)}/api/auth/email/verify?t=${encodeURIComponent(sign(secret, link))}`;
    const text = `Sign in to Data Science Studio:\n\n${url}\n\nThe link works once, for ${LINK_MINUTES} minutes. If you didn’t ask for it, ignore this email.`;
    const html = `<p>Sign in to Data Science Studio:</p><p><a href="${esc(url)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#111;color:#fff;text-decoration:none">Sign in</a></p>`
      + `<p style="color:#666;font-size:13px">The link works once, for ${LINK_MINUTES} minutes. If you didn’t ask for it, ignore this email.</p>`;
    try {
      const r = await deps.fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${cfg.email.resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.email.from, to: [email], subject: 'Your sign-in link for Data Science Studio', text, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) throw new Error(`Resend answered ${r.status}`);
    } catch (err: any) {
      (deps.log ?? console.error)(`[auth] sign-in email not sent: ${err?.message ?? err}`);
      return res.status(502).json({ error: 'The sign-in email couldn’t be sent just now. Try again in a moment.' });
    }
    return res.json({ sent: true });
  }

  const check = (token: unknown): Link | { error: string } => {
    const link = unsign<Link>(secret, typeof token === 'string' ? token : undefined);
    if (!link || typeof link.e !== 'string' || typeof link.n !== 'string' || !(link.exp > now())) return { error: 'link_expired' };
    if (used.has(link.n)) return { error: 'link_used' };
    return link;
  };

  /** GET /api/auth/email/verify?t=… : a page with one button, so opening the link alone signs no one in. */
  function confirmPage(req: Request, res: Response) {
    const link = check(req.query.t);
    res.set('Cache-Control', 'no-store');
    if ('error' in link) return res.redirect(302, `/?signin=${link.error}`);
    res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in · Data Science Studio</title><meta name="referrer" content="no-referrer"></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,Inter,sans-serif;color:#1d1d1f">
<form method="post" action="/api/auth/email/verify" style="background:#fff;border-radius:24px;padding:28px;max-width:360px;width:calc(100% - 32px);box-shadow:0 10px 30px rgba(0,0,0,.08);text-align:center">
<h1 style="font-size:20px;margin:0 0 8px">Sign in to Data Science Studio</h1>
<p style="font-size:14px;color:#6e6e73;margin:0 0 20px">as ${esc(link.e)}</p>
<input type="hidden" name="t" value="${esc(String(req.query.t))}">
<button type="submit" style="width:100%;height:44px;border:0;border-radius:12px;background:#111;color:#fff;font-size:15px;cursor:pointer">Sign in</button>
</form></body></html>`);
  }

  /** POST /api/auth/email/verify (form): uses the link once and signs the person in. */
  function verify(req: Request, res: Response) {
    const link = check(req.body?.t);
    if ('error' in link) return res.redirect(303, `/?signin=${link.error}`);
    const problem = emailProblem(cfg, link.e);
    if (problem) return res.redirect(303, `/?signin=${problem}`);
    used.set(link.n, link.exp);
    if (used.size > 1000) for (const [n, exp] of used) if (exp < now()) used.delete(n);
    writeSession(cfg, res, userSession(cfg, { provider: 'email', iss: 'email', sub: link.e, email: link.e, emailVerified: true }));
    return res.redirect(303, link.r);
  }

  return { start, confirmPage, verify };
}
