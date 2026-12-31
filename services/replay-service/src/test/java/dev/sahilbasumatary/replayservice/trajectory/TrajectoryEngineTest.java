package dev.sahilbasumatary.replayservice.trajectory;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.sahilbasumatary.replayservice.config.ReplayEngineProperties;
import dev.sahilbasumatary.replayservice.domain.PlayerSide;
import dev.sahilbasumatary.replayservice.domain.PlayerTier;
import dev.sahilbasumatary.replayservice.domain.ServeCourt;
import dev.sahilbasumatary.replayservice.domain.ShotType;
import dev.sahilbasumatary.replayservice.domain.Surface;
import dev.sahilbasumatary.replayservice.physics.BallPhysicsSimulator;
import dev.sahilbasumatary.replayservice.physics.CourtGeometry;
import dev.sahilbasumatary.replayservice.physics.LaunchSolver;
import java.util.List;
import org.junit.jupiter.api.Test;

class TrajectoryEngineTest {

    private static final long SEED = 123_456L;

    private final BallPhysicsSimulator simulator = new BallPhysicsSimulator();
    private final TrajectoryEngine engine =
            new TrajectoryEngine(simulator, new LaunchSolver(simulator), new ShotSampler());
    private final ReplayEngineProperties properties =
            new ReplayEngineProperties(60, 0.004, 6.0, 48, 0.1, 40);

    private final List<ShotType> shotTypes =
            List.of(
                    ShotType.FIRST_SERVE,
                    ShotType.FOREHAND_GROUNDSTROKE,
                    ShotType.BACKHAND_GROUNDSTROKE);

    private ShotDistributionIndex index() {
        return ShotDistributionIndex.from(
                List.of(
                        ShotModels.serve(),
                        ShotModels.groundstroke(ShotType.FOREHAND_GROUNDSTROKE),
                        ShotModels.groundstroke(ShotType.BACKHAND_GROUNDSTROKE)));
    }

    @Test
    void generatesOneTrajectoryPerShotWithFrames() {
        PointTrajectory trajectory =
                engine.generate(
                        1,
                        PlayerSide.HOME,
                        shotTypes,
                        PlayerTier.OTHER,
                        PlayerTier.OTHER,
                        Surface.HARD,
                        index(),
                        SEED,
                        properties,
                        new PointContext(ServeCourt.DEUCE, true, 1.0));

        assertEquals(shotTypes.size(), trajectory.shots().size());
        assertTrue(trajectory.durationSeconds() > 0.0);
        trajectory
                .shots()
                .forEach(shot -> assertFalse(shot.samples().isEmpty(), "shot must have samples"));
    }

    @Test
    void ballStaysWithinPlayableBounds() {
        PointTrajectory trajectory =
                engine.generate(
                        1,
                        PlayerSide.HOME,
                        shotTypes,
                        PlayerTier.OTHER,
                        PlayerTier.OTHER,
                        Surface.HARD,
                        index(),
                        SEED,
                        properties,
                        new PointContext(ServeCourt.DEUCE, true, 1.0));

        trajectory
                .shots()
                .forEach(
                        shot ->
                                shot.samples()
                                        .forEach(
                                                sample -> {
                                                    assertTrue(
                                                            sample.position().z() >= -0.01,
                                                            "ball should not sink below the court");
                                                    assertTrue(
                                                            sample.position().z() < 20.0,
                                                            "ball height should be realistic");
                                                    assertTrue(
                                                            Math.abs(sample.position().y())
                                                                    < CourtGeometry
                                                                                    .HALF_LENGTH_METRES
                                                                            + 5.5,
                                                            "ball should stay near the court");
                                                }));
    }

    @Test
    void generationIsDeterministicForSameSeed() {
        PointTrajectory first =
                engine.generate(
                        1,
                        PlayerSide.HOME,
                        shotTypes,
                        PlayerTier.OTHER,
                        PlayerTier.OTHER,
                        Surface.HARD,
                        index(),
                        SEED,
                        properties,
                        new PointContext(ServeCourt.DEUCE, true, 1.0));
        PointTrajectory second =
                engine.generate(
                        1,
                        PlayerSide.HOME,
                        shotTypes,
                        PlayerTier.OTHER,
                        PlayerTier.OTHER,
                        Surface.HARD,
                        index(),
                        SEED,
                        properties,
                        new PointContext(ServeCourt.DEUCE, true, 1.0));

        assertEquals(first.shots().get(2).landingPoint(), second.shots().get(2).landingPoint());
    }

