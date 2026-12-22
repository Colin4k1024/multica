// Package deployment owns the public service policy compiled from brand.config.json.
package deployment

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

type configuration struct {
	Name     string `json:"name"`
	Identity struct {
		URLScheme string `json:"urlScheme"`
	} `json:"identity"`
	Independent bool              `json:"independent"`
	Services    map[string]string `json:"services"`
	Features    map[string]bool   `json:"features"`
	Links       map[string]string `json:"links"`
}

var config = func() configuration {
	data, err := base64.StdEncoding.DecodeString(buildConfigBase64)
	if err != nil {
		panic(err)
	}
	var value configuration
	if err := json.Unmarshal(data, &value); err != nil {
		panic(err)
	}
	return value
}()

func Independent() bool {
	switch os.Getenv("MULTICA_DEPLOYMENT_MODE") {
	case "independent":
		return true
	case "upstream":
		return false
	}
	return config.Independent
}
func Name() string                { return config.Name }
func Enabled(feature string) bool { return !Independent() || config.Features[feature] }

// Link returns the deployment's configured link for key, or "" when the
// deployment sets none. Callers must treat "" as "omit the link" instead of
// substituting an upstream default: a self-hosted install has no Multica docs.
func Link(key string) string { return config.Links[key] }
func IsOfficial(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	if host == "multica.ai" || strings.HasSuffix(host, ".multica.ai") || host == "copilothub.ai" || strings.HasSuffix(host, ".copilothub.ai") {
		return true
	}
	switch host {
	case "github.com", "api.github.com", "raw.githubusercontent.com", "ghcr.io":
		for _, part := range strings.Split(strings.ToLower(u.Path), "/") {
			if part == "multica-ai" {
				return true
			}
		}
	}
	return false
}
func Service(key, env string) string {
	if Independent() && key == "cloudUrl" && !Enabled("cloud") {
		return ""
	}
	value := strings.TrimRight(strings.TrimSpace(os.Getenv(env)), "/")
	if value == "" {
		value = config.Services[key]
	}
	if value == "" {
		return ""
	}
	u, err := url.Parse(value)
	if err != nil || u.Host == "" || (u.Scheme != "https" && u.Scheme != "http" && u.Scheme != "wss" && u.Scheme != "ws") || u.User != nil || (Independent() && IsOfficial(value)) {
		return ""
	}
	return value
}

var registeredOrigins sync.Map

func AllowsURL(raw string, extra ...string) bool {
	if !Independent() {
		return true
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || IsOfficial(raw) {
		return false
	}
	switch u.Scheme {
	case "http", "https", "ws", "wss":
	default:
		return false
	}
	switch u.Hostname() {
	case "localhost", "127.0.0.1", "::1":
		return true
	}
	origins := append([]string{}, extra...)
	registeredOrigins.Range(func(key, value any) bool { origins = append(origins, key.(string)); return true })
	for _, value := range config.Services {
		origins = append(origins, value)
	}
	for _, value := range config.Links {
		origins = append(origins, value)
	}
	// Explicit operator URL settings also cover public storage and model endpoints.
	for _, entry := range os.Environ() {
		key, value, _ := strings.Cut(entry, "=")
		if strings.HasSuffix(key, "_URL") || strings.HasSuffix(key, "_ENDPOINT") {
			origins = append(origins, value)
		}
	}
	if Enabled("googleLogin") {
		origins = append(origins, "https://oauth2.googleapis.com", "https://www.googleapis.com", "https://openidconnect.googleapis.com", "https://accounts.google.com")
	}
	for _, value := range origins {
		origin, err := url.Parse(value)
		if err == nil && origin.Scheme == u.Scheme && strings.EqualFold(origin.Host, u.Host) {
			return true
		}
	}
	return false
}

type transport struct {
	base    http.RoundTripper
	origins []string
}

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) {
	if !AllowsURL(r.URL.String(), t.origins...) {
		return nil, fmt.Errorf("service destination is not configured for this independent deployment")
	}
	return t.base.RoundTrip(r)
}
func WrapTransport(base http.RoundTripper, origins ...string) http.RoundTripper {
	if !Independent() {
		return base
	}
	if base == nil {
		base = http.DefaultTransport
	}
	for _, origin := range origins {
		if origin != "" && !IsOfficial(origin) {
			registeredOrigins.Store(origin, true)
		}
	}
	return transport{base: base, origins: origins}
}

