package dev.sahilbasumatary.replayservice.export;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.sahilbasumatary.replayservice.client.MatchDataClient;
import dev.sahilbasumatary.replayservice.client.dto.MatchSummary;
import dev.sahilbasumatary.replayservice.config.ReplayEngineVersions;
import dev.sahilbasumatary.replayservice.domain.Surface;
import dev.sahilbasumatary.replayservice.dto.response.MatchReplayResponse;
import dev.sahilbasumatary.replayservice.exception.DownstreamServiceException;
import dev.sahilbasumatary.replayservice.service.ReplayGenerationService;
import dev.sahilbasumatary.replayservice.storage.ReplayPayloadCodec;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ReplayExporterTest {

    @TempDir private Path root;
    private final MatchDataClient matches = mock(MatchDataClient.class);
    private final ReplayGenerationService generator = mock(ReplayGenerationService.class);
    private final ReplayPayloadCodec codec = new ReplayPayloadCodec();
    private final ObjectMapper json = new ObjectMapper();
    private final MatchSummary first = match(12);
    private final MatchSummary second = match(90);
    private ReplayExporter exporter;

    @BeforeEach
    void setUp() {
        exporter = new ReplayExporter(matches, generator, codec, json, Duration.ZERO);
        when(matches.fetchCompleted(anyInt(), anyInt())).thenReturn(List.of());
        when(generator.generateMatchReplay(any())).thenAnswer(call -> replay(call.getArgument(0)));
    }

    @Test
    void writesEveryPageUnderTheEngineVersion() throws Exception {
        when(matches.fetchCompleted(0, 100)).thenReturn(List.of(first));
        when(matches.fetchCompleted(1, 100)).thenReturn(List.of(second));
        assertThat(exporter.export(root)).isEqualTo(2);
        JsonNode saved = json.readTree(codec.decompress(Files.readAllBytes(file(second)), null));
        assertThat(saved.get("matchId").asText()).isEqualTo(second.id().toString());
        assertThat(saved.get("engineVersion").asText()).isEqualTo(ReplayEngineVersions.CURRENT);
    }

    @Test
    void leavesFinishedFilesAndEmptyMatchesAlone() throws Exception {
        MatchSummary empty = match(0);
        when(matches.fetchCompleted(0, 100)).thenReturn(List.of(first, empty));
        exporter.export(root);
        assertThat(exporter.export(root)).isZero();
        verify(generator, times(1)).generateMatchReplay(first.id());
        verify(generator, never()).generateMatchReplay(empty.id());
    }

    @Test
    void stopsAtTheFirstUpstreamFailureAndKeepsWhatIsDone() throws Exception {
        MatchSummary third = match(40);
        when(matches.fetchCompleted(0, 100)).thenReturn(List.of(first, second, third));
        when(generator.generateMatchReplay(second.id()))
                .thenThrow(new DownstreamServiceException("match-service is unavailable", null));
        assertThatThrownBy(() -> exporter.export(root))
                .isInstanceOf(DownstreamServiceException.class);
        verify(generator, never()).generateMatchReplay(third.id());
        try (Stream<Path> files = Files.list(root.resolve(ReplayEngineVersions.CURRENT))) {
            assertThat(files).containsExactly(file(first));
        }
    }

    private Path file(MatchSummary match) {
        return root.resolve(ReplayEngineVersions.CURRENT).resolve(match.id() + ".json.gz");
    }

    private static MatchSummary match(int points) {
        return new MatchSummary(
                UUID.randomUUID(), null, null, Surface.HARD, "COMPLETED", 3, List.of(), points, null);
    }

    private static MatchReplayResponse replay(UUID id) {
        return new MatchReplayResponse(
                id,
                Surface.HARD,
                60,
                0,
                0,
                0,
                0,
                List.of(),
                List.of(),
                List.of(),
                ReplayEngineVersions.CURRENT);
    }
}
