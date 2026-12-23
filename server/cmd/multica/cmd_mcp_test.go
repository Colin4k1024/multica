package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/multica-ai/multica/server/internal/deployment"
)

func TestBuildMCPBridgeConfig(t *testing.T) {
	// URL composition against the upstream API. The independent-deployment
	// rejection of official hosts is covered separately below.
	t.Setenv("MULTICA_DEPLOYMENT_MODE", "upstream")
	cfgSlug, err := buildMCPBridgeConfig("https://api.multica.ai/", "mul_abc", "acme", "1.2.3", nil)
	if err != nil {
		t.Fatalf("buildMCPBridgeConfig(slug): %v", err)
	}
	if cfgSlug.EndpointURL != "https://api.multica.ai/w/acme/mcp" {
		t.Fatalf("slug EndpointURL = %q, want /w/acme/mcp", cfgSlug.EndpointURL)
	}
	if cfgSlug.WorkspaceHeader != "" {
		t.Fatalf("slug WorkspaceHeader = %q, want empty", cfgSlug.WorkspaceHeader)
	}

	wsUUID := "a05b0e10-ee7a-4603-a72d-a548b2390cb2"
	cfgUUID, err := buildMCPBridgeConfig("https://api.multica.ai", "mul_abc", wsUUID, "1.2.3", nil)
	if err != nil {
		t.Fatalf("buildMCPBridgeConfig(uuid): %v", err)
	}
	if cfgUUID.EndpointURL != "https://api.multica.ai/mcp" {
		t.Fatalf("uuid EndpointURL = %q, want /mcp", cfgUUID.EndpointURL)
	}
	if cfgUUID.WorkspaceHeader != wsUUID {
		t.Fatalf("uuid WorkspaceHeader = %q, want %q", cfgUUID.WorkspaceHeader, wsUUID)
	}
}

// mustBuildMCPBridgeConfig is for tests whose subject is the stdio bridge, not
// the endpoint policy: a construction error is a test failure.
func mustBuildMCPBridgeConfig(t *testing.T, serverURL, token, workspaceSelector, clientVersion string, httpClient *http.Client) mcpBridgeConfig {
	t.Helper()
	cfg, err := buildMCPBridgeConfig(serverURL, token, workspaceSelector, clientVersion, httpClient)
	if err != nil {
		t.Fatalf("buildMCPBridgeConfig(%q): %v", serverURL, err)
	}
	return cfg
}

// An independent deployment refuses the upstream API outright. Silently
// dropping the host would leave a relative endpoint that only fails when the
// first MCP request is sent.
func TestBuildMCPBridgeConfigRejectsOfficialServerInIndependentMode(t *testing.T) {
	t.Setenv("MULTICA_DEPLOYMENT_MODE", "independent")
	t.Setenv("MULTICA_SERVER_URL", "")

	for _, official := range []string{
		"https://api.multica.ai/",
		"https://multica.ai",
		"https://multica.ai/team",
		"http://api.multica.ai:8080",
	} {
		cfg, err := buildMCPBridgeConfig(official, "mul_abc", "acme", "1.2.3", nil)
		if err == nil {
			t.Fatalf("%s: buildMCPBridgeConfig() succeeded; want an explicit refusal", official)
		}
		if cfg.EndpointURL != "" || cfg.Token != "" || cfg.WorkspaceHeader != "" {
			t.Fatalf("%s: config = %+v; want the zero value when refusing", official, cfg)
		}
		want := "refusing to bridge MCP to the upstream API at " + official
		if !strings.Contains(err.Error(), want) {
			t.Fatalf("%s: error = %q, want it to name the refused URL", official, err.Error())
		}
		for _, hint := range []string{"independent deployment", "--server-url", "MULTICA_SERVER_URL"} {
			if !strings.Contains(err.Error(), hint) {
				t.Fatalf("%s: error = %q, want %q guidance", official, err.Error(), hint)
			}
		}
		if strings.Contains(err.Error(), "mul_abc") {
			t.Fatalf("%s: error leaked the token: %q", official, err.Error())
		}
	}
}

// The command path must surface the refusal too: an explicit upstream address
// in --server-url/MULTICA_SERVER_URL is otherwise resolved away and the bridge
// falls back to the configured profile server.
func TestRunMCPBridgeRejectsOfficialServer(t *testing.T) {
	t.Setenv("MULTICA_DEPLOYMENT_MODE", "independent")
	t.Setenv("MULTICA_SERVER_URL", "https://api.multica.ai/ws")
	redirectTestHome(t, t.TempDir())

	err := runMCPBridge(testCmd(), nil)
	if err == nil {
		t.Fatal("runMCPBridge() succeeded with an upstream server URL")
	}
	if !strings.Contains(err.Error(), "refusing to bridge MCP to the upstream API at https://api.multica.ai/ws") {
		t.Fatalf("runMCPBridge() = %v, want the upstream refusal", err)
	}
}

