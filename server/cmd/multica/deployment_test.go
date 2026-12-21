package main

import (
	"strings"
	"testing"

	"github.com/spf13/cobra"
)

func TestIndependentDeploymentRejectsCloudSetupBeforeWritingAProfile(t *testing.T) {
	t.Setenv("MULTICA_DEPLOYMENT_MODE", "independent")
	err := runSetupCloud(&cobra.Command{}, nil)
	if err == nil || !strings.Contains(err.Error(), "setup self-host") {
		t.Fatalf("expected own-service setup instruction, got %v", err)
	}
}
