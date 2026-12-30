import Link from "next/link";
import { PageHero } from "@/components/layout/PageHero";
import { PlayerName } from "@/components/player/PlayerName";
import { SectionSubnav } from "@/components/layout/SectionSubnav";
import { getScoresFeed } from "@/services/scores";

const subnav = [
  { id: "live", label: "Live Centre", href: "/matches?status=live" },
  { id: "replays", label: "Replays", href: "/matches?view=replays" },
];

type PageProps = {
  searchParams: Promise<{ view?: string; status?: string }>;
};

export default async function MatchesIndexPage({ searchParams }: PageProps) {
  const { view, status } = await searchParams;
  const replays = view === "replays";
  const uiStatus = replays ? "final" : status === "live" ? "live" : undefined;
  const feed = await getScoresFeed(uiStatus);
  const activeId = replays ? "replays" : "live";
  return (
    <>
      <PageHero
        eyebrow="Matches"
        title={replays ? "Replays" : "Live Centre"}
        description={
          replays
            ? "Completed matches with tape and court replay."
            : "Open any match for the scorebug, tape, and court replay."
        }
      />
      <SectionSubnav items={subnav} activeId={activeId} />
      <main id="main-content" className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6">
        <ul className="divide-y divide-hairline border border-hairline bg-white">
          {feed.items.length === 0 ? (
            <li className="px-4 py-10 text-center font-sans text-sm text-muted-foreground">
              {feed.unavailable
                ? replays
                  ? "The replay list isn’t loading right now."
                  : "The scores aren’t coming through right now."
                : replays
                  ? "No replays to watch yet."
                  : status === "live"
                    ? "Nothing live right now. Check Replays for finished matches."
                    : "No matches on the board right now."}
            </li>
          ) : (
            feed.items.map((match) => (
              <li key={match.id}>
                <Link
                  href={match.href}
                  className="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-surface-muted"
                >
                  <div>
                    <div className="flex flex-col gap-1.5">
                      <PlayerName name={match.home.name} photoUrl={match.home.photoUrl} size="sm" />
                      <PlayerName name={match.away.name} photoUrl={match.away.photoUrl} size="sm" />
                    </div>
                    <p className="font-sans text-[12px] text-muted-foreground">
                      {match.tournament} · {match.round}
                      {match.status === "live" ? " · LIVE" : ""}
                    </p>
                  </div>
                  <span className="font-data text-[12px] font-bold uppercase tracking-wide text-chrome">
                    Open
                  </span>
                </Link>
              </li>
            ))
          )}
        </ul>
      </main>
    </>
  );
}
