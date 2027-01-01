package dev.sahilbasumatary.matchservice.service;

import dev.sahilbasumatary.common.event.MatchEvent;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.ResolvedPlayerDto;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.ScoreSnapshot;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.UpstreamMatchDto;
import dev.sahilbasumatary.matchservice.client.TennisDataMatchClient.UpstreamPointDto;
import dev.sahilbasumatary.matchservice.dto.response.MatchResponse;
import dev.sahilbasumatary.matchservice.entity.Match;
import dev.sahilbasumatary.matchservice.entity.MatchEventType;
import dev.sahilbasumatary.matchservice.entity.MatchPlayer;
import dev.sahilbasumatary.matchservice.entity.MatchPoint;
import dev.sahilbasumatary.matchservice.entity.MatchStatus;
import dev.sahilbasumatary.matchservice.entity.PlayerSide;
import dev.sahilbasumatary.matchservice.entity.PointOutcome;
import dev.sahilbasumatary.matchservice.entity.Surface;
import dev.sahilbasumatary.matchservice.repository.MatchPointRepository;
import dev.sahilbasumatary.matchservice.repository.MatchRepository;
import java.time.Instant;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Service
@ConditionalOnProperty(name = "tennisly.ingest.enabled", havingValue = "true", matchIfMissing = true)
public class MatchIngestionService {

    private static final Logger log = LoggerFactory.getLogger(MatchIngestionService.class);
    private static final List<String> TOUR_PRIORITY = List.of("atp", "wta", "challenger", "itf");

    private final TennisDataMatchClient matchClient;
    private final MatchRepository matchRepository;
    private final MatchPointRepository pointRepository;
    private final MatchEventLogService eventLogService;
    private final MatchEventDispatch eventDispatch;
    private final IngestSchedule schedule;
    private final TransactionTemplate transactions;
    private final int pageSize;

    public MatchIngestionService(
            TennisDataMatchClient matchClient,
            MatchRepository matchRepository,
            MatchPointRepository pointRepository,
            MatchEventLogService eventLogService,
            MatchEventDispatch eventDispatch,
            IngestSchedule schedule,
            PlatformTransactionManager transactionManager,
            @Value("${tennisly.ingest.page-size:200}") int pageSize) {
        this.matchClient = matchClient;
        this.matchRepository = matchRepository;
        this.pointRepository = pointRepository;
        this.eventLogService = eventLogService;
        this.eventDispatch = eventDispatch;
        this.schedule = schedule;
        this.transactions = new TransactionTemplate(transactionManager);
        this.pageSize = Math.max(1, Math.min(pageSize, 200));
    }

    @Scheduled(fixedDelayString = "${tennisly.ingest.tick-ms:5000}")
    public void ingestDueBoards() {
        for (IngestBoard board : IngestBoard.values()) {
            if (schedule.claim(board)) {
                ingestBoard(board);
            }
        }
    }

    public int ingestBoard(IngestBoard board) {
        List<UpstreamMatchDto> upstream =
                matchClient.listMatches(board.status(), pageSize, 0).stream()
                        .filter(dto -> !dto.doubles())
                        .sorted(Comparator.comparingInt(MatchIngestionService::tourRank))
                        .toList();
        if (upstream.isEmpty() && board == IngestBoard.COMPLETED) {
            schedule.retrySooner(board);
        }
        int tapesLeft = schedule.plan().tapes(board);
        int upserted = 0;
        for (UpstreamMatchDto dto : upstream) {
            try {
                List<UpstreamPointDto> tape = List.of();
                if (tapesLeft > 0 && needsTape(dto, board)) {
                    tapesLeft -= 1;
                    tape = matchClient.listPoints(dto.providerMatchId());
                }
                upsertMatch(dto, tape);
                upserted += 1;
            } catch (RuntimeException ex) {
                log.warn(
                        "Skipping upstream match {} ({}): {}",
                        dto.externalId(),
                        dto.providerMatchId(),
                        ex.getMessage());
            }
        }
        log.info("Ingested board={} upserted={}", board, upserted);
        return upserted;
    }

    private boolean needsTape(UpstreamMatchDto dto, IngestBoard board) {
        if (board == IngestBoard.LIVE) {
            return true;
        }
        return matchRepository
                .findByExternalId(dto.externalId())
                .map(match -> match.getStatus() != MatchStatus.COMPLETED || match.getPointCount() == 0)
                .orElse(true);
    }

    private static int tourRank(UpstreamMatchDto dto) {
        int rank = dto.tour() == null ? -1 : TOUR_PRIORITY.indexOf(dto.tour());
        return rank < 0 ? TOUR_PRIORITY.size() : rank;
    }

    // The reads above stay outside the transaction so a slow feed can't hold a database connection.
    void upsertMatch(UpstreamMatchDto dto, List<UpstreamPointDto> tape) {
        ResolvedPlayerDto home = resolve(dto.home(), "Home");
        ResolvedPlayerDto away = resolve(dto.away(), "Away");
        transactions.executeWithoutResult(status -> store(dto, tape, home, away));
    }

