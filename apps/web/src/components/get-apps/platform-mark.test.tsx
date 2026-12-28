// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { PlatformMark, ChromeWebStoreBadge } from './get-apps-content';

afterEach(cleanup);
it('inverts white standalone platform marks on light surfaces only', () => {
  const {container}=render(<PlatformMark src="/img/platforms/apple.svg"/>);
  const mark=container.querySelector('img')!;
  expect(mark.classList.contains('invert')).toBe(true);
  expect(mark.classList.contains('dark:invert-0')).toBe(true);
});
it('keeps the white Chrome logo on its permanently black store badge',()=>{
  const {container}=render(<ChromeWebStoreBadge/>);
  expect(container.querySelector('img')!.classList.contains('invert')).toBe(false);
});
