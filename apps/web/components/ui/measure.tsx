/** A value with its unit: mono figures, muted unit, never split across lines (design.md > type). */
export function Measure({ value, unit }: { value: string; unit: string }) {
  return (
    <span className="whitespace-nowrap">
      <span className="font-mono">{value}</span> <span className="text-ink-muted">{unit}</span>
    </span>
  );
}