    private ResolvedPlayerDto resolve(TennisDataMatchClient.PlayerSide side, String fallback) {
        return matchClient
                .resolvePlayer(
                        side == null ? null : side.providerPlayerId(),
                        side == null ? null : side.firstName(),
                        side == null ? null : side.lastName(),
                        side == null ? fallback : side.displayName(),
                        null)
                .orElseThrow(() -> new IllegalStateException("Unable to resolve both players"));
    }

    private void store(
            UpstreamMatchDto dto,
            List<UpstreamPointDto> tape,
            ResolvedPlayerDto home,
            ResolvedPlayerDto away) {
        final MatchStatus nextStatus = mapStatus(dto.status());
        Match match =
                matchRepository
                        .findByExternalId(dto.externalId())
                        .orElseGet(Match::new);
        // Both must be captured before the setters below mutate the entity.
        final boolean created = match.getId() == null;
        final MatchStatus previousStatus = match.getStatus();

        match.setExternalId(dto.externalId());
        match.setSurface(mapSurface(dto.surface()));
        match.setBestOfSets(mapBestOf(dto.format()));
        match.setScheduledAt(dto.scheduledAt());
        String knownTour = dto.tour();
        if ((knownTour == null || knownTour.isBlank())
                && match.getMetadata().get("tour") instanceof String storedTour) {
            knownTour = storedTour;
        }
        match.setMetadata(buildMetadata(dto, home, away, knownTour));
        applyStatusTimestamps(match, nextStatus);
        match.setStatus(nextStatus);

        if (created) {
            match.addPlayer(toPlayer(home, PlayerSide.HOME));
            match.addPlayer(toPlayer(away, PlayerSide.AWAY));
        } else {
            for (MatchPlayer player : match.getPlayers()) {
                if (player.getSide() == PlayerSide.HOME) {
                    player.setPlayerId(home.id());
                    player.setDisplayName(displayName(home));
                } else if (player.getSide() == PlayerSide.AWAY) {
                    player.setPlayerId(away.id());
                    player.setDisplayName(displayName(away));
                }
            }
        }

        if (dto.score() != null) {
            match.setCurrentScore(toCurrentScore(dto.score(), home.id(), away.id()));
        } else if (created) {
            match.setCurrentScore(emptyScore(home.id(), away.id()));
        }

        if (!tape.isEmpty()) {
            replacePoints(match, tape, home.id(), away.id());
        }
        // The site stops showing a match as live once it goes quiet, so a rain delay with no score
        // change still has to count as an update.
        match.setUpdatedAt(Instant.now());

        Match saved =
                created ? matchRepository.saveAndFlush(match) : matchRepository.save(match);
        if (created) {
            long sequence =
                    eventLogService.append(
                            saved, MatchEventType.CREATED, Map.of("status", nextStatus));
            publish(saved, MatchEvent.created(saved.getId(), nextStatus.name()), sequence);
        } else if (previousStatus != nextStatus) {
            long sequence =
                    eventLogService.append(
                            saved, MatchEventType.STATUS_CHANGED, Map.of("status", nextStatus));
            publish(saved, MatchEvent.statusChanged(saved.getId(), nextStatus.name()), sequence);
        } else {
            long sequence =
                    eventLogService.append(
                            saved, MatchEventType.UPDATED, Map.of("status", nextStatus));
            publish(saved, MatchEvent.updated(saved.getId(), nextStatus.name()), sequence);
        }
    }

    private void replacePoints(
            Match match, List<UpstreamPointDto> tape, UUID homeId, UUID awayId) {
        match.getPoints().clear();
        match.setPointCount(0);
        if (match.getId() != null) {
            // Hibernate inserts before it deletes, which would clash on the point sequence.
            pointRepository.flush();
        }
        MatchPoint last = null;
        for (UpstreamPointDto row : tape) {
            MatchPoint point = new MatchPoint();
            point.setSequenceNumber(row.sequenceNumber());
            point.setServerId(row.serverSide() == 2 ? awayId : homeId);
            point.setWinnerId(row.winnerSide() == 2 ? awayId : homeId);
            point.setOutcome(mapOutcome(row.outcome()));
            point.setRallyLength(row.rallyLength());
            point.setScoreSnapshot(
                    row.scoreSnapshot() == null ? Map.of() : new HashMap<>(row.scoreSnapshot()));
            point.setShotSummary(Map.of("source", "livetennis-tape"));
            match.addPoint(point);
            last = point;
        }
        if (last != null) {
            match.setCurrentScore(new HashMap<>(last.getScoreSnapshot()));
        }
    }

    private void publish(Match match, MatchEvent event, long sequence) {
        event.setSequence(sequence);
        eventDispatch.publish(match.getId(), event, MatchResponse.from(match));
    }

    private static MatchPlayer toPlayer(ResolvedPlayerDto player, PlayerSide side) {
        MatchPlayer row = new MatchPlayer();
        row.setPlayerId(player.id());
        row.setDisplayName(displayName(player));
        row.setSide(side);
        return row;
    }

