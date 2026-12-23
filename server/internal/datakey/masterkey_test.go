package datakey

import (
	"context"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	db "github.com/multica-ai/multica/server/pkg/db/generated"
)

func localEnv(fill byte) map[string]string {
	return map[string]string{EnvMasterKey: base64.StdEncoding.EncodeToString(testKey(fill))}
}

// loadWithLocal loads the keyring with the local provider. The KMS factory
// fails the test if it is called: a local deployment must never touch it.
func loadWithLocal(t *testing.T, env map[string]string, store *fakeStore) (*Keyring, error) {
	t.Helper()
	return Load(context.Background(), Options{
		Getenv: envOf(env),
		Store:  store,
		NewKMS: func(context.Context) (KMSDecrypter, error) {
			t.Error("the local provider must not build a KMS client")
			return nil, errors.New("unexpected KMS client")
		},
	})
}

func TestParseConfigLocalMasterKey(t *testing.T) {
	cfg, err := ParseConfig(envOf(localEnv(1)))
	if err != nil || cfg == nil {
		t.Fatalf("ParseConfig: %+v, %v", cfg, err)
	}
	if cfg.Provider != ProviderLocal || cfg.KMSKeyID != "" || string(cfg.masterKey) != string(testKey(1)) {
		t.Fatalf("parsed local config: %+v", cfg)
	}

	both := localEnv(1)
	both[EnvKMSKeyID] = testKMSKeyARN
	if _, err := ParseConfig(envOf(both)); err == nil {
		t.Fatal("KMS and the local master key configured together must be rejected")
	}

	for _, bad := range []string{
		"not base64!",
		base64.StdEncoding.EncodeToString([]byte("short")),
	} {
		if _, err := ParseConfig(envOf(map[string]string{EnvMasterKey: bad})); err == nil {
			t.Errorf("master key %q was accepted", bad)
		}
	}
	// An empty value is "not configured", not a broken key.
	if cfg, err := ParseConfig(envOf(map[string]string{EnvMasterKey: ""})); cfg != nil || err != nil {
		t.Errorf("empty master key: %+v, %v; want nil, nil", cfg, err)
	}

	bothFiles := map[string]string{EnvMasterKey: base64.StdEncoding.EncodeToString(testKey(1)), EnvMasterKeyFile: "/tmp/x"}
	if _, err := ParseConfig(envOf(bothFiles)); err == nil {
		t.Fatal("the inline key and the key file configured together must be rejected")
	}
}

func TestMasterKeyFile(t *testing.T) {
	dir := t.TempDir()
	write := func(name string, data []byte) string {
		t.Helper()
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, data, 0o600); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
		return path
	}

	// The base64 form with a trailing newline, as `openssl rand -base64 32`
	// writes it.
	encoded := write("key.b64", []byte(base64.StdEncoding.EncodeToString(testKey(3))+"\n"))
	if cfg, err := ParseConfig(envOf(map[string]string{EnvMasterKeyFile: encoded})); err != nil || cfg == nil ||
		cfg.Provider != ProviderLocal || string(cfg.masterKey) != string(testKey(3)) {
		t.Fatalf("base64 key file: %+v, %v", cfg, err)
	}

	raw := write("key.bin", testKey(4))
	if cfg, err := ParseConfig(envOf(map[string]string{EnvMasterKeyFile: raw})); err != nil || cfg == nil ||
		string(cfg.masterKey) != string(testKey(4)) {
		t.Fatalf("raw key file: %+v, %v", cfg, err)
	}

	if _, err := ParseConfig(envOf(map[string]string{EnvMasterKeyFile: filepath.Join(dir, "missing")})); err == nil {
		t.Fatal("a missing key file was accepted")
	}
	short := write("short.b64", []byte("AAAA"))
	if _, err := ParseConfig(envOf(map[string]string{EnvMasterKeyFile: short})); err == nil {
		t.Fatal("a short key file was accepted")
	}
}

func TestLocalProviderUnwrapsAndSeals(t *testing.T) {
	env := localEnv(1)
	wrapped, err := WrapDataKey(Options{Getenv: envOf(env)}, 1)
	if err != nil {
		t.Fatalf("WrapDataKey: %v", err)
	}
	if !strings.HasPrefix(string(wrapped), string(localWrapPrefix)) {
		t.Fatalf("wrapped key %q does not carry the local prefix", wrapped)
	}
	store := &fakeStore{rows: []db.ListDataEncryptionKeysRow{{ID: 1, WrappedKey: wrapped}}}
	k, err := loadWithLocal(t, env, store)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if !k.HasKey() || k.LatestKeyID() != 1 || k.KeyCount() != 1 {
		t.Fatalf("hasKey=%v latest=%d keys=%d", k.HasKey(), k.LatestKeyID(), k.KeyCount())
	}
	sealed, err := k.Seal(testContext, []byte(`{"K":"v"}`))
	if err != nil {
		t.Fatalf("Seal: %v", err)
	}
	if got, err := k.Open(testContext, sealed); err != nil || string(got) != `{"K":"v"}` {
		t.Fatalf("Open = %q, %v", got, err)
	}
}

