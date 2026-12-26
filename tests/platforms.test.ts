import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

/** The page is built with one side or the other: whatever it asks for has to be there on both, with the same types. */
type Same<A, B> = A extends B ? (B extends A ? true : never) : never;
type Twins = [
  Same<typeof import('../src/platform/web/account'), typeof import('../src/platform/ios/account')>,
  Same<typeof import('../src/platform/web/phone'), typeof import('../src/platform/ios/phone')>,
  Same<typeof import('../src/platform/web/push'), typeof import('../src/platform/ios/push')>,
  Same<typeof import('../src/platform/web/server'), typeof import('../src/platform/ios/server')>,
  Same<typeof import('../src/platform/web/share'), typeof import('../src/platform/ios/share')>,
  Same<typeof import('../src/platform/web/socket'), typeof import('../src/platform/ios/socket')>,
];
const twins: Twins = [true, true, true, true, true, true];

it('every part of the website has its twin in the app', async () => {
  const names = readdirSync('src/platform/web').map((file) => file.replace('.ts', ''));
  expect(names).toHaveLength(twins.length + 1); // links: the app exports one function more, for its test
  for (const name of names) {
    const [web, ios] = await Promise.all([import(`../src/platform/web/${name}.ts`), import(`../src/platform/ios/${name}.ts`)]) as [object, object];
    expect(Object.keys(ios), name).toEqual(expect.arrayContaining(Object.keys(web)));
  }
});
