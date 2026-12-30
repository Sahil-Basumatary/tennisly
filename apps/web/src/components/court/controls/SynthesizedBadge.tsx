import { cn } from "@/lib/utils";

type SynthesizedBadgeProps = {
  className?: string;
};

export function SynthesizedBadge({ className }: SynthesizedBadgeProps) {
  return (
    <p
      className={cn(
        "pointer-events-none absolute right-2 top-2 z-10 bg-black/80 px-2 py-1 font-sans text-[11px] font-medium text-white/90 backdrop-blur-sm",
        className,
      )}
      title="Real match data. Simulated player and ball movement."
    >
      Simulated replay
    </p>
  );
}
