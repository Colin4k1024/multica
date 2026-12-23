package datakey

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"

	"github.com/multica-ai/multica/server/internal/util/secretbox"
)

// Providers. The provider only decides how the rows in data_encryption_key
// are wrapped and unwrapped; the ciphertext format of stored values is the
// same either way.
const (
	ProviderKMS   = "kms"
	ProviderLocal = "local"
)

const (
	// EnvMasterKey enables the local master-key provider: the base64-encoded
	// 32-byte key that wraps every row in data_encryption_key. Use it instead
	// of AWS KMS on deployments that must not call a cloud service. Set it or
	// EnvMasterKeyFile, never both and never together with EnvKMSKeyID.
	EnvMasterKey = "MULTICA_DATA_KEY_MASTER_KEY"
	// EnvMasterKeyFile reads the master key from a file instead of the
	// environment, so it does not show up in `docker inspect` output or the
	// process environment. The file holds the base64 form or the raw 32 bytes.
	EnvMasterKeyFile = "MULTICA_DATA_KEY_MASTER_KEY_FILE"
)

// localWrapPrefix marks a data key wrapped by the local master key. KMS
// ciphertext blobs are opaque binary, so the prefix also tells an operator
// which provider wrote a row.
var localWrapPrefix = []byte("multica-dk-local:v1:")

// masterKey wraps and unwraps the data keys in the key table with
// AES-256-GCM under the locally held master key. The encryption context of
// the KMS path is bound in as additional data, so a wrapped key cannot be
// moved to another key id.
type masterKey struct{ box *secretbox.Box }

func newMasterKey(raw []byte) (*masterKey, error) {
	box, err := secretbox.New(raw)
	if err != nil {
		return nil, fmt.Errorf("datakey: master key must be %d bytes: %w", secretbox.KeySize, err)
	}
	return &masterKey{box: box}, nil
}

// loadMasterKey reads and decodes the master key. Errors name the variable
// and never the value: a startup log or crash report must not leak it. The
// caller owns the returned bytes and should clear them when done.
func loadMasterKey(getenv func(string) string) ([]byte, error) {
	path := strings.TrimSpace(getenv(EnvMasterKeyFile))
	inline := strings.TrimSpace(getenv(EnvMasterKey))
	if path != "" && inline != "" {
		return nil, fmt.Errorf("datakey: set only one of %s and %s", EnvMasterKeyFile, EnvMasterKey)
	}
	var (
		raw    []byte
		source string
		err    error
	)
	if path != "" {
		source = EnvMasterKeyFile + " (" + path + ")"
		raw, err = os.ReadFile(path)
		if err != nil {
			return nil, fmt.Errorf("datakey: read the master key: %w", err)
		}
	} else {
		source = EnvMasterKey
		raw = []byte(inline)
	}
	key, err := decodeMasterKey(raw)
	if err != nil {
		return nil, fmt.Errorf("datakey: %s must hold a base64-encoded or raw %d-byte key", source, secretbox.KeySize)
	}
	return key, nil
}

// decodeMasterKey accepts the base64 form (what `openssl rand -base64 32`
// prints, with or without a trailing newline) or the raw 32 bytes.
func decodeMasterKey(raw []byte) ([]byte, error) {
	if key, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(raw))); err == nil && len(key) == secretbox.KeySize {
		return key, nil
	}
	if len(raw) == secretbox.KeySize {
		return append([]byte(nil), raw...), nil
	}
	return nil, errors.New("datakey: unexpected master key length")
}

// localAdditionalData is the deterministic encoding of the encryption context
// the KMS path passes to kms:Decrypt, so both providers bind a wrapped key to
// its key id the same way.
func localAdditionalData(id uint32) []byte {
	context := KMSEncryptionContext(id)
	names := make([]string, 0, len(context))
	for name := range context {
		names = append(names, name)
	}
	sort.Strings(names)
	var ad []byte
	for _, name := range names {
		ad = append(ad, name...)
		ad = append(ad, '=')
		ad = append(ad, context[name]...)
		ad = append(ad, 0)
	}
	return ad
}

func (m *masterKey) wrap(id uint32, dataKey []byte) ([]byte, error) {
	if len(dataKey) != secretbox.KeySize {
		return nil, fmt.Errorf("datakey: data key %d must be %d bytes, got %d", id, secretbox.KeySize, len(dataKey))
	}
	body, err := m.box.SealWithAAD(dataKey, localAdditionalData(id))
	if err != nil {
		return nil, err
	}
	return append(append([]byte(nil), localWrapPrefix...), body...), nil
}

func (m *masterKey) unwrap(id uint32, wrapped []byte) ([]byte, error) {
	if !bytes.HasPrefix(wrapped, localWrapPrefix) {
		return nil, fmt.Errorf("datakey: data key %d is not wrapped by the local master key (was it wrapped by KMS?)", id)
	}
	plaintext, err := m.box.OpenWithAAD(wrapped[len(localWrapPrefix):], localAdditionalData(id))
	if err != nil {
		return nil, fmt.Errorf("datakey: the master key cannot unwrap data key %d: %w", id, err)
	}
	return plaintext, nil
}

// localUnwrapper adapts the local master key to the loader's unwrapper.
type localUnwrapper struct{ master *masterKey }

func (u localUnwrapper) unwrap(_ context.Context, id uint32, wrapped []byte) ([]byte, error) {
	return u.master.unwrap(id, wrapped)
}

// WrapDataKey generates a new random 256-bit data key for id and returns it
// wrapped by the local master key, ready to insert into data_encryption_key.
// The plaintext key is never returned, and the wrapped value is unwrapped
// once before it is returned so a key this process could not read back is
// never stored.
//
// Only the local provider wraps keys. In a KMS deployment the rows are created
// by the external key service with kms:GenerateDataKeyWithoutPlaintext, so
// this returns an error when KMS is configured.
func WrapDataKey(opts Options, id uint32) ([]byte, error) {
	if id == 0 {
		return nil, errors.New("datakey: key id must be positive")
	}
	cfg, err := ParseConfig(opts.Getenv)
	if err != nil {
		return nil, err
	}
	if cfg == nil {
		return nil, fmt.Errorf("datakey: no provider is configured; set %s or %s or %s",
			EnvKMSKeyID, EnvMasterKey, EnvMasterKeyFile)
	}
	defer clear(cfg.masterKey)
	if cfg.Provider != ProviderLocal {
		return nil, fmt.Errorf("datakey: %s wraps data keys: the key service creates the rows, not this command", EnvKMSKeyID)
	}
	master, err := newMasterKey(cfg.masterKey)
	if err != nil {
		return nil, err
	}
	dataKey := make([]byte, secretbox.KeySize)
	if _, err := rand.Read(dataKey); err != nil {
		return nil, fmt.Errorf("datakey: generate a data key: %w", err)
	}
	defer clear(dataKey)
	wrapped, err := master.wrap(id, dataKey)
	if err != nil {
		return nil, err
	}
	back, err := master.unwrap(id, wrapped)
	if err != nil {
		return nil, err
	}
	same := bytes.Equal(back, dataKey)
	clear(back)
	if !same {
		return nil, errors.New("datakey: the wrapped data key does not unwrap to the generated key")
	}
	return wrapped, nil
}
