# Independent deployment and data ownership blueprint

This document describes the current checkout and a proposed operating model. No
operator-owned remote deployment has been provisioned. The current independent
configuration has empty service addresses and disabled optional integrations.
Statements about server-side storage below describe where data goes **after an
instance is deployed and used**, not data already migrated to a live service.

## Recommended first release

Operate the collaboration service under the deployment owner's domains. Users
bring their execution machines and AI tool accounts. Add managed execution as a
separate later capability. These are different products: hosting the API does
not supply a computer on which an agent can execute.

```mermaid
flowchart LR
  Client[User browser / desktop / mobile] -->|HTTPS and WebSocket| API[Operator Web and API]
  API --> DB[(Operator PostgreSQL)]
  API --> Files[(Operator uploads / object storage)]
  API <--> Collab[Optional collaboration service]
  Device[User device: daemon and agent tools] -->|Outbound authenticated connection| API
  Device --> Repo[User worktree and Git remote]
  Device --> Model[User-selected model provider or local model]
  API --> Optional[Optional configured identity / email / integrations]
```

The diagram is a logical data flow. Actual browser API calls may pass through
the Web application's same-origin proxy. The daemon receives tasks and reports
results over its established connection and API requests. This is not a generic
VPN, arbitrary remote desktop, or unrestricted filesystem synchronization.

## Data placement

| Data | Primary location in the recommended model | Copies and boundaries |
| --- | --- | --- |
| Account, workspace membership, permissions, projects, issues, comments and documents | Operator PostgreSQL | Clients fetch working copies; server records are authoritative. |
| Chat messages, task queue, execution status and reported agent/tool messages | Operator PostgreSQL | Execution devices also retain provider-specific sessions and logs. Reported output can contain code, paths and command results. Some tool output is truncated before upload. |
| Runtime registration, device label, capabilities, online status and task association | Operator PostgreSQL | Daemon config/state also exists on the execution machine. |
| Attachment metadata | Operator PostgreSQL | File bytes are separate from metadata. |
| Uploaded files and explicitly uploaded generated artifacts | Operator upload volume or configured object storage | Uploading a file creates a server-side copy; local originals may remain. |
| Source checkout, uncommitted edits, dependencies, build outputs, worktrees and local execution environments | Execution machine | Git pushes, uploaded artifacts, task output and model context can transmit selected content elsewhere. The service is not a complete repository or worktree backup. |
| Agent CLI login state and locally configured model credentials | Execution machine / tool-specific credential store | The model/tool provider can receive prompts and relevant code according to that tool's configuration. Own collaboration hosting does not change provider networking. |
| Agent custom environment, arguments and MCP configuration entered into the platform | Operator database; delivered to authorized execution paths as needed | These are not necessarily device-only secrets. Existing sealing support depends on data-key configuration and storage mode; do not assume encryption without verifying deployment settings. |
| Git, messaging and connected-app credentials entered into a server integration | Operator integration storage and the selected provider, depending on integration | Each enabled integration needs a reviewed secret-storage and destination policy. |
| Browser session cookie, desktop session token, CLI profile token | User client/device, with server-side authentication and authorization | CLI profiles contain credentials and must be treated as sensitive files. Separate profiles select separate instances. |
| Window layout, local preferences, local voice history/model files | User client/device | Some user preferences also have server-side records. Local preferences do not replace the server database. |
| Database credentials, signing keys, mail/OAuth credentials, data keys and backups | Operator infrastructure | Never put secrets into public brand configuration. Database and file backups need a corresponding key recovery plan. |
| Analytics and telemetry | Disabled in the current configuration | Enabling them requires an explicit destination and a documented data inventory. |

The server processes collaboration content in readable form. This architecture
does not establish end-to-end encryption that prevents the operator from reading
messages or uploaded files. User-owned execution does not imply that all
execution content remains on that device.

## Operating modes

| Mode | Collaboration data | Execution files and process | Required user action | Current readiness |
| --- | --- | --- | --- | --- |
| Operator-hosted collaboration + user device | Operator service | User workstation or user-controlled server | Sign in, join workspace, connect device and configure an agent tool | Existing self-host/daemon paths; deployment and live verification pending. |
| Operator-hosted collaboration + managed execution | Operator service | Operator-managed worker | Sign in, choose managed runtime, authorize code/model access | Requires a managed execution service and operational work; not supplied by changing an endpoint. |
| Customer self-hosted instance | Customer's service/database/files | Customer's devices or workers | Administrator deploys a separate instance; clients and daemons select it | Existing self-host paths; needs instance-specific configuration and testing. |
| Entire stack on one user machine | User's local backend/database/files | Same machine | Start the local stack, then point client and daemon at it | Requires a backend; current desktop is not an embedded offline database application. |

Accounts and workspaces belong to the selected instance. They do not automatically
federate or migrate between operator-hosted, customer-hosted, or official services.

## Operator launch sequence

1. Choose the public Web and API origins and deployment owner. Keep the
   independent policy and official fallback blocking enabled.
2. Build the configured backend and Web images using
   `docker-compose.selfhost.yml` plus `docker-compose.independent.yml`. Deploy
   PostgreSQL and persistent uploads, configure TLS/reverse-proxy routing and
   support browser and daemon WebSocket paths. Configure the optional collaboration
   service only when needed. Redis is optional for the basic single-node stack;
   review its requirements before enabling features that rely on it.
