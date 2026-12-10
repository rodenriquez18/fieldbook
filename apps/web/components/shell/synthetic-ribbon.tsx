/** Shown on every screen of environments that hold only synthetic data (demo, local). */
export function SyntheticRibbon({ label }: { label: string }) {
  return (
    <div className="border-b border-synthetic bg-synthetic-tint px-4 py-1 text-center text-caption font-medium tracking-[0.04em] text-synthetic uppercase">
      {label}
    </div>
  );
}
