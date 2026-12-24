import { offlinePlanner } from './offline-planner.ts';

/** For tests and the demo only. The server never starts with this. */
export const testProvider = { ...offlinePlanner, label: 'Test provider · offline' };
