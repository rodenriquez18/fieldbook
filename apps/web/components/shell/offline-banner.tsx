'use client';

import { WifiOff } from 'lucide-react';
import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** Persistent top banner while offline (design.md > offline state). */
export function OfflineBanner({ message }: { message: string }) {
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  if (online) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-2 border-b border-warn bg-warn-tint px-4 py-2 text-dense text-warn"
    >
      <WifiOff aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
      {message}
    </div>
  );
}
