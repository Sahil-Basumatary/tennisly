package dev.sahilbasumatary.replayservice.client.dto;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import dev.sahilbasumatary.replayservice.domain.PlayerSide;
import dev.sahilbasumatary.replayservice.domain.Surface;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Stream;

@JsonIgnoreProperties(ignoreUnknown = true)
public record MatchSummary(
        UUID id,
        String externalId,
        UUID tournamentId,
        Surface surface,
        String status,
        int bestOfSets,
        List<MatchPlayerSummary> players,
        int pointsPlayed,
        Map<String, Object> metadata) {

    private static final Pattern WOMENS_EVENT = Pattern.compile("\\b(WTA|Women|W\\d{2,3})\\b");

    public MatchPlayerSummary playerOn(PlayerSide side) {
        return players.stream().filter(player -> player.side() == side).findFirst().orElse(null);
    }

    public boolean isWomensMatch() {
        if (metadata == null) {
            return false;
        }
        if (metadata.get("tour") instanceof String tour && !tour.isBlank()) {
            return tour.equalsIgnoreCase("wta");
        }
        // Matches stored before the feed passed the tour through only hint at it.
        return Stream.of("tournamentName", "round")
                        .anyMatch(key -> WOMENS_EVENT.matcher(text(key)).find())
                || Stream.of("homeExternalId", "awayExternalId")
                        .anyMatch(key -> text(key).startsWith("wta-"));
    }

    private String text(String key) {
        return metadata.get(key) instanceof String value ? value : "";
    }
}
