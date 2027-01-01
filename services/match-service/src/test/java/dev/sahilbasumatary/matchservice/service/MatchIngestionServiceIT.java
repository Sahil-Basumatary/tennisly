package dev.sahilbasumatary.matchservice.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.PlayerSide;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.ResolvedPlayerDto;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.ScoreSnapshot;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.UpstreamMatchDto;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.UpstreamPointDto;
import dev.sahilbasumatary.matchservice.entity.MatchStatus;
import dev.sahilbasumatary.matchservice.repository.MatchPointRepository;
import dev.sahilbasumatary.matchservice.repository.MatchRepository;
import dev.sahilbasumatary.matchservice.repository.PostgresMatchHarness;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.jdbc.AutoConfigureTestDatabase;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

// The scheduler calls ingestion with no surrounding transaction, so this test must not add one.
@EnabledIf("databaseAvailable")
@DataJpaTest
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class MatchIngestionServiceIT {

    private static DataSource database;

    static boolean databaseAvailable() {
        try {
            database = PostgresMatchHarness.dataSource();
            return true;
        } catch (RuntimeException ex) {
            return false;
        }
    }

    @TestConfiguration
    static class Database {
        @Bean
        DataSource dataSource() {
            return database;
        }
    }

    @Autowired private MatchRepository matches;
    @Autowired private MatchPointRepository points;
    @Autowired private PlatformTransactionManager transactionManager;

    private final long providerId = ThreadLocalRandom.current().nextLong(1L << 40, 1L << 50);

    @AfterEach
    void removeMatch() {
        matches.findByExternalId("lta-" + providerId).ifPresent(matches::delete);
    }

    @Test
    void finishesAMatchThatWasAlreadyStoredAsLive() {
        TennisDataMatchClient client = mock(TennisDataMatchClient.class);
        when(client.resolvePlayer(any(), any(), any(), any(), any()))
                .thenAnswer(
                        call ->
                                Optional.of(
                                        new ResolvedPlayerDto(
                                                UUID.nameUUIDFromBytes(
                                                        String.valueOf((Object) call.getArgument(0))
                                                                .getBytes()),
                                                "p",
                                                "Test",
                                                "Player",
                                                "GBR",
                                                "FEMALE")));
        when(client.listMatches(eq("live"), anyInt(), anyInt())).thenReturn(List.of(row("live")));
        when(client.listMatches(eq("completed"), anyInt(), anyInt()))
                .thenReturn(List.of(row("completed")));
        when(client.listPoints(anyLong()))
                .thenReturn(
                        List.of(new UpstreamPointDto(1, 1, 1, "WINNER", 3, Map.of("points", List.of("15", "0")))));
        MatchIngestionService service =
                new MatchIngestionService(
                        client,
                        matches,
                        points,
                        mock(MatchEventLogService.class),
                        mock(MatchEventDispatch.class),
                        new IngestSchedule(mock(StringRedisTemplate.class), IngestPlan.PRO),
                        transactionManager,
                        200);

        service.ingestBoard(IngestBoard.LIVE);
        service.ingestBoard(IngestBoard.COMPLETED);

        assertThat(matches.findByExternalId("lta-" + providerId))
                .hasValueSatisfying(
                        match -> {
                            assertThat(match.getStatus()).isEqualTo(MatchStatus.COMPLETED);
                            assertThat(match.getPointCount()).isEqualTo(1);
                            assertThat(match.getMetadata()).containsEntry("tour", "wta");
                        });
    }

    private UpstreamMatchDto row(String status) {
        return new UpstreamMatchDto(
                providerId,
                "lta-" + providerId,
                "Test Open",
                "wta",
                "HARD",
                "BO3",
                "Final",
                status,
                false,
                false,
                Instant.parse("2020-01-01T12:00:00Z"),
                new PlayerSide(1L, "Home", "Player", "Home Player"),
                new PlayerSide(2L, "Away", "Player", "Away Player"),
                null,
                new ScoreSnapshot(
                        List.of(2, 0), List.of(List.of(6, 6), List.of(3, 4)), List.of("0", "0"), 1, false));
    }
}
