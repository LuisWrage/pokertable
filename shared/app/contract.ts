/** What the pages inside the iOS app and the server agree on. */

/** Where the pages of the app live. The server lets this origin in besides its own (worker/appDoor.ts). */
export const APP_ORIGIN = 'capacitor://localhost';
/** Addresses that open the app, `pokerclub://konto?...` at the end of a sign-in for example. */
export const APP_SCHEME = 'pokerclub';
/** A socket carries no header, so the app names its session in the address: a ticket that is good for one connection. */
export const TICKET_PARAM = '_ticket';
