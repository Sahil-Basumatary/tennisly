import { getMatchCentre } from "@/services/scaffolds";
import { CourtPreview } from "./CourtPreview";

type PageProps = {
  searchParams: Promise<{ matchId?: string | string[] }>;
};

export default async function CourtPreviewPage({ searchParams }: PageProps) {
  const { matchId } = await searchParams;
  const id = typeof matchId === "string" ? matchId : undefined;
  return <CourtPreview matchId={id} match={id ? await getMatchCentre(id) : null} />;
}
