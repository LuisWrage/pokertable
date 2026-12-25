/** What a browser can be told about while the page is closed. Each one has its own switch. */
export const PUSH_TOPICS = ['invites', 'evenings', 'hands'] as const;
export type PushTopic = (typeof PUSH_TOPICS)[number];
export type PushWants = Record<PushTopic, boolean>;

/** What arrives in the browser (public/push.js shows it). */
export interface PushMessage {
  title: string;
  body: string;
  /** Page of this site that a tap opens. */
  path: string;
  /** A newer message with the same tag takes the place of the older one. */
  tag: string;
}