3. Configure at least one authentication method. Email requires an own sender
   and mail provider. Google requires an own OAuth project, branding and callback
   settings. Enable only configured methods and test invitation/signup policy.
4. Set public addresses in `brand.config.json` and backend environment settings.
   Regenerate and rebuild affected applications. Publish a compatible CLI through
   an own distribution source; do not direct users to the upstream installer.
5. Verify tenant/workspace authorization, device ownership/sharing, token
   revocation, file access, secret storage, database/files/key backup and restore,
   and the configured network destination policy. This is a launch gate, not a
   statement that these operational checks have already passed.
6. Distribute clients with the correct defaults. Keep optional managed Cloud,
   updates, analytics, stores and integrations disabled until their own services
   are configured and tested. Test cross-device execution before inviting users.

## User journey: cloud collaboration with a user device

1. Install the configured client or open the operator Web application.
2. Sign in to this instance, create or join a workspace, and create a task/chat.
3. On the execution machine, install the operator-distributed CLI and a supported
   agent tool. Sign in to that tool or configure an allowed local/model endpoint.
4. Use the runtime setup instructions from the selected instance. For example,
   with illustrative operator addresses:

   ```sh
   multica setup self-host --profile cangming \
     --server-url https://api.example.com \
     --app-url https://app.example.com
   multica daemon start --profile cangming
   ```

   Complete any authentication/setup steps requested by the CLI. If setup has
   already started the daemon, do not start a duplicate. `multica` remains the
   current technical CLI executable name. These example domains are placeholders.

5. Confirm the runtime is online in the intended workspace and select the
   authorized agent/runtime for a task. Configure repository access and a local
   directory or checkout as required by that task.
6. The service queues the work; the device claims it, executes locally and
   reports status/messages/results. Other authorized clients can view those
   server-side results. Device owners must keep the daemon and machine available;
   sleeping or offline devices cannot immediately execute new work.
7. Revoke credentials and remove runtime access when decommissioning a device.
   Device revocation, server record deletion and local worktree cleanup are
   separate operations and must not be presented as one automatic deletion.

Remote devices initiate connections to the reachable API. The normal flow does
not require opening an inbound execution port on a user's home network. Outbound
network restrictions and an unavailable API can still prevent registration.

## User journey: managed cloud execution (future)

The intended experience is sign in, authorize repository/model access, choose a
managed runtime, submit work, and retrieve results without leaving a personal
machine running. Before offering that experience, provide:

- Runtime provisioning, health, scheduling, cancellation and lifecycle recovery.
- Per-user/workspace isolation, credential injection/revocation and constrained
  network access.
- Persistent workspaces or explicitly documented ephemeral storage; artifact
  export and backup/recovery rules.
- Resource limits, idle stop, usage visibility and cleanup; billing only if the
  product requires it.
- Own cloud API compatibility and authentication if reusing existing Cloud
  client/proxy paths. Inspect and implement the required protocol first.

The reviewed repository includes Cloud client/proxy and account-level interfaces;
this review has not established an independently deployable, complete managed
compute control plane. The `cloud` flag and `cloudUrl` are optional integration
settings, not the general switch for collaboration hosting or user-owned devices.

## Data lifecycle and acceptance

- Back up PostgreSQL, uploads/object storage and required encryption keys as a
  coordinated recoverable set. Test restoring a workspace and its attachments.
- Publish retention/export/deletion rules for messages, task output, attachments,
  execution workspaces, logs and backup copies. Current policies must be verified
  separately; this blueprint does not claim comprehensive export or erasure UI.
- Demonstrate two authorized clients seeing the same task and an unauthorized
  workspace being refused.
- Demonstrate a second-machine daemon joining, executing, reconnecting after a
  disconnect, and being revoked without crossing workspace boundaries.
- Demonstrate that sleeping devices do not appear able to execute immediately.
- Verify actual request destinations in a deployed environment; static policy
  checks are not a runtime traffic audit of third-party tools.

## Source anchors

- [Current public configuration](../brand.config.json) and
  [independent-service configuration](../scripts/brand/README.md#independent-services).
- [Compose stack](../docker-compose.selfhost.yml),
  [local-image override](../docker-compose.independent.yml) and
  [environment checklist](../.env.independent.example).
- [Daemon setup commands](../packages/core/runtimes/commands.ts),
  [CLI setup](../server/cmd/multica/cmd_setup.go),
  [CLI credential/profile configuration](../server/internal/cli/config.go) and
  [server routing](../server/cmd/server/router.go).
- [Chat storage](../server/pkg/db/queries/chat.sql),
  [task message storage](../server/pkg/db/queries/task_message.sql),
  [attachment metadata](../server/pkg/db/queries/attachment.sql),
  [local file storage](../server/internal/storage/local.go) and
  [S3 storage](../server/internal/storage/s3.go).
- [Agent secret storage](../server/internal/handler/agent_secrets.go),
  [secret write policy](../server/internal/agentsecret/load.go),
  [tool-output preview boundary](../server/internal/daemon/tool_output_preview.go),
  [Cloud client](../server/internal/cloudclient/client.go) and
  [Cloud proxy](../server/internal/handler/cloud_proxy.go).
