import { useEffect, useState } from 'react';

/** `value`, but true only one frame after it became true (false at once). */
export function useSettled(value: boolean): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!value) return;
    const frame = requestAnimationFrame(() => setSettled(true));
    return () => {
      cancelAnimationFrame(frame);
      setSettled(false);
    };
  }, [value]);
  return value && settled;
}
