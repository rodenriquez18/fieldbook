'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useState, type ReactNode } from 'react';

/** Tablet side rail that collapses to icons (labels stay available to screen readers). */
export function CollapsibleRail({
  children,
  collapseLabel,
  expandLabel,
}: {
  children: ReactNode;
  collapseLabel: string;
  expandLabel: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div
      data-collapsed={collapsed}
      className="group/rail flex h-full flex-col gap-1 p-2 data-[collapsed=false]:w-52 data-[collapsed=true]:w-16"
    >
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        className="mb-2 flex min-h-11 items-center gap-3 rounded-sm px-3 text-dense text-ink-muted hover:text-ink group-data-[collapsed=true]/rail:justify-center group-data-[collapsed=true]/rail:px-0"
      >
        {collapsed ? (
          <PanelLeftOpen aria-hidden className="size-5" strokeWidth={1.5} />
        ) : (
          <PanelLeftClose aria-hidden className="size-5" strokeWidth={1.5} />
        )}
        <span className="group-data-[collapsed=true]/rail:sr-only">
          {collapsed ? expandLabel : collapseLabel}
        </span>
      </button>
      {children}
    </div>
  );
}
