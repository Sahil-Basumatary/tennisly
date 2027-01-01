package dev.sahilbasumatary.replayservice.client.dto;

import static org.assertj.core.api.Assertions.assertThat;

import dev.sahilbasumatary.replayservice.domain.Surface;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class MatchSummaryTest {

    @Test
    void trustsTheTourWhenTheFeedSentOne() {
        assertThat(match(Map.of("tour", "WTA")).isWomensMatch()).isTrue();
        assertThat(match(Map.of("tour", "atp", "tournamentName", "W35 Vigo")).isWomensMatch())
                .isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {"W35 Bydgoszcz", "W100 Tokyo", "ITF W15 Astana Women", "WTA Prague"})
    void readsOlderMatchesFromTheTournamentName(String name) {
        assertThat(match(Map.of("tournamentName", name)).isWomensMatch()).isTrue();
    }

    @Test
    void readsJointEventsFromThePlayerIds() {
        Map<String, Object> usOpen =
                Map.of("tournamentName", "US Open", "homeExternalId", "wta-1204");
        assertThat(match(usOpen).isWomensMatch()).isTrue();
    }

    @ParameterizedTest
    @ValueSource(strings = {"M15 Madrid", "M25 Warsaw", "US Open", "ITF M15 Bologna Men"})
    void treatsEverythingElseAsMens(String name) {
        assertThat(match(Map.of("tournamentName", name)).isWomensMatch()).isFalse();
        assertThat(match(null).isWomensMatch()).isFalse();
    }

    private static MatchSummary match(Map<String, Object> metadata) {
        return new MatchSummary(
                UUID.randomUUID(),
                null,
                null,
                Surface.HARD,
                "COMPLETED",
                3,
                List.of(),
                10,
                metadata);
    }
}
