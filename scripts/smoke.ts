import { sdkCheck } from './sdk-check.ts';

console.table(await sdkCheck('http://127.0.0.1:3100'));
