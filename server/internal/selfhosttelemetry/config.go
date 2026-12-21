package selfhosttelemetry

import (
	"github.com/multica-ai/multica/server/internal/deployment"
	"log/slog"
	"strings"
)

// Config is read once during API server startup. Independent deployments
// require both an explicit telemetry feature switch and an own collector URL.
type Config struct {
	Enabled bool
}

// ConfigFromDoNotTrack implements the industry-standard opt-out switch used by
// the self-hosted server. Only 1 and true (case-insensitive), after trimming,
// disable telemetry; every other value preserves the default-on behavior.
func ConfigFromDoNotTrack(raw string) Config {
	if deployment.Independent() && (!deployment.Enabled("telemetry") || deployment.Service("telemetryUrl", "MULTICA_TELEMETRY_URL") == "") {
		return Config{Enabled: false}
	}
	raw = strings.TrimSpace(raw)
	disabled := raw == "1" || strings.EqualFold(raw, "true")
	return Config{Enabled: !disabled}
}

// LogStartupStatus makes the default-on behavior observable without logging
// the raw environment value or any telemetry data.
func LogStartupStatus(logger *slog.Logger, config Config) {
	if config.Enabled {
		logger.Info("self-host telemetry enabled")
		return
	}
	logger.Info("self-host telemetry disabled via DO_NOT_TRACK")
}
