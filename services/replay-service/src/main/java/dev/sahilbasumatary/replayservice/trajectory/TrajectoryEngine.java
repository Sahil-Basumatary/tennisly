package dev.sahilbasumatary.replayservice.trajectory;

import dev.sahilbasumatary.replayservice.client.dto.ShotDistributionModel;
import dev.sahilbasumatary.replayservice.config.ReplayEngineProperties;
import dev.sahilbasumatary.replayservice.domain.PlayerSide;
import dev.sahilbasumatary.replayservice.domain.PlayerTier;
import dev.sahilbasumatary.replayservice.domain.ShotType;
import dev.sahilbasumatary.replayservice.domain.Surface;
import dev.sahilbasumatary.replayservice.physics.BallPathBuffer;
import dev.sahilbasumatary.replayservice.physics.BallPhysicsSimulator;
import dev.sahilbasumatary.replayservice.physics.BounceProfile;
import dev.sahilbasumatary.replayservice.physics.CourtGeometry;
import dev.sahilbasumatary.replayservice.physics.LaunchSolver;
import dev.sahilbasumatary.replayservice.physics.Vector3;
import java.util.ArrayList;
import java.util.List;
import java.util.SplittableRandom;
import java.util.random.RandomGenerator;
import org.springframework.stereotype.Component;

/**
 * Turns a point's shot sequence into a continuous, physically consistent rally. Each shot is solved
 * so it lands where the sampled distribution dictates, simulated with full aerodynamics, then
 * chained: where one shot reaches the opponent becomes the contact point of the next.
 */
@Component
public class TrajectoryEngine {

    private static final double BASELINE_REST_OFFSET_METRES = 0.90;
    private static final double SERVER_LATERAL_METRES = 0.95;
    private static final double RETURNER_LATERAL_METRES = 3.0;
    private static final double SERVE_LINE_MARGIN_METRES = 0.20;
    private static final int SOLVE_ATTEMPTS = 14;
    private static final double SERVE_SLOWDOWN = 0.96;
    private static final double DRIVE_SPEEDUP = 1.04;
    private static final double LONG_MISS_PROBABILITY = 0.65;
    private static final double MIN_MISS_METRES = 0.20;
    private static final double MISS_SPREAD_METRES = 0.80;
    private static final double POINT_END_SECONDS = 1.1;
    private static final double BACK_WALL_METRES = CourtGeometry.HALF_LENGTH_METRES + 5.0;
    private static final double BEATEN_RECEIVER_REACH = 0.55;
    private static final double EARLIEST_RISING_CONTACT_METRES =
            CourtGeometry.HALF_LENGTH_METRES - 1.2;
    private static final double DEEPEST_CONTACT_METRES = CourtGeometry.HALF_LENGTH_METRES + 1.5;
    private static final double LOWEST_CONTACT_METRES = 0.60;
    private static final double HIGHEST_CONTACT_METRES = 1.40;
    private static final double RECEIVER_CONTACT_HEIGHT_METRES =
            CourtGeometry.GROUNDSTROKE_CONTACT_HEIGHT_METRES;

    private final BallPhysicsSimulator simulator;
    private final LaunchSolver launchSolver;
    private final ShotSampler shotSampler;

    public TrajectoryEngine(
            BallPhysicsSimulator simulator, LaunchSolver launchSolver, ShotSampler shotSampler) {
        this.simulator = simulator;
        this.launchSolver = launchSolver;
        this.shotSampler = shotSampler;
    }

