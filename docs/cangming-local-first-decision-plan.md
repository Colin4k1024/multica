# 全本地化（自托管）决策方案

状态：**已定稿（Q1–Q10 已拍板）· 尚未实施**。D1–D9 的取舍与 Q1–Q10 的决定已固定，
见 [§14 决策记录](#14-决策记录q1q10-已拍板)。本文不含代码改动，也不代表任何一项已完成；
执行前不改代码、不动环境。

与 [部署与上游服务审计](branding-remote-services-audit.md)、
[独立部署与数据归属蓝图](cangming-deployment-blueprint.md) 并列，那两份记录「现状与事实」，
本文记录「决定与执行顺序」。

目标：运行期产生的数据只存放在自有基础设施（自建服务器 / 本机 / 自有对象存储），
不依赖任何外部托管服务；可选能力（分析、遥测、更新、集成）默认关闭，开启时必须指向自有端点。

阅读顺序：先看 [0.1 架构图](#01-部署架构图服务端能力一览) 确认需要哪些服务端能力，
再按 [§11 第一批动作](#11-第一批动作) 执行；每项取舍的来由见 §14。后续如有变更，
直接修订对应小节并在 §14.1 追加一行记录，不要在多处各写一份结论。

---

## 0. 结论摘要

已定路线（决定过程与「不再考虑的分支」见 §14）：

| 编号 | 决策点 | 已定决策 | 类型 |
| --- | --- | --- | --- |
| D1 | 部署形态 | 单机 + 自有域名 + 反向代理（内网可达）；无域名/无服务器时临时降级为仅本机 | 仅配置/运维 |
| D2 | 登录与多用户 | 自建 SMTP + 邮箱验证码；密码登录与 OIDC 本轮不做 | 仅配置（默认值） |
| D3 | `brand.config.json` | 填 `apiUrl`/`wsUrl`/`appUrl`（`api.` 与 `app.` 两个子域）+ 仅开 `emailLogin` | 仅配置 |
| D4 | 机密字段加密 | 过渡期磁盘加密 + 明文风险登记；目标态新增本地主密钥实现 | 过渡仅运维，目标需改代码 |
| D5 | 备份与可观测 | `pg_dump` + 上传卷 + 密钥成套备份（另一台机器，7 日 + 4 周）；随后补 `/metrics` 与告警 | 仅运维 |
| D6 | 客户端分发 | 桌面/移动手动分发；CLI 走自有静态镜像；自建更新源本轮不做 | 仅配置 |
| D7 | 本地模型 | 每 agent `custom_env` 指向本地网关（Ollama/vLLM/LiteLLM）试点 | 仅配置 |
| D8 | 残留外部引用 | 只清 429 响应里的上游文档链接；robots/sitemap 延后 | 少量改代码 |
| D9 | 数据生命周期（补充） | 先文档化保留期与删除范围；导出能力延后 | 本轮仅文档 |

第一批的主线：定地址 → 起服务 → 反代 → 品牌配置 → 打通邮件登录 → 冒烟与备份，见 [§11](#11-第一批动作)。
其中域名/DNS、服务器、证书、SMTP 通道、备份介质必须由你提供，清单在 §14.2。

---

## 0.1 部署架构图（服务端能力一览）

绿色＝现有代码已具备、配置即可运行；橙色＝需要新做（改代码）的服务端能力；
灰色虚线＝只是配置 / 采购 / 部署待定，不涉及应用代码。节点上的 D 编号可对回正文。

```mermaid
flowchart LR
  subgraph CL["客户端"]
    W["浏览器 Web<br/>D6"]
    DK["Desktop（Electron）<br/>D6"]
    MB["Mobile<br/>D6"]
    DM["daemon + agent CLI<br/>用户自己的机器"]
  end

  subgraph EG["入口层（自建主机）"]
    PX["反向代理 Caddy / nginx<br/>TLS · /api · /ws · /collab<br/>D1"]
  end

  subgraph SV["服务容器（docker compose）"]
    FE["frontend（Next.js）<br/>同源 /api 代理"]
    BE["backend（Go API）<br/>鉴权 · WS hub · 附件 · 邮件"]
    CO["collab（可选 profile）<br/>Hocuspocus 单副本"]
    WK["进程内后台任务<br/>sweeper · 调度 · 遥测（已关）"]
  end

  subgraph DL["数据层（自建）"]
    PG[("PostgreSQL<br/>业务数据 + data_encryption_key")]
    UP[("附件卷 backend_uploads")]
    RD[("Redis<br/>仅多副本需要")]
    KM[["本地主密钥 provider<br/>D4-B"]]
    BK["备份目标 + 监控<br/>pg_dump / 卷 / 告警<br/>D5"]
  end

  subgraph EX["外部出口（默认全关）"]
    SM["SMTP 邮件<br/>D2"]
    IDP["Google OAuth / 自建 IdP<br/>D2"]
    MDL["模型网关<br/>Ollama / vLLM / LiteLLM<br/>D7"]
    TP["第三方集成<br/>Slack / 飞书 / 企微 / GitHub"]
    HOST["静态托管<br/>更新源 · CLI 镜像 · 文档站<br/>D6 · D8"]
  end

  W --> PX
  DK --> PX
  MB --> PX
  PX --> FE
  PX --> BE
  PX -.->|"WebSocket"| CO
  FE -->|"服务端 /api 代理"| BE
  BE --> PG
  BE --> UP
  BE -.->|"多副本扇出"| RD
  BE -.-> KM
  BE -.->|"同进程"| WK
  WK --> PG
  CO -->|"/internal/collab 回写"| BE
  DM -->|"出站注册 / 领任务"| PX
  DM -->|"提示词与代码"| MDL
  BE -.->|"验证码 / 邀请"| SM
  BE -.->|"登录回调"| IDP
  BE -.->|"webhook / 同步"| TP
  DK -.->|"更新检查（当前关闭）"| HOST
  PG -.-> BK
  UP -.-> BK

  classDef ready fill:#e6f4ea,stroke:#2e7d32,color:#1b5e20;
  classDef newcode fill:#fff3e0,stroke:#e65100,color:#bf360c;
  classDef pending fill:#eceff1,stroke:#546e7a,color:#263238,stroke-dasharray:4 2;

  class W,DK,MB,DM,FE,BE,CO,WK,PG,UP ready;
  class KM newcode;
  class PX,RD,BK,SM,IDP,MDL,TP,HOST pending;
```

读图要点：

- **数据面已经在本地**：`backend` 只写 `PostgreSQL` 与附件卷，`collab` 的文档经 `/internal/collab`
  回写后端（[api.ts](../apps/collab/src/api.ts#L75-L95)），没有第三方持久化。
- **外部出口全部是虚线**，且默认关闭；开源里唯一「默认开启」的遥测已被独立模式强制关掉
  （[config.go](../server/internal/selfhosttelemetry/config.go#L14-L21)）。
- **真正的服务端能力缺口只有两处代码**：`本地主密钥 provider`（D4-B，橙色）和
  `登录扩展`（D2-B/C，橙色，仅在你否决邮箱码方案时才需要）。其余灰节点都是部署、采购或
  静态托管，不改应用代码；D8 的两处常量清理属于小改动，不构成新能力。

图上的能力对应到决策：

| 能力 | 图上节点 | 类型 | 决策 | 是否阻塞上线 |
| --- | --- | --- | --- | --- |
| 反向代理 + TLS + WebSocket 转发 | `PX` | 配置/部署 | D1 | 是（跨机访问时） |
| 邮箱验证码登录（自建 SMTP） | `SM` + `backend` | 采购/配置 | D2-A | 是 |
| 附件落盘与对外 URL | `UP` | 已有 | D3（`LOCAL_UPLOAD_BASE_URL`） | 否 |
| 机密字段加密 | `KM` | **改代码** | D4-B | 否（可先明文 + 磁盘加密） |
| KMS 兼容端点（备选路线） | 未画（外部组件） | 采购 + 验证 | D4-A | 否 |
| 备份与告警 | `BK` | 运维 | D5 | 是（可恢复性） |
| 指标采集 | `backend` 的 `/metrics` | 运维 | D5-B | 否 |
| 桌面/CLI/移动更新与安装包托管 | `HOST` | 静态托管 | D6 | 否 |
| 模型网关 | `MDL` | 采购/配置（daemon 侧） | D7 | 否 |
| 第三方集成 | `TP` | 采购/配置（默认关） | D8 | 否 |
| 密码登录 / OIDC | `backend` 新增 provider | **改代码** | D2-B/C | 否 |
| 多副本实时扇出 | `RD` | 部署（单机不需要） | D1 | 否 |

---

## 1. 现状基线（一句话版）

- 业务数据全部在自有 PostgreSQL；附件默认落自有磁盘卷；实时与协同编辑都在自有进程内；
  分析与遥测在独立模式下已被强制关闭；邮件可走自有 SMTP。
- 但当前 `brand.config.json` 的 `services` 与 `features` 都是空的
  （[brand.config.json](../brand.config.json#L3-L7)），后果是：
  桌面端判定「服务未配置」并拒绝进入
  （[runtime-config-loader.ts](../apps/desktop/src/main/runtime-config-loader.ts#L31-L45)），
  邮箱验证码接口返回 503（[auth.go](../server/internal/handler/auth.go#L369-L373)），
  Google 登录同样被拒（[auth.go](../server/internal/handler/auth.go#L703-L707)），
  登录页显示「无可用登录方式」
  （[login-page.tsx](../packages/views/auth/login-page.tsx#L460-L470)）。
- 结论：**现在这套配置不是「本地化」，而是「什么都没接通」**。D3 是所有工作的前提。

---

## 2. D1 部署形态与网络暴露

约束事实：compose 只把端口绑在 `127.0.0.1`
（[docker-compose.selfhost.yml](../docker-compose.selfhost.yml#L5-L12) 的注释明确要求不要改成
`0.0.0.0`，因为 Docker 会绕过主机防火墙），因此任何跨机访问都必须经过反向代理。
Redis 不是必需组件（未在 compose 中声明；单实例用进程内 hub，
[main.go](../server/cmd/server/main.go#L488-L504)），只有多副本才需要自建 Redis。

| 选项 | 做法 | 代价 | 影响面 |
| --- | --- | --- | --- |
| A. 仅本机 | 只跑 compose，浏览器/桌面连 `http://localhost:3000` | 最低，无需证书 | 移动端与其它设备无法访问；桌面仍需 `desktop.json` 或构建期默认值 |
| B. 内网可达 | 自有域名 + Caddy/nginx 终结 TLS（内部 CA 或 Let's Encrypt DNS-01）+ 内网 DNS | 中：证书与 DNS 维护 | 需要正确转发 `/api`、`/ws`（WebSocket Upgrade）、`/collab`（可选）；`FRONTEND_ORIGIN`、`MULTICA_APP_URL`、`MULTICA_PUBLIC_URL` 三处必须指向同一对外地址 |
| C. 公网暴露 | B + 公网证书 + 关闭开放注册 + 限流 + 审计 + 入侵防护 | 高：这是对外运营服务，不是自用 | 需要额外安全评审；本方案不覆盖 |

**已定：B。** 类型：仅配置/运维。「仅本机」只在没有域名/服务器时作为临时降级，不单独规划。
关键点：`COOKIE_DOMAIN`、`MULTICA_PUBLIC_URL` 与前端 origin 不一致会导致登录态与附件 URL 异常；
协同编辑服务保持单副本（文档在进程内存，[docker-compose.selfhost.yml](../docker-compose.selfhost.yml#L291-L298)）。

---

## 3. D2 登录与多用户认证

现状事实：代码里**没有密码登录**，只有两条路径——邮箱验证码
（[auth.go](../server/internal/handler/auth.go#L369-L373)）与 Google OAuth
（[auth.go](../server/internal/handler/auth.go#L703-L707)），二者都受 `deployment.Enabled(...)` 控制。
邮件投递支持标准 SMTP（含 implicit TLS 与自签证书跳过校验，
[email.go](../server/internal/service/email.go#L205-L279)），Resend 只是可选分支。

| 选项 | 做法 | 代价 | 影响面 |
| --- | --- | --- | --- |
| A. 邮箱验证码 + 自建 SMTP | `features.emailLogin=true` + 本地 Postfix/Mailpit 或自有企业邮箱 | 零代码；需要一条可靠的出信通道 | 验证码是唯一入口，邮件不可用即无法登录；`ALLOW_SIGNUP`、`ALLOWED_EMAIL_DOMAINS` 控制谁能注册 |
| B. 增加密码登录 | 新表与迁移（口令哈希）、注册/重置流程、限流与锁定、登录页与 i18n、文档 | 中～大：安全责任转移到自己（重置仍需邮件或管理员介入） | `server/internal/handler/auth.go`、新迁移、`packages/views/auth/login-page.tsx`、`brand` 新开关、`apps/docs` 全部语言 |
| C. 增加通用 OIDC/SSO | 接 Keycloak/Authelia 等本地 IdP：发现文档、state/nonce、用户映射、登出 | 大：新 provider 全链路 | 同上，另加 IdP 运维 |
| D. 保留 Google 登录 | 自建 Google OAuth 项目 | 与「不依赖外部托管」目标冲突 | Google 仍能看到登录行为与 IP |

**已定：A（邮箱验证码 + 自建 SMTP）。** B、C 本轮不实施；只有邮件通道被证明不可用时才重开讨论。
类型：A 为仅配置；B、C 必须改代码。

补充：邀请邮件依赖 `FRONTEND_ORIGIN`（缺失时直接报错，
[email.go](../server/internal/service/email.go#L420-L430)），默认发件人是 `noreply@multica.ai`
（[email.go](../server/internal/service/email.go#L142-L155)），必须显式配置自有发件人。

---

## 4. D3 `brand.config.json` 填什么

这是唯一的「不改代码就能让系统跑起来」的开关集合。当前为空
（[brand.config.json](../brand.config.json#L3-L7)）。已定形态（`*.example.internal` 是占位，
真实值待你提供；`api.` 与 `app.` 两个子域已定，见 Q4）：

```json
{
  "name": "沧溟",
  "deployment": {
    "mode": "independent",
    "services": {
      "apiUrl": "https://api.example.internal",
      "wsUrl": "wss://api.example.internal/ws",
      "appUrl": "https://app.example.internal"
    },
    "features": {
      "emailLogin": true
    }
  },
  "links": {
    "home": "https://app.example.internal",
    "docs": "https://docs.example.internal",
    "support": "mailto:ops@example.internal"
  }
}
```

规则与影响面：

- `services` 里只写**真实拥有且已部署**的地址；任何一项空着，对应能力在独立模式下就是关闭状态，
  不会回落到官方地址（[policy.go](../server/internal/deployment/policy.go#L72-L110)）。
- `services.appUrl` 同时用于邀请链接与桌面端浏览器登录跳转，必须与反向代理对外地址一致。
- `features` 只开「有服务支撑」的项；开启 `updates`/`telemetry`/`analytics`/`themes`/`github`/`apps`/
  `skills`/`voiceDownloads`/`cliRepair` 而没有对应 `services` 地址，只会得到「功能存在但请求被拒」。
- `links.docs` 为空时帮助入口与引导入口会消失；`links.home`/`support` 影响反馈入口。
- 生成物不可手改（后端 [generated.go](../server/internal/deployment/generated.go#L1-L3)、
  前端 `brand.generated.ts`、桌面 `brand.generated.ts`）；
  改完必须 `pnpm brand:generate` 并**重建后端镜像、Web、桌面、移动**，只改环境变量不会重新品牌化。
  这一点直接决定 D6 的分发成本。

类型：仅配置。**优先级最高**，因为它是 D1/D2/D5 的验证前提。

---

## 5. D4 机密字段加密

现状事实：agent 的 `custom_env`/`custom_args`/`mcp_config` 与各集成 token 的静态加密
**只支持 AWS KMS**（`MULTICA_DATA_KEY_KMS_KEY_ID`，
[load.go](../server/internal/datakey/load.go#L22-L31)、
[load.go](../server/internal/datakey/load.go#L118-L146)）；不配置则明文入库，
只在启动时告警（[agent_secrets.go](../server/cmd/server/agent_secrets.go#L74-L79)）。

| 选项 | 做法 | 代价 | 影响面 |
| --- | --- | --- | --- |
| A. KMS 兼容端点 | 用 LocalStack KMS 之类提供 `kms:Decrypt` | 需先验证可行性：代码走 SDK 默认链，没有显式的本地端点开关，`AWS_ENDPOINT_URL` 是否生效必须实测 | 多一个常驻服务；若不可用则此路不通 |
| B. 新增本地主密钥实现 | 新增一个 provider：从文件/环境读主密钥，用 AES-GCM 包裹数据密钥，替换 `defaultKMS` | 中：代码 + 测试 + 密钥轮换与备份文档 | [load.go](../server/internal/datakey/load.go#L321-L327)、[agent_secrets.go](../server/cmd/server/agent_secrets.go#L37-L80)、[agent-secret-encryption.md](agent-secret-encryption.md) |
| C. 暂不加密 | 明文入库，用磁盘加密（FileVault/LUKS）+ 严格备份权限 + 风险登记作为补偿控制 | 零；但数据库导出即明文 | 需要接受「备份泄露 = 机密泄露」 |

**已定：C 作为过渡（写进风险登记），B 作为目标态。** A（KMS 兼容端点）不再作为候选路线：
它把一个未验证的第三方组件放进了「不依赖外部服务」的链路。类型：C 仅运维；B 必须改代码。
无论选哪个，`pgdata`、上传卷、密钥三者必须成套备份（见 D5）。

---

## 6. D5 备份与日志可观测

现状事实：服务只输出 stdout，另有 `/metrics`（需 `METRICS_ADDR`）与 `/health`
（[main.go](../server/cmd/server/main.go#L799-L807)）；没有备份任务、没有日志聚合、没有告警。

| 选项 | 做法 | 代价 | 影响面 |
| --- | --- | --- | --- |
| A. 最小可用 | cron：`pg_dump -Fc` + 上传卷 `tar` + 密钥/密钥表导出，落第二块盘或另一台机器，保留 7 日/4 周；每月做一次恢复演练 | 低 | 仅运维，不改代码；需要明确「恢复到什么算成功」 |
| B. 可观测补齐 | A + Prometheus 抓 `/metrics` + 容器日志落盘（json-file 限额或 Loki）+ 磁盘/备份失败告警 | 中 | 仅运维，可用 compose profile 承载 |
| C. 代码增强 | 后端结构化日志落文件并轮转、备份状态进健康检查 | 中 | 需改代码，收益有限，不建议先做 |

**已定：A 立即落地，B 在 A 验收后补齐；C 不做。** 类型：仅运维。
注意：`/metrics` 若对外开放需配 `REALTIME_METRICS_TOKEN`，否则应只绑内网。

---

## 7. D6 桌面 / CLI / 移动端的分发与更新

现状事实：

- 桌面更新源仍是上游仓库（[electron-builder.yml](../apps/desktop/electron-builder.yml#L136-L145)），
  独立模式下更新被整段关闭（[updater.ts](../apps/desktop/src/main/updater.ts#L228-L239)）；
  `services.updateUrl` 只是**启用开关**，实际 feed 地址来自打包时的 publish 配置，代码里没有
  `setFeedURL`。
- CLI 更新走 GitHub Releases API，仓库路径写死
  （[update.go](../server/internal/cli/update.go#L264-L292)），但有 `cliReleaseApiUrl`/
  `cliReleaseDownloadUrl` 镜像开关；独立模式的发版路径仍需镜像兼容
  `/repos/multica-ai/multica/releases/...` 这个形状。
- 移动端 API 地址是**构建期**注入（[data/api.ts](../apps/mobile/data/api.ts#L146-L153)），
  没有 OTA 配置、没有推送通道。

| 客户端 | 选项 | 代价 | 类型 |
| --- | --- | --- | --- |
| 桌面 | A. 手动更新（现状）：重新打包、手动分发 | 低；用户需自行替换 | 仅配置 |
| 桌面 | B. 自建更新源：打包时 publish 指向自有静态服务器 + `features.updates`/`services.updateUrl` | 中：需维护 `latest*.yml` 与安装包；且必须重新打包 | 配置 + 打包流程 |
| CLI | A. 随桌面分发、手动替换 | 低 | 仅配置 |
| CLI | B. 自建静态镜像（伪造 GitHub Releases 路径形状） | 中 | 仅配置（已选） |
| CLI | C. 把仓库路径改成可配置 | 小改代码 | 需改代码 |
| 移动 | A. 继续自建开发构建（需 Apple 签名） | 中：每次改地址都要重打包 | 仅配置 |
| 移动 | B. 增加「服务器地址」设置页 | 中 | 需改代码（`app.config.ts`、`data/api.ts`、安全存储、设置 UI） |

**已定：桌面 A、CLI B、移动 A。** 桌面自建更新源、CLI 仓库路径可配置、移动端「服务器地址」设置页
本轮都不做；它们属于发布工程，不阻塞本地化。

---

## 8. D7 本地模型接入

事实：服务端**不调用**任何模型接口（`server/internal/metrics/pricing.go` 只有价目表），
模型流量全部发生在用户机器的 daemon 侧；daemon 会把 agent 的 `custom_env` 注入到执行环境，
注释里明确点名 `ANTHROPIC_BASE_URL` 这类路由模式
（[daemon.go](../server/internal/daemon/daemon.go#L10255-L10264)）。

| 选项 | 做法 | 代价 | 类型 |
| --- | --- | --- | --- |
| A. 维持云模型 | 不配置，数据发往所选供应商 | 与目标冲突，只能算「已知例外」 | 仅配置 |
| B. 每 agent 指向本地网关 | agent 设置里写 `custom_env`（如 `ANTHROPIC_BASE_URL`/`OPENAI_BASE_URL`）指向 Ollama/vLLM/LiteLLM | 零代码；受硬件与模型能力限制，工具调用成功率会下降 | 仅配置 |
| C. 平台级模型配置 | 把 base URL/模型做成一等设置项并可审计 | 中 | 需改代码 |

**已定：B。** C（平台级模型配置）本轮不做。需要明确接受：本地模型下任务成功率与长上下文能力会下降，
这是能力取舍，不是配置问题。

---

## 9. D8 残留外部引用清理

| 项 | 现状 | 处理 | 类型/优先级 |
| --- | --- | --- | --- |
| 429 响应里的文档链接 | 写死 `https://multica.ai/docs/auth-tokens#rate-limits`（[api_ratelimit.go](../server/internal/middleware/api_ratelimit.go#L53-L54)） | 改为读 `brand.links.docs`，为空则省略 | 小改代码 / 本轮唯一清理项 |
| `robots.txt` 与 sitemap | 写死 `www.multica.ai`（[robots.ts](../apps/web/app/robots.ts#L34-L48)） | 改读 `links.home` | 小改代码 / 延后（Q9） |
| 邮件默认发件人 | `noreply@multica.ai`（[email.go](../server/internal/service/email.go#L142-L155)） | 已可通过 `SMTP_FROM_EMAIL` 覆盖，只需在部署清单里强制 | 仅配置 |
| GitHub 机器人身份邮箱 | `github@multica.ai`（[github_user_identity.go](../server/internal/handler/github_user_identity.go#L89-L104)） | 仅启用 GitHub 集成时可见；随集成关闭而失效 | 可延后 |
| 营销站路由 | 独立模式下 `/` 跳登录、其它落地页 404（[proxy.ts](../apps/web/proxy.ts#L124-L129)） | 已处理，仅需确认没有遗漏路由 | 已完成 |
| 自建文档站 | `links.docs` 为空时帮助入口消失 | 部署自有文档或明确接受「无文档」 | 仅配置 |

类型：除表格明确标注的两项外，其余为配置或已处理。整体**不阻塞**上线。

---

## 10. D9 数据生命周期（补充项，可延后）

现状：没有 Workspace 全量导出，没有保留期策略；账号删除有实现，但备份副本的删除不属于它。
选项：A. 只写清现状与保留期（仅文档 + 运维约定）；B. 增加导出与保留期执行（需改代码）。
**已定：先 A。** B 本轮不做。

---

## 11. 第一批动作

按 §14 的定稿收敛。第一列是顺序，全部不改代码、不动环境；「前置」列写的是必须由你提供的东西，
没有它这一步就停住。

| # | 动作 | 前置（你提供） | 产出 / 完成判据 | 决策 |
| --- | --- | --- | --- | --- |
| 1 | 定对外地址：`api.` 与 `app.` 两个子域、`wss://` 路径、证书方式 | 域名 + DNS 解析权 | 4 个 URL（api/ws/app/home）回填本文 D3 的 JSON | Q1 / Q4 / D1 |
| 2 | 在目标机器起服务：postgres / backend / frontend / collab（可选） | 服务器与开放端口 | `docker compose ps` 全绿，`/health` 返回 200 | D1 |
| 3 | 反代：`/`、`/api`、`/ws`（Upgrade）、`/collab` 路由与长连接超时 | 同机 + TLS 证书（公网 CA 或内部 CA） | 浏览器打开 `app` 域名看到登录页；WS 空闲不断连 | D1 |
| 4 | 填 `brand.config.json`（D3 的 JSON）→ `pnpm brand:generate` → 重建 backend/web/desktop/mobile | 第 1 步的地址 | 生成物 diff 仅含地址与开关；产物版本可识别 | D3 |
| 5 | 邮件通道：SMTP 主机/端口/账号/发件人，开 `features.emailLogin` | 邮件服务器或企业邮箱 SMTP 凭据 | 能收到验证码；邀请邮件链接指向自有域名 | D2-A |
| 6 | 登录冒烟：注册 → 登录 → 建 workspace → 传附件 → 建 issue → 桌面登录 → 移动登录 | 一台桌面、一台移动设备 | §13 第 3、6、7 条通过 | D2 / D3 |
| 7 | 备份：`pg_dump` + 附件卷 + 密钥表导出，落第二介质，保留 7 日 + 4 周 | 备份介质位置与容量 | 从零恢复一次，附件可打开（§13 第 4、5 条） | D5-A |
| 8 | 过渡加密：确认宿主磁盘加密已开，登记「机密字段明文」风险 | 无（宿主上操作） | 风险登记条目 + 明确记录 `MULTICA_DATA_KEY_KMS_KEY_ID` 未设置 | D4-C |
| 9 | 出网核对：登录、附件、邀请、git 操作各抓一次 | 无 | 出网清单只剩自有域 + SMTP（+ 可选模型网关） | D3 / D8 |

第一批做到这里，就得到一个「可用、可恢复、可解释」的实例；§13 的 10 条验收应全部通过。

**第二批（第一批验收后）**：`/metrics` 抓取与告警（D5-B）、本地模型网关接入（D7）、
CLI 静态镜像与文档站（D6 / D8）、日志落盘与轮转。

**代码类工作（单列，不在第一批）**：本地主密钥 provider（D4-B）、密码登录或 OIDC（D2-B/C）、
CLI 仓库路径可配置（D6-C）、429 文档链接改读品牌配置（D8）。
前三项只在第一批暴露缺口时才启动；429 链接清理是 Q9 定下的唯一排定代码清理项，
可随任意一次代码改动一并提交，不需要单独排期。

---

## 12. 「只靠配置/运维」与「必须改代码」两张清单

**不改代码即可完成（第一批与第二批的覆盖面）**

- D1 部署形态与反代、证书、DNS。
- D2-A 邮箱验证码登录（含 SMTP 参数、自签证书开关、注册白名单）。
- D3 全部 `brand.config.json` 内容（代价是重建产物）。
- D4-C 明文存储 + 磁盘加密的过渡状态。
- D5 备份、日志落盘、`/metrics`、告警。
- D6 桌面/移动手动分发、CLI 静态镜像。
- D7 agent `custom_env` 指向本地模型网关。
- D8 的发件人、自建文档站。
- D9-A 文档化的保留期约定。

**必须改代码（本轮均不启动，逐项见 §14.1「不再考虑」）**

- D2-B 密码登录（迁移 + handler + 登录页 + i18n + 文档）。
- D2-C 通用 OIDC/LDAP provider。
- D4-B 本地主密钥 provider（`datakey` + 启动校验 + 迁移/轮换文档）。
- D6 移动端服务器地址设置页；CLI 仓库路径可配置。
- D8 429 文档链接（本轮唯一清理项）；robots/sitemap 延后（Q9）。
- D9-B 导出与保留期执行。

---

## 13. 验收清单（可逐条测）

1. 断网环境（或封锁外网）下启动整套栈，服务可正常登录与读写。
2. 抓包/出网策略日志中，后端没有任何指向官方域名的请求（登录、附件、协同、邀请各验一次）。
3. 关掉邮件服务后，登录入口给出明确错误而不是静默失败。
4. 上传附件后，直接从 `backend_uploads` 卷备份恢复到空库，附件仍可访问。
5. 从 `pg_dump` 恢复后，工作区、issue、评论、聊天、文档内容完整。
6. 桌面端在全新用户目录下能连上自有后端（验证 `desktop.json` 或构建期默认值）。
7. 移动端能登录并收发消息（验证构建期 API 地址）。
8. daemon 能注册、领任务、回报结果；断网重连正常。
9. agent 指向本地模型网关时，一个最小任务能跑完并回报。
10. 备份任务失败时能收到告警（而不是只有日志）。

---

## 14. 决策记录（Q1–Q10 已拍板）

### 14.1 决定与不再考虑的分支

全部采用原推荐默认值，逐条记录如下；「不再考虑」列写明因此关闭的分支，后续不再重复讨论。

| 编号 | 问题 | 已定 | 因此不再考虑 |
| --- | --- | --- | --- |
| Q1 | 部署形态 | 内网可达：自有域名 + 反向代理，局域网内多设备访问 | 公网直接暴露（D1-C）；「仅本机」只作临时降级，不单独规划 |
| Q2 | 登录方式与邮件通道 | 邮箱验证码为唯一登录方式，邮件走自建或自有 SMTP | Google 登录作为正式入口；长期依赖 Dev 打印验证码 |
| Q3 | 密码登录 / OIDC | 本轮不做，等出现真实多人需求 | 现在投入密码登录（D2-B）或 OIDC（D2-C） |
| Q4 | 域名结构 | 两个子域：`api.` 与 `app.`，`wsUrl` 为 `wss://api.<domain>/ws` | 单域同源部署（省 cookie 与回调配置的那条路） |
| Q5 | 机密字段加密 | 过渡：明文 + 磁盘加密 + 风险登记；目标态：本地主密钥 provider（D4-B） | KMS 兼容端点（D4-A）；长期明文 |
| Q6 | 备份 | 另一台机器，7 日 + 4 周，`pg_dump` + 附件卷 + 密钥成套 | 仅本机快照；没有恢复演练的备份 |
| Q7 | 客户端更新 | 桌面/移动手动分发；CLI 走自有静态镜像 | 桌面应用内自动更新（D6-B）；移动端「服务器地址」设置页（D6-B）；CLI 仓库路径可配置（D6-C） |
| Q8 | 模型 | 每 agent `custom_env` 指向本地网关试点，云模型记为已知例外 | 平台级模型配置（D7-C）；把「模型立即全本地」当上线门槛 |
| Q9 | 文档站与品牌清理 | 延后；先接受帮助入口为空，只清理 429 响应里的上游链接 | 本轮部署自建文档站；本轮做 robots/sitemap 清理 |
| Q10 | 导出 | 延后；先文档化保留期与删除范围 | 本轮实现全量导出与保留期执行（D9-B） |

### 14.2 需要你提供（我无法代办）

| 项 | 用在哪 | 缺了会怎样 |
| --- | --- | --- |
| 域名 + DNS 解析权（`api.` / `app.`） | D1、D3 | 定不出 `apiUrl`/`wsUrl`/`appUrl`，登录跳转与邀请链接都会错 |
| 服务器（或本机）与可开放端口 | D1 | 只能停在「仅本机」降级形态，移动端与其它设备进不来 |
| TLS 证书（公网 CA 或内部 CA） | D1 | 桌面/移动/浏览器会因证书失败拒绝连接，WS 也建不起来 |
| 邮件发送通道（SMTP 主机/端口/账号/发件人） | D2-A | 邮箱验证码登录不可用，等于没有登录方式 |
| 备份介质与容量 | D5 | 只能做本机快照，不满足可恢复性要求 |
| （可选）本地模型网关地址 | D7 | agent 只能用云模型，模型流量仍是已知例外 |
| （可选）静态托管空间 | D6、D8 | 只能手动分发安装包，没有文档站 |
| （移动端）Apple 开发者签名 | D6 | 移动端停留在开发构建，无法长期安装 |

### 14.3 已有默认处理、暂不阻塞

- 备份介质的具体厂商与路径：按 Q6 口径先落地，选型随时可换。
- 文档站内容来源：Q9 延后期间 `links.docs` 留空，帮助入口隐藏，不报错。
- 密钥轮换周期：D4-B 实施时再定；当前先保证密钥与数据成套备份。
- 多副本与 Redis：单机不需要，扩容时再引入，不影响上述任何决定。
