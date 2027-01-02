package dev.sahilbasumatary.replayservice.export;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.sahilbasumatary.replayservice.client.MatchDataClient;
import dev.sahilbasumatary.replayservice.client.ShotDistributionClient;
import dev.sahilbasumatary.replayservice.client.dto.MatchSummary;
import dev.sahilbasumatary.replayservice.config.ReplayEngineProperties;
import dev.sahilbasumatary.replayservice.config.ReplayEngineVersions;
import dev.sahilbasumatary.replayservice.physics.BallPhysicsSimulator;
import dev.sahilbasumatary.replayservice.physics.LaunchSolver;
import dev.sahilbasumatary.replayservice.service.ReplayGenerationService;
import dev.sahilbasumatary.replayservice.storage.ReplayPayloadCodec;
import dev.sahilbasumatary.replayservice.trajectory.FrameAssembler;
import dev.sahilbasumatary.replayservice.trajectory.RallySynthesizer;
import dev.sahilbasumatary.replayservice.trajectory.ShotSampler;
import dev.sahilbasumatary.replayservice.trajectory.TrajectoryEngine;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.List;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

/**
 * Writes finished matches as static files, so watching one costs the backend nothing. Runs outside
 * Spring because it needs neither the database nor object storage.
 */
public final class ReplayExporter {

    private static final int PAGE_SIZE = 100;
    // A full point tape is the heaviest read match-service has, and it runs on 512 MB.
    private static final Duration DEFAULT_PAUSE = Duration.ofSeconds(2);

    private final MatchDataClient matches;
    private final ReplayGenerationService generator;
    private final ReplayPayloadCodec codec;
    private final ObjectMapper json;
    private final Duration pause;

    ReplayExporter(
            MatchDataClient matches,
            ReplayGenerationService generator,
            ReplayPayloadCodec codec,
            ObjectMapper json,
            Duration pause) {
        this.matches = matches;
        this.generator = generator;
        this.codec = codec;
        this.json = json;
        this.pause = pause;
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 2) {
            System.err.println("usage: ReplayExporter <upstream-url> <output-dir>");
            System.exit(2);
        }
        String pause = System.getenv("REPLAY_EXPORT_PAUSE");
        int written =
                forUpstream(args[0], pause == null ? DEFAULT_PAUSE : Duration.parse(pause))
                        .export(Path.of(args[1]));
        System.out.printf("%d new replays written to %s%n", written, args[1]);
    }

    private static ReplayExporter forUpstream(String url, Duration pause) {
        SimpleClientHttpRequestFactory requests = new SimpleClientHttpRequestFactory();
        requests.setConnectTimeout(Duration.ofSeconds(10));
        requests.setReadTimeout(Duration.ofSeconds(60));
        RestClient upstream = RestClient.builder().baseUrl(url).requestFactory(requests).build();
        MatchDataClient matches = new MatchDataClient(upstream);
        BallPhysicsSimulator physics = new BallPhysicsSimulator();
        ReplayGenerationService generator =
                new ReplayGenerationService(
                        matches,
                        new ShotDistributionClient(upstream),
                        new RallySynthesizer(),
                        new TrajectoryEngine(physics, new LaunchSolver(physics), new ShotSampler()),
                        new FrameAssembler(),
                        new ReplayEngineProperties(0, 0, 0, 0, 0, 0, 0));
        return new ReplayExporter(
                matches,
                generator,
                new ReplayPayloadCodec(),
                new ObjectMapper().findAndRegisterModules(),
                pause);
    }

    /** Any upstream failure ends the run. Finished files stay, so the next run carries on. */
    int export(Path root) throws IOException, InterruptedException {
        Path folder = root.resolve(ReplayEngineVersions.CURRENT);
        Files.createDirectories(folder);
        int written = 0;
        List<MatchSummary> page;
        for (int number = 0; !(page = matches.fetchCompleted(number, PAGE_SIZE)).isEmpty(); number++) {
            for (MatchSummary match : page) {
                Path target = folder.resolve(match.id() + ".json.gz");
                if (match.pointsPlayed() < 1 || Files.exists(target)) {
                    continue;
                }
                write(match, target);
                written++;
                Thread.sleep(pause.toMillis());
            }
        }
        return written;
    }

    private void write(MatchSummary match, Path target) throws IOException {
        byte[] payload = json.writeValueAsBytes(generator.generateMatchReplay(match.id()));
        // A half-written file would look finished to the next run.
        Path partial = target.resolveSibling(target.getFileName() + ".partial");
        Files.write(partial, codec.compress(payload).data());
        Files.move(partial, target, StandardCopyOption.ATOMIC_MOVE);
    }
}
