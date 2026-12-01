# AgentForge Studio — Beginner's User Manual

Welcome to **AgentForge Studio**! This guide explains every screen and button in plain, simple language so you can start running AI agent teams in minutes—even if this is your very first time working with multi-agent apps.

---

## Table of Contents

1. [What Is AgentForge Studio?](#1-what-is-agentforge-studio)
2. [Your First 2 Minutes (Zero Setup Quickstart)](#2-your-first-2-minutes-zero-setup-quickstart)
3. [Navigating the App (Left Sidebar & Top Bar)](#3-navigating-the-app-left-sidebar--top-bar)
4. [View-by-View Guide](#4-view-by-view-guide)
   - [Live Console](#41-live-console)
   - [Tool Approval Modal (Human-in-the-Loop)](#42-tool-approval-modal-human-in-the-loop)
   - [Sessions](#43-sessions)
   - [Teams](#44-teams)
   - [Agents & Memory Inspector](#45-agents--memory-inspector)
   - [Custom Skills](#46-custom-skills)
   - [Providers & Registered JS Tools](#47-providers--registered-js-tools)
   - [Run History](#48-run-history)
5. [Connecting Real Local Models (LM Studio, Ollama, llama.cpp)](#5-connecting-real-local-models-lm-studio-ollama-llamacpp)
6. [Quick Glossary & Troubleshooting](#6-quick-glossary--troubleshooting)

---

## 1. What Is AgentForge Studio?

Instead of asking just one AI assistant to do everything at once, **AgentForge Studio** lets you build a **team of specialist AI agents**—for example, a Project Manager, a Math Analyst, a Field Researcher, and an Operations Engineer—and watch them collaborate live.

Each building block works like a real workplace:

- **Providers**: Where the AI "brain" runs (a local app like **LM Studio** or **Ollama**, a cloud service like **OpenAI**, or the built-in **Fake LLM Simulator** for free offline testing).
- **Agents**: Individual team members, each with their own personality/instructions, chosen AI model, **Custom Skills** (playbooks), **JS Tools** (abilities like math or shell commands), and **Memories**.
- **Teams**: A group of agents working together in one of three styles (**Sequential**, **Hierarchical**, or **Autonomous**).
- **Sessions**: Project folders that keep related runs organized together.
- **Live Console & Run History**: Where you send tasks, watch multiple agents stream in parallel without mixing up their messages, approve sensitive actions, and replay past runs.

---

## 2. Your First 2 Minutes (Zero Setup Quickstart)

AgentForge Studio comes pre-loaded with ready-to-use agents, teams, skills, and the **Fake LLM Simulator**, so you can try everything right away without needing any API key:

1. Open the app (it starts on the **Live Console** view).
2. In the **Team** dropdown at the top, keep **Executive Analysis Squad (hierarchical)** selected.
3. Click one of the quick sample prompt buttons—for example, **Executive Cost & Tokyo Weather Brief**.
4. Click **Run Team** (or press `Enter`).
5. Watch what happens:
   - The **Project Manager** agent thinks and delegates subtasks to both **Math Analyst** and **Field Researcher**.
   - Both workers run side-by-side inside their own separate **Parallel Worker Streams** boxes so you can read each agent clearly.
   - When both finish, a **Project Manager · Synthesis** box appears and writes the final executive answer.
6. Next, try clicking **Host Disk Audit (Triggers HITL)** on the Autonomous team to experience the **Tool Execution Approval** popup!

---

## 3. Navigating the App (Left Sidebar & Top Bar)

On the left side of your screen is the main **Sidebar** (on smaller screens, click the menu icon in the top-left corner to open it):

| Sidebar Item | What You Do Here |
| :--- | :--- |
| **Live Console** | Run a team on a prompt, watch real-time streaming & parallel workers, and approve sensitive tools. |
| **Sessions** | Create project sessions, filter Active/Archived work, and inspect runs inside each session. |
| **Teams** | Build new teams or edit existing ones; choose how agents collaborate (Sequential, Hierarchical, Autonomous). |
| **Agents** | Create/edit agents, pick their AI provider & model, attach Skills & JS Tools, and manage **Memories**. |
| **Custom Skills** | Write or edit reusable Markdown playbooks (like the built-in **Software Testing & QA Verification** skill). |
| **Providers** | Connect LM Studio, Ollama, llama.cpp, OpenAI, or OpenRouter; discover downloaded models; sync JS tools. |
| **Run History** | Browse every past run across all teams and replay the exact step-by-step timeline. |

At the top of the screen:
- **Breadcrumb (`Workspace / <Page Name>`)**: Shows where you currently are.
- **Right Quick Button**: Shows **Stop Run** (red) while a team is actively running, or **Live Console** from any other view so you can jump back in one click.
- **Toast Notifications**: Small popups in the bottom-right corner confirm actions like saving an agent, fetching models, or deleting a session.

---

## 4. View-by-View Guide

### 4.1 Live Console

This is your mission control for running teams and watching them think and work in real time.

#### Top Configuration Bar
- **Team Dropdown**: Pick which team should handle your task. The badge next to it shows its mode (`hierarchical`, `sequential`, or `autonomous`).
- **Session Dropdown**: Choose which Session folder saves this run.
- **`+ New Session` Button**: Quickly create a new session inline without leaving the Live Console—type a name and click **Create** (or **Cancel**).
- **Status Indicator & `Clear` Button**: Shows **Streaming** while running or **Idle** when ready. Click **Clear** to wipe the current console view (saved runs remain safe in **Run History**).

#### Team Roster Strip & Sample Prompts
- Just below the top bar, you see colored pills for each team member showing their order/role (e.g., `(Supervisor)`) and which model they are using.
- **Sample Prompts**: One-click prompt buttons tailored to the selected team so you can test capabilities immediately—including **Testing Skill & Memory** and **Host Disk Audit (Triggers HITL)**.

#### Reading the Timeline Feed
As agents work, cards appear in chronological order:
- **Agent Stream Box**: Each agent run gets its own dedicated card with its avatar, name, `Streaming` badge (or `Completed · Xms` once finished), and status.
  - **Thinking Process**: Click to expand or collapse an agent's internal reasoning steps.
  - **Tool Calls**: Inline expandable cards inside the agent's box show tools used (like `calculate_math`, `get_weather`, `manage_notes`, `manage_memory`, or `load_skill`) along with inputs and outputs.
- **Parallel Worker Streams**: When a Supervisor asks two or more workers to help at the same time, they appear side-by-side in a two-column grid—each inside its own separate box—so tokens never jumble together.
- **Delegated Subtask / Handoff Cards**: Banner cards showing who delegated work to whom (`Project Manager → Math Analyst`) and what task was assigned.
- **Synthesis Box (`Agent Name · Synthesis`)**: After workers report back, the Supervisor opens a fresh synthesis card to combine everything into the final answer.
- **Peer Chat Bubbles**: In Autonomous teams, shows messages broadcast between teammates.
- **Final Response Banner**: Highlights the completed answer at the bottom of the run.

#### Prompt Input Bar
- Type your task in the text box at the bottom and press **Enter** (use `Shift + Enter` for a new line) or click **Run Team**.
- While running, the button turns into **Stop Run** so you can cancel at any moment.

---

### 4.2 Tool Approval Modal (Human-in-the-Loop)

Some tools can change files or run commands on your computer (for example, **`execute_bash`**). For safety, AgentForge Studio pauses the run whenever an agent tries to use one of these protected tools and opens the **Tool Execution Approval Required** popup.

Inside the modal, you will see:
1. **Who & What**: Which agent is asking (`Ops Engineer`) and which tool (`execute_bash`).
2. **Exact Arguments**: The exact JSON parameters (for example, `{"command": "df -h"}`) so you can inspect it before anything runs.
3. **Optional Guidance or Correction**: A text box where you can leave feedback if you deny the request (e.g., *"Use `ls -la` instead of deleting files"*).
4. **Two Action Buttons**:
   - **Approve & Execute**: Lets the tool run right now and continues the team run.
   - **Deny & Guide Agent**: Blocks the command and sends your guidance back to the agent so it can adjust its approach safely.

---

### 4.3 Sessions

Use **Sessions** to keep runs organized by project, experiment, or topic.

- **Left Column — Create / Edit Session & List**:
  - Fill in **Title**, pick a default **Team**, set **Status** (`active` or `archived`), and optionally add a **Description**, then click **Create Session** (or **Update Session** when editing).
  - Filter sessions with the **All / Active / Archived** tabs or the search box.
  - Each session card has three quick icon buttons:
    - **Play**: Opens this session directly in the **Live Console**.
    - **Edit (Pencil)**: Loads the session into the form on the left to rename or archive it.
    - **Delete (Trash)**: Removes the session.
- **Right Column — Session Runs & Trace Inspector**:
  - Click any session on the left to see all runs recorded under it.
  - Click **Run in Console** to launch new work in that session, or click any **Run #1, Run #2...** card to inspect its complete timeline trace right inside the Sessions view.

---

### 4.4 Teams

Use **Teams** to group agents together and decide how they collaborate.

- **Left Column — Assemble / Edit Team Form**:
  1. **Team Name** & **Description**: Give your team a clear name and purpose.
  2. **Orchestration Topology**: Choose one of three teamwork styles:
     - **Sequential (`sequential`)**: Agents run one after another like an assembly line (`Step 1 → Step 2 → Step 3`). Use the **Up / Down arrows** under *Pipeline Step Order* to arrange the sequence.
     - **Hierarchical (`hierarchical`)**: One agent acts as the manager (**Designate Supervisor** radio button), delegates subtasks (including in parallel), and writes the final summary.
     - **Autonomous (`autonomous`)**: Agents collaborate as equals in a group chat until one of them decides the goal is complete.
  3. **Guardrails**:
     - **Max Turns (`1–100`)**: Prevents infinite loops by capping total back-and-forth turns.
     - **Max Depth (`1–10`)**: Caps how many layers deep agents can delegate subtasks to each other.
  4. **Select Members**: Check the boxes for every agent you want on the team, then save with **Create Team** or **Save Team Changes**.
- **Right Column — Assembled Teams Catalog**:
  - Search teams by name, see their topology, turn limits, and member badges.
  - Click **Run** to jump straight to the Live Console with that team selected, **Edit** to modify it, or **Delete** to remove it.

---

### 4.5 Agents & Memory Inspector

Use **Agents** to design individual specialists and inspect what they remember.

#### Creating or Editing an Agent (Left Column)
1. **Agent Name & Role Description**: Name the agent (e.g., *QA Engineer*) and describe its specialty.
2. **LLM Provider & Model**:
   - Choose a **Provider** (such as `LM Studio (Local)`, `Fake LLM Simulator (Dev)`, or `OpenAI`).
   - Pick a model from the **Model** dropdown.
   - Click **`Fetch Models`** right next to the dropdown to scan LM Studio / Ollama / OpenAI for downloaded models immediately.
   - Want to type a model name manually? Toggle **`Enter Custom ID`** to type any model identifier.
3. **Reasoning Mode & Temperature**:
   - **Reasoning Mode** (`default`, `off`, `low`, `medium`, `high`): Controls how much "thinking" effort compatible models spend before answering.
   - **Temperature** (`0` to `2`): Lower values (e.g., `0.2`) make answers precise and consistent; higher values (e.g., `0.9`) make answers more creative.
4. **System Prompt Template**:
   - Write the agent's core instructions.
   - Use the three quick-insert placeholder buttons above the box:
     - **`+{{TEAM_PROTOCOL}}`**: Automatically injects rules for the current team's topology.
     - **`+{{AGENT_MEMORY}}`**: Automatically injects the agent's highest-priority saved memories before every run.
     - **`+{{AGENT_SKILLS}}`**: Automatically lists the agent's assigned Custom Skills.
5. **Assign Custom Skills**:
   - Check any skills this agent should know how to use.
   - If a skill recommends specific JS Tools that aren't checked yet, a helpful **`Attach N recommended tool(s)`** button appears so you can attach them in one click.
6. **Assign JS Tools**:
   - Check tools the agent is allowed to call (`calculate_math`, `get_weather`, `manage_notes`, `execute_bash`). Tools marked **`HITL`** will always ask for your approval before running.

#### Configured Agents Grid & Memory Inspector (Right Column)
- Browse your agents, edit them, delete them, or click **`Memories (N)`** on any agent card to open the **Memory Inspector** drawer/panel for that agent:
  - **Add Memory**: Write a memory sentence, pick a **Type** (`fact`, `preference`, or `lesson`), pick a **Scope** (`global` across all runs, `team:<id>`, or `session:<id>`), and set **Priority (`P1`–`P5`)** (`P5` is highest priority and loaded first).
  - **Search & Filter**: Filter by scope tabs (`All`, `Global`, `Team`, `Session`) or type keywords into the full-text search bar.
  - **Edit / Delete / Clear All**: Change a memory's priority from its dropdown, delete individual memories, or click **Clear All** to reset an agent's memory.

---

### 4.6 Custom Skills

**Custom Skills** are reusable Markdown instruction manuals (similar to SOPs or playbooks) that teach agents *how* to approach specialized work—without bloating their main system prompt unless needed.

- **Pre-Seeded Testing Skill (`testing_qa`)**: Comes ready with **Software Testing & QA Verification**, guiding agents through test planning, unit/integration verification, edge cases, and verification reports.
- **Left Column — Create / Edit Custom Skill**:
  - **`Load Testing Template`** button: Populates the form with a complete QA & Testing skill template you can customize right away.
  - **Display Name & Skill Slug**: Human-friendly name and short ID (e.g., `testing_qa`).
  - **Catalog Summary**: One-line summary shown to the agent in its skills list.
  - **Trigger Keywords**: Comma-separated words (e.g., `test, pytest, jest, qa, regression`). Whenever a user prompt contains one of these keywords, the skill automatically activates for that run! (Agents can also call `load_skill` anytime.)
  - **Instructions (Markdown)**: Step-by-step instructions, checklists, and output format rules.
  - **Recommended JS Tools**: Suggests tools (such as `execute_bash` or `manage_notes`) to pair with this skill.
  - **Active Checkbox**: Uncheck to temporarily disable a skill without deleting it.
- **Right Column — Custom Skills Library**:
  - Switch between **All** and **Active** skills, search by keyword/name, inspect Markdown previews, see which agents currently use each skill, and Edit or Delete skills.

---

### 4.7 Providers & Registered JS Tools

Use **Providers** to manage where your AI models live and verify what tools exist on disk.

#### Providers & Models
- **Left Column — Add / Edit LLM Provider**:
  - **Quick Presets**: One-click preset buttons fill in the right defaults for **LM Studio**, **llama.cpp**, **Ollama**, **Fake Simulator**, **OpenAI**, and **OpenRouter**.
  - **Provider Type / Dialect**: `openai_compatible` (works with LM Studio, Ollama, llama.cpp, OpenAI, OpenRouter), `gemini`, or `fake`.
  - **Base URL**: Endpoint address (e.g., `http://localhost:1234/v1` for LM Studio).
  - **API Key**: Stored safely encrypted on disk and shown masked after saving (not needed for local servers or the Fake Simulator).
  - **Registered Providers List**: Search and click any provider to manage its models, edit its settings, or delete it.
- **Right Column — Models for Selected Provider**:
  - **`Fetch Present Models`**: Connects to the provider (for LM Studio, checks `/api/v0/models` first so even **not-yet-loaded downloaded models** appear automatically, then falls back to `/v1/models`).
  - **Add Model Manually**: Enter a **Model ID**, optional **Display Name**, and **Context Length** to register any model manually.
  - **Models Table**: Shows every model ID, name, context length, and whether it was `discovered` or added `manual`, with Edit and Delete controls.

#### Registered JS Tools Card
- Located on the **Providers** view, this card lists every `.js` tool loaded from `src/tools/` (`calculate_math`, `get_weather`, `manage_notes`, `execute_bash`), showing whether each requires `HITL` approval.
- If you add a new `.js` tool file into `src/tools/`, click **`Sync Disk Tools`** to register it immediately without restarting the server.

---

### 4.8 Run History

Use **Run History** to review past team executions at any time:

- **Left Column — Recorded Runs**:
  - Filter by **Team** using the dropdown or click **Refresh**.
  - Each card shows the run ID, status badge (`completed`, `running`, `cancelled`, `failed`), turn count, timestamp, and prompt preview.
  - Click the trash icon to remove old runs you no longer need.
- **Right Column — Replay Viewer**:
  - Selecting any run replays its full execution trace—including parallel worker boxes, thinking processes, tool inputs/outputs, handoffs, and final response—exactly as it happened live.

---

## 5. Connecting Real Local Models (LM Studio, Ollama, llama.cpp)

Want to run everything privately on your own computer?

1. **Start your local server** (for example, open **LM Studio** → go to the **Developer / Local Server** tab → click **Start Server** on port `1234`).
2. In AgentForge Studio, open **Providers** and select **LM Studio (Local)** (or **Ollama** / **llama.cpp**).
3. Click **`Fetch Present Models`**. Your downloaded models appear in the table automatically!
4. Go to **Agents**, select an agent (like **Project Manager** or **Math Analyst**), switch its **LLM Provider** to **LM Studio (Local)**, pick your model from the **Model** dropdown, and click **Save Changes**.
5. Head back to **Live Console** and run your team!

> **Tip for Multi-Agent Local Runs**: Smaller models (`7B–14B`) work best in **Sequential** mode or with clear, structured prompts; larger reasoning or tool-calling models (`14B+`, Qwen/Llama/Mistral tool-calling variants) handle **Hierarchical** parallel delegation (`ask_agent`) most reliably.

---

## 6. Quick Glossary & Troubleshooting

| Term | Plain-English Meaning |
| :--- | :--- |
| **Token / Streaming** | AI models generate answers a few characters/words at a time ("tokens") so you see progress immediately instead of waiting for the entire response. |
| **HITL (Human-in-the-Loop)** | A safety pause where the AI must get your explicit click on **Approve & Execute** before running sensitive actions like shell commands. |
| **Scope (Memory)** | Controls *where* a memory applies: **Global** (everywhere), **Team** (only in one team), or **Session** (only in one project session). |
| **Skill vs. Tool** | A **Tool** is an action an agent can run (like calculating math or running a shell command). A **Skill** is a written playbook teaching the agent *how* and *when* to work cleanly. |

### Common Issues & Quick Fixes
- **"Fetch Present Models" didn't find any LM Studio models**:
  Make sure LM Studio's **Local Server** is started (default `http://localhost:1234`) and that at least one model is downloaded in LM Studio.
- **A Hierarchical team won't save or run**:
  Make sure one of the selected members has the **Supervisor** radio button selected in **Teams**.
- **My run looks paused in the middle**:
  Check if the **Tool Execution Approval Required** popup is waiting for your click (or check **Live Console** if you navigated away while `execute_bash` was triggered).
- **An agent didn't use a skill's recommended tool**:
  Open **Agents**, edit that agent, check the skill, and click **`Attach recommended tool(s)`** to ensure the tool is enabled for that agent too.
