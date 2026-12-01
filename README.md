# AgentForge Studio

**AgentForge Studio** is a full-stack multi-agent orchestration workspace built with **React 19**, **Express 5**, **SQLite (`better-sqlite3` + FTS5)**, and **TypeScript**. It lets you configure local or cloud LLM providers, compose specialized AI agents with persistent scoped memories, markdown-based custom skills, and JavaScript tools, assemble teams across three orchestration topologies, stream concurrent worker execution live with isolated stream boxes, and enforce Human-in-the-Loop (HITL) approvals on sensitive tool calls.

> **New to AgentForge Studio?** Read the step-by-step **[User Manual (`USER_MANUAL.md`)](./USER_MANUAL.md)** for a beginner-friendly walkthrough of every view in the app.

---

## Table of Contents

1. [Key Features](#key-features)
2. [Orchestration Topologies](#orchestration-topologies)
3. [Architecture & Project Structure](#architecture--project-structure)
4. [Quick Start](#quick-start)
5. [Available Scripts](#available-scripts)
6. [Database Schema](#database-schema)
7. [API Reference](#api-reference)
8. [Pre-Seeded Workspace Data](#pre-seeded-workspace-data)
9. [Testing & Coverage](#testing--coverage)
10. [Security & Validation](#security--validation)
11. [Possible Improvements & Future Features](#possible-improvements--future-features)

---

## Key Features

- **Three Multi-Agent Orchestration Topologies**: Run teams in **Sequential** (pipeline), **Hierarchical** (supervisor delegation + parallel worker fan-out), or **Autonomous** (peer-to-peer group chat) mode with configurable `max_turns` and `max_depth` guardrails.
- **Isolated Parallel Worker Stream Boxes**: When a supervisor delegates tasks concurrently to multiple workers (`ask_agent`), each worker invocation is assigned a unique `executionId` and rendered inside its own dedicated stream card in a responsive side-by-side **Parallel Worker Streams** grid—eliminating interleaved token chatter.
- **Local & Cloud LLM Provider Management**:
  - Pre-seeded with **LM Studio (Local)**, **llama.cpp Server**, **Ollama (Local)**, and **Fake LLM Simulator (Dev)** (plus quick presets for **OpenAI** and **OpenRouter**).
  - **One-Click LM Studio Model Discovery**: Queries LM Studio's `/api/v0/models` (discovering both `loaded` and `not-loaded` downloaded models along with `context_length`) with automatic fallback to `/v1/models`.
  - Full CRUD for providers and per-provider model catalogs.
- **Persistent Scoped Agent Memories (SQLite FTS5)**:
  - Each agent has persistent memories scoped to `global`, `team:<id>`, or `session:<id>`, categorized as `fact`, `preference`, or `lesson`, and ranked by priority (`P1`–`P5`).
  - Automatic prompt hydration via `{{AGENT_MEMORY}}` plus a runtime `manage_memory` tool (`save`, `search`, `update`, `delete`) powered by SQLite FTS5 full-text search.
- **Markdown Custom Skills System (including `testing_qa`)**:
  - Reusable domain playbooks written in Markdown with `trigger_keywords`, `summary`, and `recommended_tools`.
  - Auto-activates matching skills per prompt or allows on-demand loading via the injected `load_skill` tool and `{{AGENT_SKILLS}}` catalog placeholder.
  - Pre-seeded with **Software Testing & QA Verification (`testing_qa`)**, **Incident Triage & Ops Runbook**, **Financial & Cost Modeling**, and **Executive Briefing Synthesis**, plus a one-click **Load Testing Template** in the UI.
- **Extensible Disk-Based JS Tools & HITL Approvals**:
  - Auto-discovers `.js` subclasses of `BaseTool` from `src/tools/` (`calculate_math`, `get_weather`, `manage_notes`, `execute_bash`).
  - Sensitive tools (`requiresApproval = true`, e.g., `execute_bash`) pause the run cleanly and prompt the user in an interactive **Tool Execution Approval Required** modal where they can approve or deny with corrective guidance.
- **Sessions & Full Run Trace Replay**:
  - Organize runs inside **Sessions** (`active` / `archived`), inspect recorded execution timelines, and replay every thinking token, parallel branch, tool call, handoff, and approval decision from persisted `events_log`.
- **Structured Terminal Logging & Request Tracing**:
  - Colorized server-side terminal logger (`logger.ts`) tracking HTTP latencies, provider model discovery, engine turn transitions, tool calls, HITL approvals, and errors.

---

## Orchestration Topologies

| Topology | How It Works | Best For |
| :--- | :--- | :--- |
| **`sequential`** | Executes team members strictly in `step_order`. Each step's final output is passed forward via shared context/blackboard to the next agent. | Fixed pipelines such as *Research → Analysis → Final Report*. |
| **`hierarchical`** | A designated Supervisor (`is_supervisor = true`) coordinates the run using `ask_agent` (blocking or `parallel: true` fan-out via `Promise.allSettled`) and `delegate_task` handoffs, then synthesizes worker findings into a final response. | Complex problems requiring dynamic planning, parallel sub-tasks, and executive synthesis. |
| **`autonomous`** | Peer-to-peer group collaboration where agents converse via `broadcast_message`, inspect shared blackboard state, and hand off control (`hand_off_to_agent`) until any member invokes `finish_team_task`. | Brainstorming, peer review, incident triage, and open-ended investigations. |

---

## Architecture & Project Structure

```text
├── server.ts                          # Express 5 + Vite dev middleware / static prod entrypoint (port 3000)
├── package.json                       # Scripts & dependencies (React 19, Express 5, Zod 4, SQLite)
├── .env.example                       # Environment variable template
├── data/agents.db                     # Local SQLite database (auto-created & seeded on boot)
├── src/
│   ├── App.tsx                        # Dark-mode workspace shell, left sidebar navigation, global toasts
│   ├── types.ts                       # Shared frontend TypeScript contracts
│   ├── utils/
│   │   └── timelineReducer.ts         # Deterministic SSE / replay reducer isolating streams by executionId
│   ├── components/
│   │   ├── LiveConsole.tsx            # Interactive run launcher, sample prompts, roster bar, live feed
│   │   ├── TimelineFeed.tsx           # Stream cards, Parallel Worker Streams grid, thinking/tool drawers
│   │   ├── ApprovalModal.tsx          # Interactive HITL approval / deny-with-guidance modal
│   │   ├── SessionsView.tsx           # Session CRUD + embedded session run trace inspector
│   │   ├── TeamsView.tsx              # Team CRUD, topology config, sequential ordering, supervisor picker
│   │   ├── AgentsView.tsx             # Agent CRUD, provider/model picker, skill/tool binding, Memory Inspector
│   │   ├── SkillsView.tsx             # Custom Skill Markdown editor, keyword triggers, testing template
│   │   ├── ProvidersView.tsx          # Provider CRUD, model catalog management, LM Studio discovery, JS tools
│   │   └── RunHistory.tsx             # Historical run browser & full timeline replay viewer
│   ├── tools/                         # Auto-discovered JS tools (subclasses of BaseTool)
│   │   ├── BaseTool.js
│   │   ├── BashTool.js                # Shell command runner (requiresApproval = true)
│   │   ├── CalculatorTool.js          # Safe arithmetic/math evaluator
│   │   ├── NotesTool.js               # Per-run shared blackboard notes
│   │   └── WeatherTool.js             # Deterministic / open-meteo weather lookup
│   └── server/
│       ├── db/database.ts             # SQLite initialization, WAL mode, schema + FTS5 triggers
│       ├── engine/TeamRunner.ts       # Multi-agent orchestration loop, parallel fan-out, HITL pause/resume
│       ├── llm/
│       │   ├── LLMClient.ts           # OpenAI-compatible & Gemini streaming client
│       │   └── FakeLLMClient.ts       # Deterministic multi-topology simulator for offline dev & tests
│       ├── models/Agent.ts            # Agent runtime: memory/skill hydration, tool execution, thinking parser
│       ├── routes/api.ts              # Zod-validated REST + SSE API router
│       ├── schemas/validation.ts      # Zod v4 request/payload schemas
│       ├── services/
│       │   ├── memoryService.ts       # Scoped memory CRUD & FTS5 search
│       │   ├── skillService.ts        # Skill CRUD, keyword matching, agent assignments
│       │   ├── providerModelDiscovery.ts # LM Studio /api/v0/models & /v1/models discovery
│       │   ├── seedDefaults.ts        # Idempotent workspace seeding (providers, agents, teams, skills)
│       │   ├── teamHydrator.ts        # Builds runtime Agent & TeamRunner instances from SQLite
│       │   └── toolRegistry.ts        # Scans src/tools/*.js and syncs schemas into SQLite
│       └── utils/
│           ├── crypto.ts              # AES-256-GCM encryption & secret masking for API keys
│           └── logger.ts              # Structured colorized terminal logger
└── tests/
    ├── api_and_db.test.ts             # REST endpoints, Zod 400 validation, SSE streaming, HITL cancel/approve
    ├── memories_and_skills.test.ts    # Scoped memories, FTS5 search, skill matching & testing_qa skill
    ├── orchestration.test.ts          # Sequential, hierarchical parallel fan-out, autonomous & recursion limits
    ├── timeline_reducer.test.ts       # Concurrent worker executionId isolation & replay parity
    ├── tools.test.ts                  # Disk tool sync & Calculator/Weather/Notes/Bash tool execution
    └── utils_and_models.test.ts       # Encryption, thinking-tag parsing, FakeLLMClient & Agent loop
```

---

## Quick Start

### Prerequisites

- **Node.js 22+** (built-in `node --test` runner with `--experimental-test-coverage` is used for tests)
- **npm**
- *(Optional)* Local inference server such as **LM Studio** (`http://localhost:1234`), **Ollama** (`http://localhost:11434`), or **llama.cpp** (`http://localhost:8080`), or a cloud API key (OpenAI / OpenRouter / Gemini). You can also test everything immediately with the built-in **Fake LLM Simulator**.

### Installation & Running

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables** *(optional — works out of the box with defaults)*:
   Copy `.env.example` to `.env` and adjust as needed:
   ```bash
   cp .env.example .env
   ```
   | Variable | Purpose | Default |
   | :--- | :--- | :--- |
   | `PORT` | HTTP server port | `3000` |
   | `ENCRYPTION_KEY` | 32+ char secret for AES-256-GCM provider API key encryption | Derived local fallback |
   | `GEMINI_API_KEY` | Gemini API key (if configuring a Gemini provider) | — |
   | `OPENAI_API_KEY` | Optional CLI demo key | — |
   | `OPENAI_BASE_URL` | Optional CLI demo OpenAI-compatible endpoint | `https://api.openai.com/v1` |
   | `DEFAULT_MODEL` | Optional CLI demo default model | `gpt-4o-mini` |
   | `PROVIDER_TYPE` | CLI demo provider mode (`fake` or `openai`) | `fake` |

3. **Start the development server** (Express + Vite middleware on port 3000):
   ```bash
   npm run dev
   ```
   Open **http://localhost:3000** in your browser.

4. **Production build & start**:
   ```bash
   npm run build
   npm start
   ```

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts `server.ts` via `tsx` with Vite SPA middleware on port `3000`. |
| `npm run build` | Builds the React frontend bundle into `dist/` with Vite. |
| `npm start` | Runs `server.ts` in production mode serving static assets from `dist/`. |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`). |
| `npm test` | Executes the full `node --test` suite in `tests/*.test.ts` with code coverage. |
| `npm run demo` | Runs the standalone CLI multi-agent demo (`src/demo.ts`). |
| `npm run clean` | Removes `dist` and `server.js` build artifacts. |

---

## Database Schema

AgentForge Studio stores all configuration and execution traces in SQLite (`data/agents.db`) using WAL mode and foreign key constraints:

- **`providers` & `provider_models`**: LLM provider endpoints, AES-256-GCM encrypted API keys, and cached/custom model definitions (`model_id`, `display_name`, `context_length`, `source`).
- **`tools`**: Active JS tool definitions synced from `src/tools/`, including JSON parameter schemas and `requires_approval` flags.
- **`agents` & `agent_tools`**: Agent system prompts, reasoning mode (`default`/`off`/`low`/`medium`/`high`), temperature, provider/model binding, and assigned JS tools.
- **`agent_memories` & `agent_memories_fts`**: Persistent per-agent memories with `scope`, `memory_type`, `importance` (`1`–`5`), synchronized via SQLite triggers into an `FTS5` virtual table for fast keyword lookup.
- **`skills` & `agent_skills`**: Reusable Markdown skills (`slug`, `name`, `summary`, `instructions_md`, `trigger_keywords`, `recommended_tools`, `is_active`) and many-to-many agent bindings.
- **`teams` & `team_members`**: Team topologies (`sequential`, `hierarchical`, `autonomous`), `max_turns`, `max_depth`, member `step_order`, and `is_supervisor` flags.
- **`sessions` & `team_runs`**: Logical workspaces (`active`/`archived`) grouping multi-agent runs, final outputs, turn counts, and complete JSON `events_log` arrays for lossless timeline replay.

---

## API Reference

All routes are mounted under `/api` and validated with Zod schemas:

| Resource | Endpoints |
| :--- | :--- |
| **Health** | `GET /api/health` |
| **Providers** | `GET /api/providers`, `GET /api/providers/:providerId`, `POST /api/providers`, `PUT/PATCH /api/providers/:providerId`, `DELETE /api/providers/:providerId` |
| **Provider Models** | `GET /api/providers/:providerId/models`, `POST /api/providers/:providerId/models`, `PUT/PATCH /api/providers/:providerId/models/:modelId`, `DELETE /api/providers/:providerId/models/:modelId`, `POST /api/providers/:providerId/models/fetch`, `GET /api/providers/:providerId/models/discover` |
| **JS Tools** | `GET /api/tools`, `GET /api/tools/:toolId`, `POST /api/tools/sync` |
| **Agents** | `GET /api/agents`, `GET /api/agents/:agentId`, `POST /api/agents`, `PUT/PATCH /api/agents/:agentId`, `DELETE /api/agents/:agentId` |
| **Agent Memories** | `GET /api/memories`, `GET /api/agents/:agentId/memories`, `POST /api/agents/:agentId/memories`, `PUT/PATCH /api/memories/:memoryId`, `DELETE /api/memories/:memoryId`, `DELETE /api/agents/:agentId/memories` |
| **Custom Skills** | `GET /api/skills`, `GET /api/skills/:skillId`, `POST /api/skills`, `PUT/PATCH /api/skills/:skillId`, `DELETE /api/skills/:skillId`, `PUT /api/agents/:agentId/skills` |
| **Teams** | `GET /api/teams`, `GET /api/teams/:teamId`, `POST /api/teams`, `PUT/PATCH /api/teams/:teamId`, `DELETE /api/teams/:teamId` |
| **Sessions** | `GET /api/sessions`, `GET /api/sessions/:sessionId`, `POST /api/sessions`, `PUT/PATCH /api/sessions/:sessionId`, `DELETE /api/sessions/:sessionId` |
| **Runs & HITL** | `POST /api/teams/:teamId/run` *(SSE stream)*, `POST /api/runs/:runId/approvals/:approvalId`, `POST /api/runs/:runId/approve`, `POST /api/runs/:runId/cancel`, `GET /api/runs`, `GET /api/runs/:runId`, `DELETE /api/runs/:runId` |

---

## Pre-Seeded Workspace Data

On first boot, `seedDefaultWorkspace` populates a ready-to-run workspace:

- **Providers**: `LM Studio (Local)`, `llama.cpp Server`, `Ollama (Local)`, `Fake LLM Simulator (Dev)`.
- **Agents**: `Project Manager` (`project_manager`), `Math Analyst` (`math_analyst`), `Operations Engineer` (`ops_engineer`), `Field Researcher` (`field_researcher`).
- **Custom Skills**:
  - `testing_qa` — **Software Testing & QA Verification** (with test plan, unit/integration verification, and regression guardrails)
  - `incident_triage` — **Incident Triage & Ops Runbook**
  - `cost_modeling` — **Financial & Cost Modeling**
  - `executive_briefing` — **Executive Briefing Synthesis**
- **Teams**:
  - **Executive Analysis Squad** (`hierarchical`)
  - **Research-to-Brief Pipeline** (`sequential`)
  - **Autonomous Operations Council** (`autonomous`)
- **Default Session**: **Executive Cost & Weather Brief** (`sess_executive_default`).

---

## Testing & Coverage

Run the automated test suite across orchestration, timeline stream isolation, tools, memories/skills, API/DB routes, and utilities:

```bash
npm test
```

Latest verified suite metrics:
- **33 passing tests across 22 suites** (`tests/api_and_db.test.ts`, `tests/memories_and_skills.test.ts`, `tests/orchestration.test.ts`, `tests/timeline_reducer.test.ts`, `tests/tools.test.ts`, `tests/utils_and_models.test.ts`)
- **~91.4% line coverage** and **~94.1% function coverage** across `src/**`.

---

## Security & Validation

- **Input Validation**: All API request bodies are strictly validated via **Zod v4** (`src/server/schemas/validation.ts`), returning structured `400` validation errors.
- **API Key Encryption**: Provider API keys are encrypted at rest in SQLite using **AES-256-GCM** (`src/server/utils/crypto.ts`) and returned masked (`sk-a••••1234`) in API responses.
- **HITL Tool Guardrails**: Dangerous tools like `execute_bash` require explicit user confirmation before execution, with run-level cancellation and approval timeouts.

---

## Possible Improvements & Future Features

Below are practical enhancements and architectural upgrades that can extend AgentForge Studio further:

### 1. Memory & Knowledge Capabilities
- **Semantic Vector + Hybrid Memory Search**: Combine existing SQLite FTS5 keyword search with local/cloud embeddings (via `/v1/embeddings` or `sqlite-vec`) for hybrid semantic recall.
- **Automated Post-Run Reflection**: Add an optional reflection pass at the end of a run that automatically extracts reusable `lesson` and `fact` memories for participating agents.
- **Document & Codebase RAG Ingestion**: Allow uploading PDFs, Markdown docs, or repositories into a session/team knowledge base tool.

### 2. Multi-Turn Sessions & Context Carry-Over
- **Conversational Session Threading**: Feed summarized outputs or prior turns from earlier runs inside the same Session into subsequent prompts so sessions behave as continuous long-running projects.
- **Editable Shared Blackboard Inspector**: Expose the per-run shared `notes` blackboard live in the UI alongside the timeline stream, with export to Markdown/JSON.

### 3. Skills, Tools & Ecosystem Interoperability
- **MCP (Model Context Protocol) Client Integration**: Connect external MCP servers so agents can dynamically mount third-party tools (GitHub, Postgres, Slack, Playwright, filesystem servers).
- **Skill File Sync (`agent-skills/*.md`) & Bundle Import/Export**: Mirror custom skills as editable `.md` files with YAML frontmatter on disk and support sharing Teams/Agents/Skills as portable JSON bundles.
- **Isolated Container / Sandboxed Execution**: Run `BashTool` commands inside Docker/Firecracker sandboxes or scoped working directories with configurable command allowlists.

### 4. Observability, Analytics & Evaluation
- **Token Usage, Latency & Cost Dashboard**: Track prompt/completion tokens, tok/sec for local models, and estimated dollar spend per agent, team, and session.
- **Live Server Log Drawer & Trace Exporter**: Stream structured server logs directly into an optional debug drawer and export OpenTelemetry (OTLP) / JSONL traces.
- **Automated Eval Harness & Benchmark Suites**: Run regression prompts across different models (e.g., comparing LM Studio quantized models vs. cloud models) and score responses using the `testing_qa` skill rubric.

### 5. Triggers, Collaboration & Deployment
- **Visual Node/DAG Team Builder**: Complement the Teams form with an interactive node graph showing sequential pipelines, supervisor-worker fan-out edges, and tool/skill badges.
- **Webhook, Cron & CLI Triggers**: Trigger team runs headlessly from GitHub webhooks, scheduled cron jobs, or CI/CD pipelines.
- **Multi-User Authentication & RBAC**: Add user accounts, role-based access control (Admin / Operator / Viewer), and per-user provider key isolation for shared team deployments.
