# Agent secret encryption at rest

Agent settings that routinely carry credentials are stored encrypted:

| Column | Sealed copy | Plaintext column once sealed |
|---|---|---|
| `agent.custom_env` | `agent.custom_env_sealed` | `'{}'` |
| `agent.custom_args` | `agent.custom_args_sealed` | `'[]'` |
| `agent.mcp_config` | `agent.mcp_config_sealed` | `NULL` |
| `workspace_mcp_server.config` | `workspace_mcp_server.config_sealed` | `NULL` |
| `agent_task_queue.runtime_mcp_overlay` | in place, as a JSON string `"multica-sealed:v1:…"` | — |

A non-NULL sealed column is authoritative. The plaintext column keeps a
placeholder so a build without this feature never reads ciphertext as
configuration: it sees an agent with no env, no args and no MCP servers.

## Format

AES-256-GCM through `internal/util/secretbox`. Each value is

```
0x01 | key id (4 bytes, big-endian) | nonce (12) | ciphertext | tag (16)
```

The additional data binds the format version, the key id, the column name and
the owning workspace id, so a value copied to another column or another
workspace's row fails to open, and its key id cannot be rewritten.

## Data keys

Data keys live in the shared `data_encryption_key` table (migration 760), one
row per key, each wrapped by AWS KMS or by the local master key (see below).
The table is not specific to agent
settings: other encrypted columns are meant to use the same keys, kept apart by
the column name in the additional data. **The API server never adds keys**; a
separate key service does (or, with the local provider, the `agent_secrets`
CLI). Loading, polling and the ciphertext format live in
`server/internal/datakey`, so another column only supplies its own context
(column name and owner id). The contract for that service:

- `id`: strictly greater than every existing id. The highest id seals new
  values.
- `wrapped_key`: the `CiphertextBlob` of `kms:GenerateDataKeyWithoutPlaintext`
  with `KeySpec=AES_256`, under the KMS key the servers are pinned to
  (`MULTICA_DATA_KEY_KMS_KEY_ID`), with the encryption context
  `multica:purpose=data-encryption-key` and `multica:key_id=<id>`.
- Rows are never updated or deleted: every value sealed with a key must stay
  readable. The table rejects `UPDATE`, `DELETE` and `TRUNCATE`.
- Before inserting a row, decrypt its `wrapped_key` once with the servers' IAM
  role, the pinned KMS key and exactly this encryption context. Insert only
  if that succeeds: a row is permanent, and one that the servers cannot unwrap
  is skipped and logged on every poll.

```bash
aws kms generate-data-key-without-plaintext \
  --key-id "$KMS_KEY_ARN" --key-spec AES_256 \
  --encryption-context multica:purpose=data-encryption-key,multica:key_id=1 \
  --query CiphertextBlob --output text   # base64; store the decoded bytes
```

### Local master key (no KMS)

A deployment that must not call a cloud service wraps the data keys with a
local master key instead. Configure exactly one provider:

| Variable | Meaning |
|---|---|
| `MULTICA_DATA_KEY_MASTER_KEY_FILE` | Path to the master key file. Its content is either the base64 form (`openssl rand -base64 32`) or the raw 32 bytes. Recommended: the key never shows up in `docker inspect` or the process environment. |
| `MULTICA_DATA_KEY_MASTER_KEY` | The master key itself, base64-encoded, for setups without a key file. |

Setting a local master key together with `MULTICA_DATA_KEY_KMS_KEY_ID` is a
startup error, and so is setting both the inline key and the key file.

The wrapped blob is

```
"multica-dk-local:v1:" | nonce (12) | ciphertext | tag (16)
```

AES-256-GCM under the master key, with the same encryption context as the KMS
path (purpose and key id) bound in as additional data, so a wrapped key cannot
be moved to another key id. Rows written by one provider are skipped (and
logged) by a process configured with the other; if no row unwraps, the process
refuses to start rather than writing plaintext.

Create the first data key (and further ones, which become the sealing key):

```bash
head -c 32 /dev/urandom | base64 > data-key.txt   # the master key; back it up
export MULTICA_DATA_KEY_MASTER_KEY_FILE=$PWD/data-key.txt
./agent_secrets create-key    # prints "data key created key_id=1"
./agent_secrets encrypt       # seal existing plaintext values
./agent_secrets status        # every *_plaintext count must be 0
```

