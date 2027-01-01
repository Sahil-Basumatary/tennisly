package dev.sahilbasumatary.matchservice.service;

import java.time.Duration;
import java.time.Instant;
import java.util.EnumMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

/**
 * Decides when each board is due. The next slot lives in Redis because a service that restarts
 * often would otherwise poll on every start and use up the day's calls.
 */
@Component
public class IngestSchedule {

    private static final Logger log = LoggerFactory.getLogger(IngestSchedule.class);
    private static final String KEY_PREFIX = "match-ingest:next:";
    private static final Duration MIN_RETRY = Duration.ofMinutes(30);

    private final StringRedisTemplate redisTemplate;
    private final IngestPlan plan;
    private final Map<IngestBoard, Instant> localNext = new EnumMap<>(IngestBoard.class);

    public IngestSchedule(
            StringRedisTemplate redisTemplate,
            @Value("${tennisly.ingest.plan:free}") IngestPlan plan) {
        this.redisTemplate = redisTemplate;
        this.plan = plan;
    }

    public IngestPlan plan() {
        return plan;
    }

    public synchronized boolean claim(IngestBoard board) {
        Instant now = Instant.now();
        if (now.isBefore(localNext.getOrDefault(board, Instant.MIN))) {
            return false;
        }
        Duration every = plan.every(board);
        try {
            boolean claimed =
                    Boolean.TRUE.equals(
                            redisTemplate.opsForValue().setIfAbsent(key(board), now.toString(), every));
            if (claimed) {
                localNext.put(board, now.plus(every));
            }
            return claimed;
        } catch (RuntimeException ex) {
            log.warn("Ingest schedule unavailable board={}: {}", board, ex.getMessage());
            localNext.put(board, now.plus(every));
            // Without Redis we can't tell how recently results were read, and those reads are scarce.
            return board != IngestBoard.COMPLETED;
        }
    }

    /** An empty board usually means the read failed, so waiting a full slot could cost days. */
    public synchronized void retrySooner(IngestBoard board) {
        Duration every = plan.every(board);
        Duration retry = every.dividedBy(8);
        if (retry.compareTo(MIN_RETRY) < 0) {
            retry = MIN_RETRY;
        }
        if (retry.compareTo(every) >= 0) {
            return;
        }
        localNext.put(board, Instant.now().plus(retry));
        try {
            redisTemplate.expire(key(board), retry);
        } catch (RuntimeException ex) {
            log.warn("Ingest retry not stored board={}: {}", board, ex.getMessage());
        }
    }

    private static String key(IngestBoard board) {
        return KEY_PREFIX + board.status();
    }
}
