package dev.sahilbasumatary.matchservice.service;

import java.util.Locale;

public enum IngestBoard {
    LIVE,
    UPCOMING,
    COMPLETED;

    public String status() {
        return name().toLowerCase(Locale.ROOT);
    }
}
