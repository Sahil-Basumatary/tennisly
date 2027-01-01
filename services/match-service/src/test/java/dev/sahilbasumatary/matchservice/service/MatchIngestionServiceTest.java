package dev.sahilbasumatary.matchservice.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.PlayerSide;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.ResolvedPlayerDto;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.ScoreSnapshot;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.UpstreamMatchDto;
import dev.sahilbasumatary.matchservice.entity.Match;
import dev.sahilbasumatary.matchservice.repository.MatchPointRepository;
import dev.sahilbasumatary.matchservice.repository.MatchRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.PlatformTransactionManager;

class MatchIngestionServiceTest {

    @Test
    void readsEachBoardOnceWithoutTapesOnTheFreePlan() {
        TennisDataMatchClient matchClient = mock(TennisDataMatchClient.class);
        when(matchClient.listMatches("live", 200, 0)).thenReturn(List.of(upstream(null)));
        IngestSchedule schedule = mock(IngestSchedule.class);
        when(schedule.plan()).thenReturn(IngestPlan.FREE);
        when(schedule.claim(any())).thenReturn(true);
        final MatchIngestionService service =
                new MatchIngestionService(
                        matchClient,
                        mock(MatchRepository.class),
                        mock(MatchPointRepository.class),
                        mock(MatchEventLogService.class),
                        mock(MatchEventDispatch.class),
                        schedule,
                        mock(PlatformTransactionManager.class),
                        200);

        service.ingestDueBoards();

        verify(matchClient).listMatches("live", 200, 0);
        verify(matchClient).listMatches("upcoming", 200, 0);
        verify(matchClient).listMatches("completed", 200, 0);
        verify(matchClient, never()).listPoints(anyLong());
        verify(schedule).retrySooner(IngestBoard.COMPLETED);
    }

    @Test
    void storesTheSourceTourForLaterOrdering() {
        Match saved = ingest(null);
        assertEquals("wta", saved.getMetadata().get("tour"));
    }

    @Test
    void readsGamesPlayerByPlayer() {
        Match saved =
                ingest(
                        new ScoreSnapshot(
                                List.of(1, 2),
                                List.of(List.of(7, 2, 3), List.of(6, 6, 6)),
                                List.of("0", "0"),
                                1,
                                false));
        assertEquals(
                List.of(Map.of("HOME", List.of(7, 2, 3), "AWAY", List.of(6, 6, 6))),
                saved.getCurrentScore().get("sets"));
    }

    private static Match ingest(ScoreSnapshot score) {
        TennisDataMatchClient matchClient = mock(TennisDataMatchClient.class);
        MatchRepository matchRepository = mock(MatchRepository.class);
        MatchEventLogService eventLogService = mock(MatchEventLogService.class);
        final MatchIngestionService service =
                new MatchIngestionService(
                        matchClient,
                        matchRepository,
                        mock(MatchPointRepository.class),
                        eventLogService,
                        mock(MatchEventDispatch.class),
                        mock(IngestSchedule.class),
                        mock(PlatformTransactionManager.class),
                        200);
        ResolvedPlayerDto home =
                new ResolvedPlayerDto(
                        UUID.randomUUID(), "home", "Home", "Player", "GBR", "FEMALE");
        ResolvedPlayerDto away =
                new ResolvedPlayerDto(
                        UUID.randomUUID(), "away", "Away", "Player", "USA", "FEMALE");
        when(matchClient.resolvePlayer(any(), any(), any(), any(), any()))
                .thenReturn(Optional.of(home), Optional.of(away));
        when(matchRepository.findByExternalId("lta-42")).thenReturn(Optional.empty());
        when(matchRepository.saveAndFlush(any(Match.class)))
                .thenAnswer(
                        invocation -> {
                            Match saved = invocation.getArgument(0);
                            saved.setId(UUID.randomUUID());
                            return saved;
                        });
        service.upsertMatch(upstream(score), List.of());

        ArgumentCaptor<Match> saved = ArgumentCaptor.forClass(Match.class);
        verify(matchRepository).saveAndFlush(saved.capture());
        return saved.getValue();
    }

    private static UpstreamMatchDto upstream(ScoreSnapshot score) {
        return new UpstreamMatchDto(
                42,
                "lta-42",
                "Monterrey Open",
                "wta",
                "HARD",
                "BEST_OF_THREE",
                "Round of 32",
                "live",
                false,
                false,
                Instant.parse("2026-08-25T12:00:00Z"),
                new PlayerSide(1L, "Home", "Player", "Home Player"),
                new PlayerSide(2L, "Away", "Player", "Away Player"),
                null,
                score);
    }
}