// ApplyEnvironment changes only this process, never the operator's env files.
func ApplyEnvironment() {
	if !Independent() {
		return
	}
	if !Enabled("googleLogin") {
		_ = os.Unsetenv("GOOGLE_CLIENT_ID")
		_ = os.Unsetenv("GOOGLE_CLIENT_SECRET")
	}
	if !Enabled("emailLogin") {
		_ = os.Unsetenv("SMTP_HOST")
		_ = os.Unsetenv("RESEND_API_KEY")
	}
	if !Enabled("apps") {
		_ = os.Unsetenv("COMPOSIO_API_KEY")
		_ = os.Unsetenv("MULTICA_APPS_SECRET_KEY")
		_ = os.Unsetenv("MULTICA_PLUGIN_SECRET_KEY")
	}
	if !Enabled("cloud") {
		_ = os.Unsetenv("MULTICA_CLOUD_URL")
	} else {
		_ = os.Setenv("MULTICA_CLOUD_URL", Service("cloudUrl", "MULTICA_CLOUD_URL"))
	}
	if !Enabled("analytics") || Service("analyticsUrl", "POSTHOG_HOST") == "" {
		_ = os.Setenv("ANALYTICS_DISABLED", "true")
	} else {
		_ = os.Setenv("POSTHOG_HOST", Service("analyticsUrl", "POSTHOG_HOST"))
	}
}

// InstallEgressPolicy also guards clients which clone the standard transport.
// Only explicitly configured service origins can establish remote connections.
func InstallEgressPolicy() {
	if !Independent() {
		return
	}
	base, ok := http.DefaultTransport.(*http.Transport)
	if !ok {
		return
	}
	guarded := base.Clone()
	dial := guarded.DialContext
	if dial == nil {
		dial = (&net.Dialer{Timeout: 30 * time.Second, KeepAlive: 30 * time.Second}).DialContext
	}
	// Direct connections keep destination checks effective instead of delegating
	// destination selection to a process-wide proxy inherited from the host.
	guarded.Proxy = nil
	guarded.DialTLSContext = nil
	guarded.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(address)
		if err != nil {
			return nil, err
		}
		target := net.JoinHostPort(host, port)
		for _, scheme := range []string{"http", "https", "ws", "wss"} {
			normalized := target
			if ((scheme == "https" || scheme == "wss") && port == "443") || ((scheme == "http" || scheme == "ws") && port == "80") {
				normalized = host
				if strings.Contains(host, ":") {
					normalized = "[" + host + "]"
				}
			}
			if AllowsURL(scheme + "://" + normalized) {
				return dial(ctx, network, address)
			}
		}
		return nil, fmt.Errorf("remote service is not configured for this independent deployment")
	}
	http.DefaultTransport = guarded
	http.DefaultClient.Transport = WrapTransport(guarded)
}

// Text resolves application-owned display copy. Do not apply it to user content.
func Text(value string) string { return strings.ReplaceAll(value, "Multica", Name()) }
func URLScheme() string {
	if config.Identity.URLScheme == "" {
		return "multica"
	}
	return config.Identity.URLScheme
}

// HTMLText resolves trusted HTML templates before inserting user data.
func HTMLText(value string) string {
	return strings.ReplaceAll(value, "Multica", html.EscapeString(Name()))
}

// FormatText preserves fmt directives when the product name contains percent signs.
func FormatText(value string) string {
	return strings.ReplaceAll(value, "Multica", strings.ReplaceAll(Name(), "%", "%%"))
}
func FormatHTMLText(value string) string {
	return strings.ReplaceAll(value, "Multica", strings.ReplaceAll(html.EscapeString(Name()), "%", "%%"))
}