`create-key` generates a random 256-bit data key, wraps it, unwraps it once to
prove it reads back, and inserts the row with the next id. It refuses to run
when KMS is configured: KMS-wrapped rows are the key service's job.

With Docker Compose, keep the key outside the repository and mount it
read-only. `docker-compose.selfhost.yml` adds the mount only when
`MULTICA_DATA_KEY_MASTER_KEY_FILE_HOST` is set, so the default stack is
unchanged:

```bash
mkdir -p "$HOME/.config/multica" && chmod 700 "$HOME/.config/multica"
openssl rand -base64 32 > "$HOME/.config/multica/data-key"
chmod 600 "$HOME/.config/multica/data-key"
# .env
#   MULTICA_DATA_KEY_MASTER_KEY_FILE_HOST=/absolute/host/path/to/data-key
#   MULTICA_DATA_KEY_MASTER_KEY_FILE=/run/secrets/multica_data_key
docker compose -f docker-compose.selfhost.yml run --rm --no-deps \
  --entrypoint ./agent_secrets backend create-key
docker compose -f docker-compose.selfhost.yml up -d backend   # loads the key
docker compose -f docker-compose.selfhost.yml exec backend ./agent_secrets encrypt
docker compose -f docker-compose.selfhost.yml exec backend ./agent_secrets status
```

Add the data key before the API server starts serving. A backend that starts
with a provider and an empty table writes plaintext with a warning and only
picks the key up on its next poll, so on a first setup run `create-key` first
(the one-shot container reads the same `.env` and mount) or restart after it.

The master key must be backed up together with `pgdata` and the upload volume.
Losing it makes every row in `data_encryption_key` unreadable, and therefore
every sealed value. Because of that, store the key copy apart from the
database dump: one copy of the backup directory must not be enough to read
both. `scripts/local-backup.sh` copies it to `master-key` and prints the
restore order (dump, then key, then uploads). Rotating the master key is not
supported (the key table is
append-only): to move to a new master key, plan a rewrap of the wrapped keys as
a separate maintenance step.

Integrations (Lark, Slack, DingTalk, WeCom, Telegram, VCS, plugin secrets) do
not use this table; each uses its own `MULTICA_*_SECRET_KEY` environment key
through `internal/util/secretbox`, which is local by construction and needs no
KMS.

Every server process:

- loads and unwraps every key at startup (one `kms:Decrypt` per key, or one
  local AES-GCM open) and keeps
  them in memory only;
- polls the table every `MULTICA_DATA_KEY_RELOAD_INTERVAL` (default `1h`)
  and unwraps only keys it has not seen. After a failed poll, or while a row in
  the table is not unwrapped, it polls again every minute;
- reloads the table immediately when it reads a value whose key id it does not
  hold (at most once every 10 seconds; concurrent reads share one reload), so a
  value sealed by a replica that already picked up a new key opens everywhere;
- seals new values with the newest key it has loaded. If the newest key in the
  table does not unwrap (KMS refused it, or the master key is wrong), the
  replica keeps sealing with the
  previous key, logs `the newest key is not loaded` and retries every minute;
- fails writes (retryably) instead of storing plaintext when the table holds
  keys but none of them unwraps in this process;
- logs `data keys loaded` with `latest_key_id` whenever its key set changes.

Reading a value whose key is in the table but not loaded yet (or newer than
every key the replica has seen) is temporary: a task claim in that state is
returned to the queue. A value naming a key id that was never in the table,
although newer ids are, is corrupt (the table is append-only), and the task
fails before launch.

A replica started without any data key provider while the table is empty
checks the table every 5 minutes; once a key appears it shuts down, and the
restart fails the startup check below, so a misconfigured replica crash-loops
instead of writing plaintext next to sealed values.

With KMS, the server needs only `kms:Decrypt` on the pinned key. The key policy
should require `kms:EncryptionContext:multica:purpose = data-encryption-key`.

