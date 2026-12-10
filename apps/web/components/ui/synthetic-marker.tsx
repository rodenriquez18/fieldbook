import { Badge } from './badge';

/** Persistent SYNTHETIC marker for Program 000 records and screens (design.md section 2). */
export function SyntheticMarker({ label }: { label: string }) {
  return (
    <Badge tone="synthetic" className="tracking-[0.04em] uppercase">
      {label}
    </Badge>
  );
}
