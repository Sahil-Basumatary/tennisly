package dev.sahilbasumatary.tennisdataservice.livetennis;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.anything;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.client.MockServerRestTemplateCustomizer;
import org.springframework.boot.web.client.RestTemplateBuilder;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.web.client.HttpClientErrorException;

class LiveTennisClientTest {

    private final MockServerRestTemplateCustomizer server = new MockServerRestTemplateCustomizer();
    private final LiveTennisClient client =
            new LiveTennisClient(
                    new RestTemplateBuilder(server),
                    "https://feed.test",
                    "key",
                    3,
                    30,
                    5,
                    Duration.ofMinutes(2));

    @Test
    void stopsCallingOnceTheDailyLimitIsReached() {
        server.getServer()
                .expect(ExpectedCount.once(), anything())
                .andRespond(
                        withStatus(HttpStatus.TOO_MANY_REQUESTS)
                                .contentType(MediaType.APPLICATION_JSON)
                                .body(
                                        """
                                        {"error":"rate_limited","scope":"day","resets_at":"2999-01-01T22:00:00Z"}
                                        """));

        assertThatThrownBy(() -> client.listMatches("live", null, 200, 0))
                .isInstanceOf(HttpClientErrorException.TooManyRequests.class);
        assertThatThrownBy(() -> client.listMatches("live", null, 200, 0))
                .hasMessageContaining("2999-01-01T22:00:00Z");
        server.getServer().verify();
    }

    @Test
    void keepsTheTourOfEachMatch() {
        server.getServer()
                .expect(anything())
                .andRespond(
                        withSuccess(
                                "{\"data\":[{\"id\":7,\"tour\":\"wta\",\"status\":\"live\"}]}",
                                MediaType.APPLICATION_JSON));

        assertThat(client.listMatches("live", null, 200, 0))
                .singleElement()
                .satisfies(match -> assertThat(match.tour()).isEqualTo("wta"));
    }
}
