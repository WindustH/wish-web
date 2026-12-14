// Tests use the exact installed packages of the checkout under test, including its patches.
// Tests that inspect CommonJS packages use createRequire(webSource('package.json')).
import { registerHooks } from 'node:module';
import { webSource } from './source.mjs';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@wish-web/')) {
      return nextResolve(webSource(specifier.slice('@wish-web/'.length)).href, context);
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const bare = !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.includes(':');
      if (!bare || (error.code !== 'ERR_MODULE_NOT_FOUND' && error.code !== 'MODULE_NOT_FOUND')) throw error;
      return nextResolve(specifier, {
        ...context,
        parentURL: webSource('package.json').href,
      });
    }
  },
});
