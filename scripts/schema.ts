import { writeFile } from 'node:fs/promises';
import { snapshot } from '../src/contract.ts';

await writeFile('docs/schema.json', JSON.stringify(snapshot(), null, 2) + '\n');
