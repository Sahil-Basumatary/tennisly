package dev.sahilbasumatary.matchservice.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.Arrays;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;

class IngestScheduleTest {

    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);

    @SuppressWarnings("unchecked")
    private final ValueOperations<String, String> values = mock(ValueOperations.class);

    @ParameterizedTest
    @EnumSource(IngestPlan.class)
    void staysInsideTheDailyLimit(IngestPlan plan) {
        double calls = Arrays.stream(IngestBoard.values()).mapToDouble(plan::callsPerDay).sum();
        assertThat(calls).isLessThan(plan.dailyLimit() * 0.95);
    }

    @Test
    void freePlanStaysInsideTheMonthlyResultsLimit() {
        assertThat(IngestPlan.FREE.callsPerDay(IngestBoard.COMPLETED) * 31).isLessThan(20);
    }

    @Test
    void restartDoesNotPollAgainBeforeTheSlotEnds() {
        when(redis.opsForValue()).thenReturn(values);
        when(values.setIfAbsent(anyString(), anyString(), any(Duration.class)))
                .thenReturn(true, false);

        assertThat(new IngestSchedule(redis, IngestPlan.FREE).claim(IngestBoard.LIVE)).isTrue();
        assertThat(new IngestSchedule(redis, IngestPlan.FREE).claim(IngestBoard.LIVE)).isFalse();
    }

    @Test
    void keepsLiveScoresGoingWithoutRedisButSavesResultsReads() {
        when(redis.opsForValue()).thenThrow(new RedisConnectionFailureException("down"));
        IngestSchedule schedule = new IngestSchedule(redis, IngestPlan.FREE);

        assertThat(schedule.claim(IngestBoard.LIVE)).isTrue();
        assertThat(schedule.claim(IngestBoard.LIVE)).isFalse();
        assertThat(schedule.claim(IngestBoard.COMPLETED)).isFalse();
    }

    @Test
    void retriesAFailedResultsReadWithinHours() {
        new IngestSchedule(redis, IngestPlan.FREE).retrySooner(IngestBoard.COMPLETED);

        verify(redis).expire(anyString(), eq(Duration.ofHours(6)));
    }
}