    @Test
    void servesLandInTheDiagonalBox() {
        for (PlayerSide server : PlayerSide.values()) {
            for (ServeCourt court : ServeCourt.values()) {
                for (long seed = 0; seed < 100; seed++) {
                    ShotTrajectory serve = play(server, court, true, seed).shots().get(0);
                    int sign = server == PlayerSide.HOME ? 1 : -1;
                    double depth = sign * serve.landingPoint().y();
                    double lateral = -sign * court.lateralSign() * serve.landingPoint().x();
                    String where = server + " " + court + " seed " + seed;
                    assertTrue(
                            depth > 0 && depth <= CourtGeometry.SERVICE_LINE_FROM_NET_METRES,
                            where + " depth " + depth);
                    assertTrue(
                            lateral > 0 && lateral <= CourtGeometry.SINGLES_HALF_WIDTH_METRES,
                            where + " lateral " + lateral);
                    assertTrue(netClearance(serve) > 0, where + " went through the net");
                }
            }
        }
    }

    @Test
    void slowerServePaceStillFindsTheBox() {
        for (ServeCourt court : ServeCourt.values()) {
            double full = 0;
            double eased = 0;
            for (long seed = 0; seed < 100; seed++) {
                ShotTrajectory serve =
                        play(PlayerSide.HOME, court, true, seed, 0.87).shots().get(0);
                double depth = serve.landingPoint().y();
                assertTrue(
                        depth > 0 && depth <= CourtGeometry.SERVICE_LINE_FROM_NET_METRES,
                        court + " seed " + seed + " depth " + depth);
                assertTrue(netClearance(serve) > 0, court + " seed " + seed + " hit the net");
                eased += serve.launchSpeedMetresPerSecond();
                full +=
                        play(PlayerSide.HOME, court, true, seed)
                                .shots()
                                .get(0)
                                .launchSpeedMetresPerSecond();
            }
            assertTrue(eased < full * 0.93, court + " serves barely slowed down");
        }
    }

    @Test
    void lastShotAgreesWithTheLedger() {
        for (long seed = 0; seed < 100; seed++) {
            PointTrajectory won = play(PlayerSide.HOME, ServeCourt.DEUCE, true, seed);
            PointTrajectory lost = play(PlayerSide.HOME, ServeCourt.DEUCE, false, seed);
            assertTrue(isIn(won), "winner landed out, seed " + seed);
            assertFalse(isIn(lost), "error landed in, seed " + seed);
        }
    }

    private PointTrajectory play(
            PlayerSide server, ServeCourt court, boolean landsIn, long seed) {
        return play(server, court, landsIn, seed, 1.0);
    }

    private PointTrajectory play(
            PlayerSide server, ServeCourt court, boolean landsIn, long seed, double servePace) {
        return engine.generate(
                1,
                server,
                shotTypes,
                PlayerTier.OTHER,
                PlayerTier.OTHER,
                Surface.HARD,
                index(),
                seed,
                properties,
                new PointContext(court, landsIn, servePace));
    }

    private static boolean isIn(PointTrajectory point) {
        ShotTrajectory last = point.shots().get(point.shots().size() - 1);
        return Math.abs(last.landingPoint().y()) <= CourtGeometry.HALF_LENGTH_METRES
                && Math.abs(last.landingPoint().x()) <= CourtGeometry.SINGLES_HALF_WIDTH_METRES;
    }

    private static double netClearance(ShotTrajectory shot) {
        var samples = shot.samples();
        for (int at = 1; at < samples.size(); at++) {
            var before = samples.get(at - 1).position();
            var after = samples.get(at).position();
            if (before.y() * after.y() <= 0) {
                return Math.max(before.z(), after.z()) - CourtGeometry.netHeightAt(after.x());
            }
        }
        return Double.NEGATIVE_INFINITY;
    }
}
