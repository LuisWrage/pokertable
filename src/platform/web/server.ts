/**
 * Where our own server is and how a request tells it who asks. Every file of this folder has a twin in ../ios/ with the
 * same exports; `--mode ios` builds the app with those (`imports` in package.json).
 */
import type { Introduced } from '../types';

/** Start of every address of this site, also of the links that are passed on. */
export const site = (): string => window.location.origin;

/** The browser sends the session cookie by itself. */
export const introduced = async (path: string): Promise<Introduced> => ({ url: path, headers: {} });
