import type { NextFunction, Request, Response } from 'express';

import {
  forwardedForNormaliser,
  normaliseForwardedFor,
  stripForwardedPort,
} from '../middleware/forwarded-for.middleware';

/**
 * The claim under test is narrow and its failure mode is silent: if a port
 * survives into `req.ip`, every request lands in its own throttler bucket and
 * the rate limits stop existing without anything failing. So the IPv6 cases
 * matter as much as the IPv4 one — a naive `split(':')` passes the headline
 * case and mangles every address in the other family.
 */
describe('stripForwardedPort', () => {
  it('removes a port from an IPv4 address', () => {
    expect(stripForwardedPort('1.2.3.4:52134')).toBe('1.2.3.4');
  });

  it('leaves a bare IPv4 address alone', () => {
    expect(stripForwardedPort('1.2.3.4')).toBe('1.2.3.4');
  });

  it('removes a port from a bracketed IPv6 address', () => {
    expect(stripForwardedPort('[2001:db8::1]:443')).toBe('2001:db8::1');
  });

  it('unwraps a bracketed IPv6 address carrying no port', () => {
    expect(stripForwardedPort('[2001:db8::1]')).toBe('2001:db8::1');
  });

  it('leaves an unbracketed IPv6 address whole', () => {
    // The case a `split(':')` implementation turns into "2001".
    expect(stripForwardedPort('2001:db8::1')).toBe('2001:db8::1');
  });

  it('leaves a loopback IPv6 address whole', () => {
    expect(stripForwardedPort('::1')).toBe('::1');
  });

  it('trims surrounding whitespace', () => {
    expect(stripForwardedPort('  1.2.3.4:80  ')).toBe('1.2.3.4');
  });
});

describe('normaliseForwardedFor', () => {
  it('normalises every entry in a chain', () => {
    expect(normaliseForwardedFor('1.2.3.4:52134, 10.0.0.1:80')).toBe(
      '1.2.3.4, 10.0.0.1',
    );
  });

  it('is a no-op on a header that carries no ports', () => {
    expect(normaliseForwardedFor('1.2.3.4, 10.0.0.1')).toBe(
      '1.2.3.4, 10.0.0.1',
    );
  });

  it('mixes address families without confusing them', () => {
    expect(normaliseForwardedFor('[2001:db8::1]:443, 1.2.3.4:80, ::1')).toBe(
      '2001:db8::1, 1.2.3.4, ::1',
    );
  });

  it('drops empty entries rather than emitting a blank hop', () => {
    expect(normaliseForwardedFor('1.2.3.4:80, , 10.0.0.1')).toBe(
      '1.2.3.4, 10.0.0.1',
    );
  });
});

describe('forwardedForNormaliser', () => {
  function run(header: unknown): unknown {
    const request = {
      headers: { 'x-forwarded-for': header },
    } as unknown as Request;
    const next = jest.fn() as unknown as NextFunction;

    forwardedForNormaliser()(request, {} as Response, next);

    expect(next).toHaveBeenCalledTimes(1);

    return request.headers['x-forwarded-for'];
  }

  it('rewrites a string header in place', () => {
    expect(run('1.2.3.4:52134')).toBe('1.2.3.4');
  });

  it('rewrites every entry of a repeated header', () => {
    // Node exposes a repeated header as an array; Express reads the first, but
    // leaving the rest unnormalised would let the two disagree.
    expect(run(['1.2.3.4:80', '10.0.0.1:443'])).toEqual([
      '1.2.3.4',
      '10.0.0.1',
    ]);
  });

  it('passes through when the header is absent', () => {
    expect(run(undefined)).toBeUndefined();
  });
});
