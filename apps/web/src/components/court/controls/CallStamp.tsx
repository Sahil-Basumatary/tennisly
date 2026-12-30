import { cn } from "@/lib/utils";

type CallStampProps = {
  call: "IN" | "OUT";
  className?: string;
};

/**
 * Hawk-Eye style bounce call. Parent remounts via `key` so the CSS pop plays
 * once per bounce decision without effect timers. It sits over the stands, since
 * the middle of the frame is where the players are.
 */
export function CallStamp({ call, className }: CallStampProps) {
  return (
    <div
      className={cn(
        "call-stamp-pop pointer-events-none absolute left-[14%] top-[38%] sm:left-1/2 sm:top-[17%]",
        className,
      )}
      aria-live="polite"
    >
      <p
        className={cn(
          "border-2 px-3 py-1 font-display text-lg font-bold tracking-[0.2em] text-white backdrop-blur-sm sm:text-xl",
          call === "IN" ? "border-emerald-400 bg-black/70" : "border-red-500 bg-black/75",
        )}
      >
        {call}
      </p>
    </div>
  );
}
