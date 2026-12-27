// Lets a check that was written for the real model run with the simple stand-in. It needs no key and costs nothing.
//   node --import ./qa/stand-in.mjs scripts/answers.ts more
import { registerHooks } from 'node:module';

const source = `import { offlinePlanner } from '../../scripts/offline-planner.ts';
export const loadServerConfig = () => ({ provider: offlinePlanner });`;
registerHooks({ load: (url, context, next) => (url.endsWith('/src/genie/config.ts') ? { format: 'module', shortCircuit: true, source } : next(url, context)) });