| Variable | Meaning |
|---|---|
| `MULTICA_DATA_KEY_KMS_KEY_ID` | Enables the KMS provider and pins the KMS key ARN every wrapped key must decrypt under. Unset: plaintext storage. |
| `MULTICA_DATA_KEY_MASTER_KEY_FILE` | Enables the local master-key provider; path to a file holding the base64 or raw 32-byte key. Set only one provider. |
| `MULTICA_DATA_KEY_MASTER_KEY` | The same master key inline, base64-encoded. |
| `MULTICA_DATA_KEY_RELOAD_INTERVAL` | Key table poll interval, at least `1m`. Default `1h`. |
| `MULTICA_AGENT_SECRET_WRITE_MODE` | `sealed` (default) or `plaintext`. `plaintext` still reads sealed values. |
| `MULTICA_ALLOW_PROCESS_DUMP` | `true` turns off the startup hardening that disables core dumps and marks the process non-dumpable (Linux). Debugging only. |

Startup checks:

- No provider, and the table is empty and nothing is sealed: plaintext
  storage with a warning.
- No provider, but the table holds keys or values are sealed: refuses to
  start.
- Provider configured with an empty table: plaintext writes with a warning until
  a key is added; refuses to start if values are already sealed.
- Provider configured, and the table holds keys but none of them unwraps (KMS
  access is broken, or the master key is wrong): refuses to start. A single row
  that does not unwrap while others do is logged and skipped.

## Rotation

The provider adds a new row (for example monthly): the key service for KMS,
`./agent_secrets create-key` for the local master key. Within one poll interval
every replica seals new values with it. Values sealed with older keys are not
rewritten; they keep opening with the key named in their header.

If a key is suspected to be exposed:

1. Add the new key: the key service for KMS, `./agent_secrets create-key` for
   the local master key.
2. Confirm every replica switched: each one logs `data keys loaded` with the
   new `latest_key_id` within one poll interval (or restart them). A replica
   that logs `the newest key is not loaded` is still sealing with the old key;
   fix it (usually the KMS key policy) before the next step.
3. `./agent_secrets reencrypt` reseals every value that is not under the newest
   key, including the MCP overlays of tasks that have not finished. It logs the
   `target_key_id` it writes with, and refuses to start if the process running
   it could not load the newest key in the table, so it never rewrites values
   under the key being replaced. `encrypt` applies the same check. It is
   conditional per row and can be rerun; `raced` rows are picked up by the next
   run.
4. `./agent_secrets status` shows sealed values per key id; the old id should
   have none left. Its row stays in the table: keys are never deleted.

## Rollout

1. Deploy this build with a key provider configured
   (`MULTICA_DATA_KEY_MASTER_KEY_FILE` or `MULTICA_DATA_KEY_KMS_KEY_ID`). With
   the table still empty nothing is sealed, so instances of the previous build
   keep working during the rollout.
2. When every instance runs this build, add the first key: the key service for
   KMS, `./agent_secrets create-key` for the local master key.
3. Confirm every replica logged `data keys loaded` with that `latest_key_id`
   (within one poll interval, or restart them). Until then a replica may still
   write plaintext.
4. Run `./agent_secrets encrypt` once to seal every existing plaintext value,
   including the MCP overlays of tasks that have not finished, then
   `./agent_secrets status` to confirm every `*_plaintext` count is 0. Rerun
   `encrypt` if it reports `raced` rows.

`agent_secrets status` needs no key provider access and prints counts only.

## Rollback

- To this build in `plaintext` write mode: set `MULTICA_AGENT_SECRET_WRITE_MODE=plaintext`.
- To a build without this feature: run `./agent_secrets decrypt` with the
  provider configuration still in place, check `./agent_secrets status` shows
  no sealed values, then deploy the old build. Migrations 759 and 760 refuse to
  roll back while sealed values exist.

## Launch arguments

`custom_args` values that look like credentials (`--api-key=…`, `--token …`,
`TOKEN=…`, well-known token prefixes) are returned as `****` to callers who
cannot see agent MCP config, with `custom_args_redacted: true`. Sending a list
back with those masks unchanged keeps the stored values. A mask that matches
nothing stored is rejected. Runtime profile `fixed_args` are shared by every
agent on the runtime and readable by every member, so credential-looking values
are rejected there: use agent environment variables instead.