func TestLocalProviderRejectsKeysWrappedElsewhere(t *testing.T) {
	// A row wrapped by KMS (or any other master key) is skipped; with a single
	// row that nothing unwraps, startup fails instead of writing plaintext.
	store := &fakeStore{rows: []db.ListDataEncryptionKeysRow{{ID: 1, WrappedKey: []byte("wrapped-1")}}}
	_, err := loadWithLocal(t, localEnv(1), store)
	if err == nil {
		t.Fatal("Load succeeded with a row the local master key cannot unwrap")
	}
	if strings.Contains(err.Error(), "wrapped-1") {
		t.Fatalf("error leaks the wrapped key: %v", err)
	}
	if !strings.Contains(err.Error(), "local master key") {
		t.Fatalf("error does not name the provider mismatch: %v", err)
	}

	// Same when the master key is wrong: the wrapped blob authenticates under
	// neither key.
	wrapped, err := WrapDataKey(Options{Getenv: envOf(localEnv(1))}, 1)
	if err != nil {
		t.Fatal(err)
	}
	store = &fakeStore{rows: []db.ListDataEncryptionKeysRow{{ID: 1, WrappedKey: wrapped}}}
	if _, err := loadWithLocal(t, localEnv(2), store); err == nil {
		t.Fatal("Load succeeded with the wrong master key")
	}
}

func TestLocalProviderSkipsRowsWrappedByAnotherProvider(t *testing.T) {
	// A table that holds both kinds keeps working: rows that do not unwrap are
	// logged and skipped, and the newest key that does unwrap seals new values.
	local, err := WrapDataKey(Options{Getenv: envOf(localEnv(1))}, 2)
	if err != nil {
		t.Fatal(err)
	}
	store := &fakeStore{rows: []db.ListDataEncryptionKeysRow{
		{ID: 1, WrappedKey: []byte("wrapped-1")},
		{ID: 2, WrappedKey: local},
	}}
	k, err := loadWithLocal(t, localEnv(1), store)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if k.LatestKeyID() != 2 || k.KeyCount() != 1 || k.NewestKeyID() != 2 {
		t.Fatalf("latest=%d keys=%d newest=%d", k.LatestKeyID(), k.KeyCount(), k.NewestKeyID())
	}
}

func TestWrapDataKeyRequiresTheLocalProvider(t *testing.T) {
	if _, err := WrapDataKey(Options{Getenv: envOf(nil)}, 1); err == nil {
		t.Fatal("WrapDataKey without a provider succeeded")
	}
	if _, err := WrapDataKey(Options{Getenv: envOf(kmsEnv)}, 1); err == nil {
		t.Fatal("WrapDataKey with KMS configured succeeded")
	}
	if _, err := WrapDataKey(Options{Getenv: envOf(localEnv(1))}, 0); err == nil {
		t.Fatal("WrapDataKey with key id 0 succeeded")
	}
}

// A wrapped key is bound to its id, so moving a blob between rows does not
// work, and two wraps of the same id differ (fresh nonce).
func TestLocalWrappedKeyIsBoundToItsID(t *testing.T) {
	master, err := newMasterKey(testKey(1))
	if err != nil {
		t.Fatal(err)
	}
	wrapped, err := master.wrap(1, testKey(9))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := master.unwrap(1, wrapped); err != nil {
		t.Fatalf("unwrap of its own id: %v", err)
	}
	if _, err := master.unwrap(2, wrapped); err == nil {
		t.Fatal("a wrapped key opened under another id")
	}
	first, err := WrapDataKey(Options{Getenv: envOf(localEnv(1))}, 1)
	if err != nil {
		t.Fatal(err)
	}
	second, err := WrapDataKey(Options{Getenv: envOf(localEnv(1))}, 1)
	if err != nil {
		t.Fatal(err)
	}
	if string(first) == string(second) {
		t.Fatal("two wraps of the same id produced identical bytes")
	}
	if _, err := master.wrap(1, []byte("short")); err == nil {
		t.Fatal("wrapping a wrong-length data key succeeded")
	}
}