    private static String displayName(ResolvedPlayerDto player) {
        String first = nullToEmpty(player.firstName());
        String last = nullToEmpty(player.lastName());
        boolean skipFirst = first.isBlank() || first.equalsIgnoreCase("Unknown");
        boolean skipLast = last.isBlank() || last.equalsIgnoreCase("Unknown");
        if (skipFirst && skipLast) {
            return "TBD";
        }
        if (skipFirst) {
            return last;
        }
        if (skipLast) {
            return first;
        }
        return (first + " " + last).trim();
    }

    private static Map<String, Object> buildMetadata(
            UpstreamMatchDto dto,
            ResolvedPlayerDto home,
            ResolvedPlayerDto away,
            String sourceTour) {
        Map<String, Object> metadata = new HashMap<>();
        metadata.put("tournamentName", dto.tournamentName());
        metadata.put("round", dto.round());
        metadata.put("indoor", dto.indoor());
        metadata.put("provider", "livetennis");
        metadata.put("providerMatchId", dto.providerMatchId());
        if (sourceTour != null && !sourceTour.isBlank()) {
            metadata.put("tour", sourceTour);
        }
        metadata.put("homeExternalId", home.externalId());
        metadata.put("awayExternalId", away.externalId());
        metadata.put("homeNationality", home.nationality());
        metadata.put("awayNationality", away.nationality());
        metadata.put("replayReady", dto.status() != null && dto.status().equalsIgnoreCase("completed"));
        return metadata;
    }

    private static Map<String, Object> toCurrentScore(
            ScoreSnapshot snapshot, UUID homeId, UUID awayId) {
        List<List<Integer>> games =
                snapshot.games() == null ? List.of() : snapshot.games();
        // The feed groups games by player, so [[7, 2, 3], [6, 6, 6]] is 7-6 2-6 3-6.
        List<Integer> home = gamesFor(games, 0);
        List<Integer> away = gamesFor(games, 1);
        List<String> points =
                snapshot.points() == null || snapshot.points().size() < 2
                        ? List.of("0", "0")
                        : snapshot.points();
        Map<String, Object> game = new HashMap<>();
        if (!home.isEmpty() && !away.isEmpty()) {
            game.put("homeGames", home.get(home.size() - 1));
            game.put("awayGames", away.get(away.size() - 1));
        }
        game.put("HOME", points.get(0));
        game.put("AWAY", points.get(1));
        Map<String, Object> score = new HashMap<>();
        score.put("sets", List.of(Map.of("HOME", home, "AWAY", away)));
        score.put("games", games);
        score.put("points", points);
        score.put("game", game);
        score.put("server", snapshot.serverSide());
        score.put("tiebreak", Boolean.TRUE.equals(snapshot.tiebreak()));
        score.put(
                "serverId",
                snapshot.serverSide() != null && snapshot.serverSide() == 2
                        ? awayId.toString()
                        : homeId.toString());
        score.put("players", List.of(homeId.toString(), awayId.toString()));
        return score;
    }

    private static List<Integer> gamesFor(List<List<Integer>> games, int side) {
        if (games.size() <= side || games.get(side) == null) {
            return List.of();
        }
        return games.get(side);
    }

    private static Map<String, Object> emptyScore(UUID homeId, UUID awayId) {
        Map<String, Object> score = new HashMap<>();
        score.put("sets", List.of());
        score.put("games", List.of());
        score.put("points", List.of("0", "0"));
        score.put("serverId", homeId.toString());
        score.put("players", List.of(homeId.toString(), awayId.toString()));
        return score;
    }

    private static void applyStatusTimestamps(Match match, MatchStatus next) {
        Instant now = Instant.now();
        if (next == MatchStatus.IN_PROGRESS && match.getStartedAt() == null) {
            match.setStartedAt(now);
        }
        if (next == MatchStatus.COMPLETED || next == MatchStatus.CANCELLED) {
            if (match.getStartedAt() == null) {
                match.setStartedAt(now);
            }
            match.setEndedAt(now);
        }
    }

    private static MatchStatus mapStatus(String raw) {
        if (raw == null) {
            return MatchStatus.SCHEDULED;
        }
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "live", "in_progress", "inprogress" -> MatchStatus.IN_PROGRESS;
            case "completed", "finished", "final" -> MatchStatus.COMPLETED;
            case "cancelled", "canceled", "retired", "walkover" -> MatchStatus.CANCELLED;
            case "suspended" -> MatchStatus.SUSPENDED;
            default -> MatchStatus.SCHEDULED;
        };
    }

    private static Surface mapSurface(String raw) {
        if (raw == null) {
            return Surface.HARD;
        }
        return switch (raw.trim().toUpperCase(Locale.ROOT)) {
            case "CLAY" -> Surface.CLAY;
            case "GRASS" -> Surface.GRASS;
            default -> Surface.HARD;
        };
    }

    private static int mapBestOf(String format) {
        if (format != null && format.toUpperCase(Locale.ROOT).contains("BO5")) {
            return 5;
        }
        return 3;
    }

    private static PointOutcome mapOutcome(String raw) {
        if (raw == null || raw.isBlank()) {
            return PointOutcome.UNKNOWN;
        }
        try {
            return PointOutcome.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            return PointOutcome.UNKNOWN;
        }
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value;
    }
}