// The refusal is specific to upstream hosts: an independent deployment still
// bridges to its own domain, to localhost and to relative addresses.
func TestBuildMCPBridgeConfigAllowsOwnServerInIndependentMode(t *testing.T) {
	t.Setenv("MULTICA_DEPLOYMENT_MODE", "independent")
	t.Setenv("MULTICA_SERVER_URL", "")

	for _, tc := range []struct {
		serverURL string
		want      string
	}{
		{"https://mcp.example.internal/", "https://mcp.example.internal/w/acme/mcp"},
		{"http://127.0.0.1:8080", "http://127.0.0.1:8080/w/acme/mcp"},
		{"/mcp-base", "/mcp-base/w/acme/mcp"},
	} {
		t.Run(tc.serverURL, func(t *testing.T) {
			cfg, err := buildMCPBridgeConfig(tc.serverURL, "mul_abc", "acme", "1.2.3", nil)
			if err != nil {
				t.Fatalf("buildMCPBridgeConfig(%q): %v", tc.serverURL, err)
			}
			if cfg.EndpointURL != tc.want {
				t.Fatalf("EndpointURL = %q, want %q", cfg.EndpointURL, tc.want)
			}
		})
	}
}

func TestServeMCPStdio_ForwardsRequestsAndNotifications(t *testing.T) {
	var seenAuth, seenWS, seenPath string
	var callCount int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		callCount++
		seenAuth = r.Header.Get("Authorization")
		seenWS = r.Header.Get("X-Workspace-ID")
		seenPath = r.URL.Path

		var req struct {
			ID     json.RawMessage `json:"id"`
			Method string          `json:"method"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		if req.Method == "notifications/initialized" {
			w.WriteHeader(http.StatusAccepted)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("{\n  \"jsonrpc\": \"2.0\",\n  \"id\": 1,\n  \"result\": {\"ok\": true}\n}"))
	}))
	defer srv.Close()

	input := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"ping"}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		"",
	}, "\n")

	var out, errOut bytes.Buffer
	wsUUID := "a05b0e10-ee7a-4603-a72d-a548b2390cb2"
	cfg := mustBuildMCPBridgeConfig(t, srv.URL, "mul_secret_token", wsUUID, "0.9.0", srv.Client())
	if err := serveMCPStdio(context.Background(), strings.NewReader(input), &out, &errOut, cfg); err != nil {
		t.Fatalf("serveMCPStdio: %v", err)
	}

	if callCount != 2 {
		t.Fatalf("callCount = %d, want 2", callCount)
	}
	if seenAuth != "Bearer mul_secret_token" {
		t.Fatalf("Authorization = %q, want Bearer mul_secret_token", seenAuth)
	}
	if seenWS != wsUUID || seenPath != "/mcp" {
		t.Fatalf("workspace header=%q path=%q", seenWS, seenPath)
	}

	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 1 {
		t.Fatalf("stdout lines = %d, want 1 (notification must not print); got: %q", len(lines), out.String())
	}
	if lines[0] != `{"jsonrpc":"2.0","id":1,"result":{"ok":true}}` {
		t.Fatalf("compacted response = %q", lines[0])
	}
}

func TestServeMCPStdio_SynthesizesJSONRPCErrorOnHTTPFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"error":"invalid token"}`))
	}))
	defer srv.Close()

	var out, errOut bytes.Buffer
	cfg := mustBuildMCPBridgeConfig(t, srv.URL, "mul_bad_token", "acme", "0.9.0", srv.Client())
	if err := serveMCPStdio(context.Background(), strings.NewReader(`{"jsonrpc":"2.0","id":"req-7","method":"tools/list"}`+"\n"), &out, &errOut, cfg); err != nil {
		t.Fatalf("serveMCPStdio: %v", err)
	}

	var resp struct {
		ID    string `json:"id"`
		Error struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(out.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal synthesized error: %v (raw: %s)", err, out.String())
	}
	if resp.ID != "req-7" || resp.Error.Code != -32000 || resp.Error.Message != deployment.Name()+" MCP error (HTTP 401): invalid token" {
		t.Fatalf("unexpected error response: %+v", resp)
	}
	if strings.Contains(out.String(), "mul_bad_token") || strings.Contains(errOut.String(), "mul_bad_token") {
		t.Fatal("raw token leaked into stdout/stderr")
	}
}

