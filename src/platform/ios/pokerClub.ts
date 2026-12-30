/** The app's own native part (ios/App/App/PokerClubPlugin.swift). Refusals carry a `code`, `CANCELLED` among them. */
import { registerPlugin } from '@capacitor/core';

interface PokerClubPlugin {
  getSecret(options: { key: string }): Promise<{ value: string | null }>;
  setSecret(options: { key: string; value: string | null }): Promise<void>;
  webSignIn(options: { url: string; scheme: string }): Promise<{ url: string }>;
  /** `nonce` is hashed already. */
  appleSignIn(options: { nonce: string }): Promise<{ identityToken: string; authorizationCode: string; name: string | null }>;
  keepAwake(options: { on: boolean }): Promise<void>;
  uncover(): Promise<void>;
  pictureFile(options: { base64: string; name: string }): Promise<{ uri: string }>;
  features(): Promise<{ apple: boolean; push: boolean; links: boolean; sandbox: boolean }>;
}

/** Never let a promise resolve to this object: everything asked of it is taken for a native method, `then` too. */
export const PokerClub = registerPlugin<PokerClubPlugin>('PokerClub');
