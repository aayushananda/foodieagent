import { useEffect, useRef } from 'react';

/**
 * The newest value while `fresh` is true, and the last fresh one after that.
 * A screen that is being covered by the next one keeps its words until it is out of sight.
 */
export function useLast<T>(value: T, fresh: boolean): T {
  const kept = useRef(value);
  useEffect(() => {
    if (fresh) kept.current = value;
  });
  return fresh ? value : kept.current;
}
