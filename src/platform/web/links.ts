/** Links that arrive while the page is open. A browser opens each one as a page of its own. */
export const onLink = (_open: (path: string) => void): (() => void) => () => undefined;