    public PointTrajectory generate(
            int sequence,
            PlayerSide serverSide,
            List<ShotType> shotTypes,
            PlayerTier serverTier,
            PlayerTier receiverTier,
            Surface surface,
            ShotDistributionIndex index,
            long seed,
            ReplayEngineProperties engine,
            PointContext context) {
        RandomGenerator random = new SplittableRandom(seed);
        BounceProfile profile = BounceProfile.forSurface(surface);
        double baselineRest = CourtGeometry.HALF_LENGTH_METRES - BASELINE_REST_OFFSET_METRES;

        int serverSign = serverSide == PlayerSide.HOME ? 1 : -1;
        int courtSign = context.serveCourt().lateralSign();
        // Serves go diagonally, so the returner waits across the net on the opposite side.
        double returnerX = -serverSign * courtSign * RETURNER_LATERAL_METRES;
        Vector3 homePosition =
                new Vector3(serverSide == PlayerSide.HOME ? 0 : returnerX, -baselineRest, 0);
        Vector3 awayPosition =
                new Vector3(serverSide == PlayerSide.AWAY ? 0 : returnerX, baselineRest, 0);

        List<ShotTrajectory> shots = new ArrayList<>(shotTypes.size());
        Vector3 contactPoint = null;
        double totalDuration = 0.0;
        BallPathBuffer scratch = new BallPathBuffer();

        for (int shotIndex = 0; shotIndex < shotTypes.size(); shotIndex++) {
            ShotType shotType = shotTypes.get(shotIndex);
            int sign = serverSign * ((shotIndex % 2 == 0) ? 1 : -1);
            boolean lastShot = shotIndex == shotTypes.size() - 1;
            PlayerSide hitterSide = sign == 1 ? PlayerSide.HOME : PlayerSide.AWAY;
            PlayerTier tier = shotIndex % 2 == 0 ? serverTier : receiverTier;

            Vector3 launchPoint =
                    shotIndex == 0
                            ? serveLaunchPoint(sign, courtSign)
                            : new Vector3(
                                    contactPoint.x(),
                                    contactPoint.y(),
                                    contactPoint.z());

            if (hitterSide == PlayerSide.HOME) {
                homePosition = new Vector3(launchPoint.x(), launchPoint.y(), 0);
            } else {
                awayPosition = new Vector3(launchPoint.x(), launchPoint.y(), 0);
            }

            ShotDistributionModel model = index.resolve(shotType, tier);
            ShotParameters parameters = shotSampler.sample(shotType, model, random);
            if (ShotKinematics.isServe(shotType)) {
                parameters = parameters.atPace(context.servePace());
            }
            Vector3 target =
                    ShotKinematics.isServe(shotType)
                            ? serveTarget(parameters, courtSign)
                            : new Vector3(
                                    parameters.landingLateralMetres(),
                                    parameters.landingDepthMetres(),
                                    0);
            if (lastShot && !context.lastShotLandsIn()) {
                target = missedTarget(shotType, target, random);
            }
            target = target.scale(sign);

            LaunchSolver.LaunchSolution solution =
                    solve(shotType, parameters, launchPoint, target, profile, engine, scratch);
            if (scratch.size() == 0) {
                simulator.simulateInto(
                        solution.launchState(),
                        profile,
                        engine.integrationStepSeconds(),
                        engine.maxFlightSeconds(),
                        false,
                        scratch);
            }

            int bounceIndex = firstBounceIndex(scratch);
            Vector3 landing =
                    new Vector3(
                            scratch.positionX(bounceIndex),
                            scratch.positionY(bounceIndex),
                            scratch.positionZ(bounceIndex));
            int contactIndex =
                    lastShot
                            ? pointEndIndex(scratch, bounceIndex)
                            : nextContactIndex(
                                    scratch, bounceIndex, RECEIVER_CONTACT_HEIGHT_METRES);
            BallPathBuffer samples = new BallPathBuffer();
            samples.copyPrefix(scratch, contactIndex + 1);

            int last = samples.size() - 1;
            Vector3 nextContact =
                    reachableContact(
                            new Vector3(
                                    samples.positionX(last),
                                    samples.positionY(last),
                                    samples.positionZ(last)));

            PlayerSide receiverSide =
                    hitterSide == PlayerSide.HOME ? PlayerSide.AWAY : PlayerSide.HOME;
            Vector3 receiverStart = receiverSide == PlayerSide.HOME ? homePosition : awayPosition;
            Vector3 receiverEnd =
                    lastShot
                            ? beatenReceiver(receiverStart, landing, receiverSide)
                            : onGround(nextContact);

            double flightSeconds = samples.time(last);
            shots.add(
                    new ShotTrajectory(
                            shotIndex,
                            shotType,
                            hitterSide,
                            parameters.spinType(),
                            samples,
                            launchPoint,
                            landing,
                            nextContact,
                            receiverStart,
                            receiverEnd,
                            apexHeight(samples),
                            solution.launchState().velocity().magnitude(),
                            flightSeconds));

            if (receiverSide == PlayerSide.HOME) {
                homePosition = receiverEnd;
            } else {
                awayPosition = receiverEnd;
            }
            contactPoint = nextContact;
            totalDuration += flightSeconds;
        }

        return new PointTrajectory(sequence, shots, totalDuration);
    }

    private LaunchSolver.LaunchSolution solve(
            ShotType shotType,
            ShotParameters parameters,
            Vector3 launchPoint,
            Vector3 target,
            BounceProfile profile,
            ReplayEngineProperties engine,
            BallPathBuffer scratch) {
        double speed = parameters.speedMetresPerSecond();
        // Too hard a serve cannot clear the net and still drop in; too soft a drive falls short.
        double adjustment = ShotKinematics.isServe(shotType) ? SERVE_SLOWDOWN : DRIVE_SPEEDUP;
        LaunchSolver.LaunchSolution solution = null;
        for (int attempt = 0; attempt < SOLVE_ATTEMPTS; attempt++) {
            solution =
                    launchSolver.solve(
                            launchPoint,
                            speed,
                            parameters.spinRateRadiansPerSecond(),
                            parameters.spinType(),
                            target,
                            profile,
                            ShotKinematics.needsHighArc(shotType),
                            engine.solverMaxIterations(),
                            engine.solverToleranceMetres(),
                            engine.integrationStepSeconds(),
                            engine.maxFlightSeconds(),
                            scratch);
            if (solution.reachedTarget()) {
                break;
            }
            speed *= adjustment;
        }
        return solution;
    }

