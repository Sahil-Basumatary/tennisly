import { RemotePhoto } from "@/components/media/RemotePhoto";
import { playerPortrait } from "@/lib/player-portraits";
import { playerInitials, publicPlayerName } from "@/lib/player-directory";
import { cn } from "@/lib/utils";

export type CourtPlayer = { name: string; photoUrl?: string | null; country?: string };

/** Every camera sits behind the away baseline, so the away card goes low and the home card high. */
export function PlayerCards({ home, away }: { home: CourtPlayer; away: CourtPlayer }) {
  return (
    <>
      <PlayerCard player={home} className="right-3 top-36" />
      <PlayerCard player={away} className="bottom-16 left-3" />
    </>
  );
}

function PlayerCard({ player, className }: { player: CourtPlayer; className: string }) {
  const name = publicPlayerName(player.name);
  const portrait = playerPortrait(player.name);
  const face = portrait?.face;
  const country = player.country && player.country !== "—" ? player.country : null;
  return (
    <figure
      className={cn(
        "pointer-events-none absolute hidden items-center gap-3 bg-black/75 pr-4 text-white backdrop-blur-sm sm:flex",
        className,
      )}
    >
      <span className="relative block h-16 w-14 shrink-0 overflow-hidden bg-white/10">
        <RemotePhoto
          src={portrait?.photoUrl ?? player.photoUrl}
          alt=""
          className={face ? "inset-auto left-1/2 top-1/2 h-auto max-w-none" : "object-cover object-[center_12%]"}
          style={face ? {
            transformOrigin: `${face.x * 100}% ${face.y * 100}%`,
            transform: `translate(${-face.x * 100}%, ${-face.y * 100}%) scale(${face.zoom})`,
          } : undefined}
          fallback={
            <span className="flex h-full items-center justify-center font-data text-sm font-bold">
              {playerInitials(name)}
            </span>
          }
        />
      </span>
      <figcaption>
        <p className="font-display text-sm font-semibold leading-tight">{name}</p>
        {country ? <p className="mt-0.5 font-sans text-[11px] text-white/70">{country}</p> : null}
      </figcaption>
    </figure>
  );
}
