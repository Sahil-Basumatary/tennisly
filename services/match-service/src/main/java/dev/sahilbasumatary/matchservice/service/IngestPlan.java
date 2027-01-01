package dev.sahilbasumatary.matchservice.service;

import java.time.Duration;

/** Polling pace for each Live Tennis plan, so a day of polling stays inside its call limit. */
public enum IngestPlan {
    // Free also allows only 20 results reads a month, so results come every two days and
    // point-by-point reads are off.
    FREE(100, Duration.ofMinutes(20), Duration.ofHours(4), Duration.ofHours(48), 0, 0),
    BASIC(1_000, Duration.ofMinutes(3), Duration.ofHours(1), Duration.ofMinutes(30), 0, 6),
    PRO(10_000, Duration.ofMinutes(1), Duration.ofMinutes(15), Duration.ofMinutes(10), 4, 10);

    private final int dailyLimit;
    private final Duration liveEvery;
    private final Duration upcomingEvery;
    private final Duration completedEvery;
    private final int liveTapes;
    private final int completedTapes;

    IngestPlan(
            int dailyLimit,
            Duration liveEvery,
            Duration upcomingEvery,
            Duration completedEvery,
            int liveTapes,
            int completedTapes) {
        this.dailyLimit = dailyLimit;
        this.liveEvery = liveEvery;
        this.upcomingEvery = upcomingEvery;
        this.completedEvery = completedEvery;
        this.liveTapes = liveTapes;
        this.completedTapes = completedTapes;
    }

    public int dailyLimit() {
        return dailyLimit;
    }

    public Duration every(IngestBoard board) {
        return switch (board) {
            case LIVE -> liveEvery;
            case UPCOMING -> upcomingEvery;
            case COMPLETED -> completedEvery;
        };
    }

    public int tapes(IngestBoard board) {
        return switch (board) {
            case LIVE -> liveTapes;
            case UPCOMING -> 0;
            case COMPLETED -> completedTapes;
        };
    }

    public double callsPerDay(IngestBoard board) {
        return (double) Duration.ofDays(1).toSeconds() / every(board).toSeconds() * (1 + tapes(board));
    }
}
