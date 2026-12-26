/** The pages lie inside the app, so the address of the server is built in, and the session goes along as a bearer. */
import type { Introduced } from '../types';
import { sessionToken } from './session';

export const site = (): string => __APP_SERVER__ ?? '';

export async function introduced(path: string): Promise<Introduced> {
  const token = await sessionToken();
  return { url: site() + path, headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: 'omit' };
}