func TestServeMCPStdio_ResponseFraming(t *testing.T) {
	const (
		ok       = `{"jsonrpc":"2.0","id":"req-1","result":{}}`
		invalid  = `{"jsonrpc":"2.0","id":"req-1","error":{"code":-32000,"message":"invalid MCP response"}}`
		tooLarge = `{"jsonrpc":"2.0","id":"req-1","error":{"code":-32000,"message":"MCP response exceeds maximum message size"}}`
	)
	// The copy carries the deployment name, so it is built, not hardcoded.
	badGateway := `{"jsonrpc":"2.0","id":"req-1","error":{"code":-32000,"message":"` + deployment.Name() + ` MCP error (HTTP 502)"}}`
	atLimit := ok + strings.Repeat(" ", mcpBridgeMaxLineBytes-len(ok))
	const apiError = `{"error":"private"}`
	for _, tc := range []struct {
		name   string
		status int
		body   string
		want   string
	}{
		{"empty", http.StatusOK, "", invalid},
		{"whitespace", http.StatusOK, " \t\r\n", invalid},
		{"proxy HTML", http.StatusOK, "<html>\nprivate\n</html>", invalid},
		{"truncated", http.StatusOK, `{"result":"private"`, invalid},
		{"multiple values", http.StatusOK, ok + "\n" + apiError, invalid},
		{"invalid UTF-8", http.StatusOK, "{\"result\":\"private\xff\"}", invalid},
		{"at limit", http.StatusOK, atLimit, ok},
		{"valid prefix at limit", http.StatusOK, atLimit + " ", tooLarge},
		{"oversized JSON", http.StatusOK, `{"result":"private` + strings.Repeat("x", mcpBridgeMaxLineBytes) + `"}`, tooLarge},
		{"oversized HTTP error", http.StatusBadGateway, apiError + strings.Repeat(" ", mcpBridgeMaxLineBytes), badGateway},
		{"accepted", http.StatusAccepted, "private", ""},
		{"no content", http.StatusNoContent, "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer srv.Close()

			var out, errOut bytes.Buffer
			cfg := mustBuildMCPBridgeConfig(t, srv.URL, "mul_tok", "", "", srv.Client())
			input := `{"jsonrpc":"2.0","id":"req-1","method":"ping"}` + "\n"
			if err := serveMCPStdio(t.Context(), strings.NewReader(input), &out, &errOut, cfg); err != nil {
				t.Fatal(err)
			}
			want := tc.want
			if want != "" {
				want += "\n"
			}
			if out.String() != want {
				t.Errorf("stdout = %.200q, want %q", out.String(), want)
			}
			if strings.Contains(errOut.String(), "private") {
				t.Error("response body leaked to stderr")
			}
		})
	}
}

func TestServeMCPStdio_RecoversAfterInvalidResponse(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct{ Method string }
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			return
		}
		if req.Method == "ping" {
			_, _ = io.WriteString(w, `{"jsonrpc":"2.0","id":2,"result":{}}`)
			return
		}
		_, _ = io.WriteString(w, "<html>\nprivate\n</html>")
	}))
	defer srv.Close()

	const input = `{"jsonrpc":"2.0","id":1,"method":"tools/list"}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"ping"}
`
	var out, errOut bytes.Buffer
	cfg := mustBuildMCPBridgeConfig(t, srv.URL, "mul_tok", "", "", srv.Client())
	if err := serveMCPStdio(t.Context(), strings.NewReader(input), &out, &errOut, cfg); err != nil {
		t.Fatal(err)
	}
	const want = `{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"invalid MCP response"}}
{"jsonrpc":"2.0","id":2,"result":{}}
`
	if out.String() != want || strings.Contains(errOut.String(), "private") {
		t.Fatalf("stdout = %q, stderr = %q", out.String(), errOut.String())
	}
}

func TestServeMCPStdio_ForwardsInitializeClientName(t *testing.T) {
	var seenClients []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenClients = append(seenClients, r.Header.Get("X-MCP-Client"))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"jsonrpc":"2.0","id":1,"result":{"ok":true}}`))
	}))
	defer srv.Close()

	input := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","clientInfo":{"name":"codex-cli","version":"0.1.0"}}}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_workspaces","arguments":{}}}`,
		"",
	}, "\n")

	var out, errOut bytes.Buffer
	cfg := mustBuildMCPBridgeConfig(t, srv.URL, "mul_tok", "acme", "0.9.0", srv.Client())
	if err := serveMCPStdio(context.Background(), strings.NewReader(input), &out, &errOut, cfg); err != nil {
		t.Fatalf("serveMCPStdio: %v", err)
	}
	if len(seenClients) != 2 || seenClients[0] != "codex-cli" || seenClients[1] != "codex-cli" {
		t.Fatalf("seen X-MCP-Client headers = %v, want [codex-cli codex-cli]", seenClients)
	}
}
