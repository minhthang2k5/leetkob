import { describe, expect, it } from 'vitest';
import { constraintEdit } from './constraintEdit';

const before = { text: 'Do not use `std::sort`.', deduction: 3 };

describe('constraintEdit', () => {
  it('sends only what changed', () => {
    expect(constraintEdit(before, before.text, '2')).toEqual({ body: { deduction: 2 } });
    expect(constraintEdit(before, 'Sort it yourself.', '3')).toEqual({
      body: { text: 'Sort it yourself.' }
    });
    expect(constraintEdit(before, 'Sort it yourself.', '0')).toEqual({
      body: { text: 'Sort it yourself.', deduction: 0 }
    });
  });

  it.each([
    [' ', '3', /để trống/],
    ['x'.repeat(2001), '3', /2000/],
    [before.text, '', /số nguyên/],
    [before.text, '1.5', /số nguyên/],
    [before.text, '-1', /số nguyên/],
    [before.text, '4', /chỉ được giảm, tối đa 3/],
    [before.text, '3', /Chưa có gì thay đổi/]
  ])('refuses %j with %j', (text, deduction, message) => {
    expect(constraintEdit(before, text, deduction)).toEqual({
      error: expect.stringMatching(message)
    });
  });
});
