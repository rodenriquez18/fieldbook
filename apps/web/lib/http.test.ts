import { NextRequest, NextResponse } from 'next/server';
import { describe, expect, it } from 'vitest';
import { redirectOnBrowserHost, relativeRedirect } from './http';

describe('relativeRedirect', () => {
  it('uses a relative Location so the browser keeps its host', () => {
    const res = relativeRedirect('/today?x=1');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('/today?x=1');
  });
  it('carries refreshed session cookies', () => {
    const from = NextResponse.next();
    from.cookies.set('sb-session', 'abc');
    expect(relativeRedirect('/sign-in', from).cookies.get('sb-session')?.value).toBe('abc');
  });
  it('refuses anything that is not a same-site path', () => {
    expect(() => relativeRedirect('https://evil.example.test')).toThrow();
    expect(() => relativeRedirect('//evil.example.test')).toThrow();
  });
});

describe('redirectOnBrowserHost', () => {
  it('uses the Host the browser sent, not the server’s own URL', () => {
    const req = new NextRequest('http://localhost:3000/tasks', {
      headers: { host: '127.0.0.1:3000' },
    });
    expect(redirectOnBrowserHost(req, '/sign-in?next=%2Ftasks').headers.get('location')).toBe(
      'http://127.0.0.1:3000/sign-in?next=%2Ftasks',
    );
  });
  it('honours the forwarded host and protocol behind a proxy (Vercel)', () => {
    const req = new NextRequest('http://internal:3000/today', {
      headers: {
        host: 'internal:3000',
        'x-forwarded-host': 'fieldbook.example.test',
        'x-forwarded-proto': 'https',
      },
    });
    expect(redirectOnBrowserHost(req, '/sign-in').headers.get('location')).toBe(
      'https://fieldbook.example.test/sign-in',
    );
  });
});