    private Vector3 serveLaunchPoint(int sign, int courtSign) {
        double behindBaseline = CourtGeometry.HALF_LENGTH_METRES - 0.40;
        return new Vector3(
                sign * courtSign * SERVER_LATERAL_METRES,
                -sign * behindBaseline,
                CourtGeometry.SERVE_CONTACT_HEIGHT_METRES);
    }

    private Vector3 serveTarget(ShotParameters parameters, int courtSign) {
        double lateral =
                Math.max(SERVE_LINE_MARGIN_METRES, Math.abs(parameters.landingLateralMetres()));
        return new Vector3(-courtSign * lateral, parameters.landingDepthMetres(), 0);
    }

    private Vector3 missedTarget(ShotType shotType, Vector3 target, RandomGenerator random) {
        double miss = MIN_MISS_METRES + random.nextDouble() * MISS_SPREAD_METRES;
        if (ShotKinematics.isServe(shotType)) {
            return new Vector3(
                    target.x(), CourtGeometry.SERVICE_LINE_FROM_NET_METRES + miss, 0);
        }
        if (random.nextDouble() < LONG_MISS_PROBABILITY) {
            return new Vector3(target.x(), CourtGeometry.HALF_LENGTH_METRES + miss, 0);
        }
        double wide = CourtGeometry.SINGLES_HALF_WIDTH_METRES + miss;
        return new Vector3(Math.copySign(wide, target.x()), target.y(), 0);
    }

    private Vector3 beatenReceiver(Vector3 start, Vector3 landing, PlayerSide side) {
        double reach = (landing.x() - start.x()) * BEATEN_RECEIVER_REACH;
        double depth = CourtGeometry.HALF_LENGTH_METRES - BASELINE_REST_OFFSET_METRES;
        double restY = side == PlayerSide.HOME ? -depth : depth;
        return new Vector3(start.x() + reach, (start.y() + restY) / 2.0, 0);
    }

    private static Vector3 onGround(Vector3 position) {
        return new Vector3(position.x(), position.y(), 0);
    }

    private int pointEndIndex(BallPathBuffer path, int bounceIndex) {
        double end = path.time(bounceIndex) + POINT_END_SECONDS;
        int index = bounceIndex;
        while (index < path.size() - 1
                && path.time(index) < end
                && Math.abs(path.positionY(index)) < BACK_WALL_METRES) {
            index++;
        }
        return index;
    }

    private int firstBounceIndex(BallPathBuffer path) {
        for (int index = 1; index < path.size(); index++) {
            if (path.positionZ(index) <= 1.0e-6 && path.positionZ(index - 1) > 1.0e-6) {
                return index;
            }
        }
        return path.size() - 1;
    }

    private int nextContactIndex(BallPathBuffer path, int bounceIndex, double contactHeight) {
        if (bounceIndex >= path.size() - 1) {
            return path.size() - 1;
        }
        int best = -1;
        double bestGap = Double.POSITIVE_INFINITY;
        for (int index = bounceIndex + 1; index < path.size(); index++) {
            double depth = Math.abs(path.positionY(index));
            if (path.vz(index) < 0.0 && path.positionZ(index) <= contactHeight) {
                return index;
            }
            double gap = Math.abs(path.positionZ(index) - contactHeight);
            if (depth >= EARLIEST_RISING_CONTACT_METRES && gap < bestGap) {
                best = index;
                bestGap = gap;
            }
            if (depth >= DEEPEST_CONTACT_METRES) {
                return best;
            }
        }
        return best >= 0 ? best : path.size() - 1;
    }

    private double apexHeight(BallPathBuffer samples) {
        double apex = 0.0;
        for (int index = 0; index < samples.size(); index++) {
            apex = Math.max(apex, samples.positionZ(index));
        }
        return apex;
    }

    private Vector3 reachableContact(Vector3 position) {
        double depthBound = CourtGeometry.HALF_LENGTH_METRES + 1.5;
        double widthBound = CourtGeometry.DOUBLES_HALF_WIDTH_METRES + 1.0;
        double clampedX = Math.max(-widthBound, Math.min(widthBound, position.x()));
        double clampedY = Math.max(-depthBound, Math.min(depthBound, position.y()));
        double clampedZ =
                Math.max(LOWEST_CONTACT_METRES, Math.min(HIGHEST_CONTACT_METRES, position.z()));
        return new Vector3(clampedX, clampedY, clampedZ);
    }
}
