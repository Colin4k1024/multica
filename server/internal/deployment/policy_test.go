package deployment

import (
	"context"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
)

type recorder struct{ calls int }

func (r *recorder) RoundTrip(req *http.Request) (*http.Response, error) {
	r.calls++
	return &http.Response{StatusCode: http.StatusFound, Header: http.Header{"Location": {"https://api.multica.ai/api/me"}}, Body: io.NopCloser(strings.NewReader("")), Request: req}, nil
}
func independent(t *testing.T) {
	t.Helper()
	t.Setenv("MULTICA_DEPLOYMENT_MODE", "independent")
	before := config
	config = configuration{Independent: true, Name: "Example", Services: map[string]string{}, Features: map[string]bool{}, Links: map[string]string{}}
	t.Cleanup(func() { config = before })
}
func TestServicePolicyRejectsOfficialAndUnconfiguredDestinations(t *testing.T) {
	independent(t)
	for _, target := range []string{"https://api.multica.ai", "wss://api.multica.ai/ws", "https://multica.ai./login", "https://raw.githubusercontent.com/multica-ai/multica/main/a", "https://unconfigured.example"} {
		if AllowsURL(target) {
			t.Errorf("unexpectedly allowed %s", target)
		}
	}
	if !AllowsURL("https://api.example.test/api/me", "https://api.example.test") {
		t.Fatal("own service was blocked")
	}
	if AllowsURL("https://api.multica.ai", "https://api.multica.ai") {
		t.Fatal("an explicit origin bypassed the upstream restriction")
	}
}
func TestTransportBlocksRedirectBeforeUpstreamRequest(t *testing.T) {
	independent(t)
	record := &recorder{}
	client := &http.Client{Transport: WrapTransport(record, "https://api.example.test")}
	if _, err := client.Get("https://api.example.test/login"); err == nil {
		t.Fatal("expected redirect rejection")
	}
	if record.calls != 1 {
		t.Fatalf("upstream request reached the underlying transport: calls=%d", record.calls)
	}
}
func TestUnconfiguredFeaturesStayDisabled(t *testing.T) {
	independent(t)
	if Enabled("googleLogin") || Enabled("telemetry") || Enabled("updates") {
		t.Fatal("optional services unexpectedly enabled")
	}
	t.Setenv("MULTICA_CLOUD_URL", "https://cloud.example.test")
	if Service("cloudUrl", "MULTICA_CLOUD_URL") != "" {
		t.Fatal("disabled Cloud service was enabled by an inherited environment")
	}
	t.Setenv("MULTICA_DEPLOYMENT_MODE", "upstream")
	if !Enabled("googleLogin") {
		t.Fatal("upstream mode behavior changed")
	}
}

func TestClonedStandardTransportCannotDialUnconfiguredServices(t *testing.T) {
	independent(t)
	originalTransport := http.DefaultTransport
	originalClientTransport := http.DefaultClient.Transport
	t.Cleanup(func() {
		http.DefaultTransport = originalTransport
		http.DefaultClient.Transport = originalClientTransport
	})
	base := originalTransport.(*http.Transport).Clone()
	called := false
	base.DialContext = func(_ context.Context, _, _ string) (net.Conn, error) {
		called = true
		return nil, fmt.Errorf("test dial")
	}
	http.DefaultTransport = base
	InstallEgressPolicy()
	client := &http.Client{Transport: http.DefaultTransport.(*http.Transport).Clone()}
	_, err := client.Get("https://api.multica.ai/api/me")
	if err == nil || called {
		t.Fatal("official service reached the underlying dialer")
	}
	config.Services["apiUrl"] = "https://api.example.test"
	_, _ = client.Get("https://api.example.test/api/me")
	if !called {
		t.Fatal("configured own service never reached the dialer")
	}
}
