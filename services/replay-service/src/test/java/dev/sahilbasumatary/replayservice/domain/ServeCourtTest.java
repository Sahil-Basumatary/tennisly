package dev.sahilbasumatary.replayservice.domain;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ServeCourtTest {

    @Test
    void gamesStartInTheDeuceCourtAndAlternate() {
        assertEquals(ServeCourt.DEUCE, ServeCourt.after(null));
        assertEquals(ServeCourt.DEUCE, after(false, "0", "0"));
        assertEquals(ServeCourt.ADVANTAGE, after(false, "0", "15"));
        assertEquals(ServeCourt.DEUCE, after(false, "40", "40"));
        assertEquals(ServeCourt.ADVANTAGE, after(false, "40", "AD"));
    }

    @Test
    void tiebreaksCountEveryPoint() {
        assertEquals(ServeCourt.ADVANTAGE, after(true, "3", "2"));
        assertEquals(ServeCourt.DEUCE, after(true, "15", "13"));
    }

    private static ServeCourt after(boolean tiebreak, String home, String away) {
        return ServeCourt.after(Map.of("points", List.of(home, away), "tiebreak", tiebreak));
    }
}
