package dev.sahilbasumatary.replayservice.trajectory;

import dev.sahilbasumatary.replayservice.domain.ServeCourt;

/** Facts from the ledger that the simulated rally must agree with. */
public record PointContext(ServeCourt serveCourt, boolean lastShotLandsIn) {}
