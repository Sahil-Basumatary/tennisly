package dev.sahilbasumatary.replayservice.domain;

import java.util.List;
import java.util.Map;

/** Which half of the baseline the server stands in; it alternates every point of a game. */
public enum ServeCourt {
    DEUCE,
    ADVANTAGE;

    private static final Map<String, Integer> POINTS_WON =
            Map.of("0", 0, "15", 1, "30", 2, "40", 3, "AD", 4);

    /** Court for the point that follows this score; ledger snapshots are taken after a point. */
    public static ServeCourt after(Map<String, Object> snapshot) {
        if (snapshot == null
                || !(snapshot.get("points") instanceof List<?> points)
                || points.size() < 2) {
            return DEUCE;
        }
        boolean tiebreak = Boolean.TRUE.equals(snapshot.get("tiebreak"));
        int played = pointsWon(points.get(0), tiebreak) + pointsWon(points.get(1), tiebreak);
        return played % 2 == 0 ? DEUCE : ADVANTAGE;
    }

    /** Side of the centre mark in the server's own frame, where positive is their right. */
    public int lateralSign() {
        return this == DEUCE ? 1 : -1;
    }

    private static int pointsWon(Object label, boolean tiebreak) {
        String text = String.valueOf(label);
        if (!tiebreak) {
            return POINTS_WON.getOrDefault(text, 0);
        }
        try {
            return Integer.parseInt(text);
        } catch (NumberFormatException ex) {
            return 0;
        }
    }
}
