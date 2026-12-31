package dev.sahilbasumatary.replayservice.trajectory;

import dev.sahilbasumatary.replayservice.domain.ServeCourt;

/**
 * Facts from the ledger that the simulated rally must agree with. Serve pace multiplies the sampled
 * serve speed.
 */
public record PointContext(ServeCourt serveCourt, boolean lastShotLandsIn, double servePace) {}
