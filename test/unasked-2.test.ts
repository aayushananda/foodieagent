import { askForChanges } from './request-helpers.ts';

askForChanges('makes some other change', [
  { do: 'add', dish: 'S2', count: 2 }, { do: 'swap', line: 'B1', dish: 'S2' }, { do: 'remove', line: 'B1' }, { do: 'more', line: 'B1', count: 1 },
  { do: 'set', line: 'B1', count: 3 }, { do: 'empty' }, { do: 'order' }, { do: 'cancel', order: 'R1' },
]);
