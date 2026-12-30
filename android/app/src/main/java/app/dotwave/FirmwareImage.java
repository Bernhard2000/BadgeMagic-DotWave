package app.dotwave;

/** Metadata generated into both app and instrumentation BuildConfig from firmware/catalog.json. */
public record FirmwareImage(String version, String id, String sha256, int bytes) {}
