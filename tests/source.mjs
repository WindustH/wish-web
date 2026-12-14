// Resolve the checkout under test independently of the test runner's working directory.
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const webRoot = resolve(process.env.WISH_WEB_REPO || fileURLToPath(new URL('../', import.meta.url)));
export const appRoot = resolve(process.env.WISH_APP_REPO || fileURLToPath(new URL('../../wish-app/', import.meta.url)));
/** @param {string} path */
export const webSource = (path) => new URL(path, pathToFileURL(webRoot + sep));
/** @param {string} path */
export const appSource = (path) => new URL(path, pathToFileURL(appRoot + sep));
