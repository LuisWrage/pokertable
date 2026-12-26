/** What a socket to our own server says about who opens it: nothing here, the browser sends the session cookie. */
export const introduction = async (): Promise<Record<string, string>> => ({});

/** Whether the page asks a table for a sign of life. A browser tells by itself when a connection is gone. */
export const asksForLife: boolean = false;
