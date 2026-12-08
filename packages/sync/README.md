# @agnostic/sync

`.ag/` is what a user maintains. This package plans what that means on disk: which files `agn init`
creates, and what `agn sync` renders from `instructions.md`, from `mcp.yaml` and from `.ag/workflows/`.

- `planInit` and `planSync` are pure: file contents in, a list of writes out. The file layers
  (`init-files.ts`, `sync-files.ts`) only read and write what a plan names.
- The target table is two rows (ADR 017): `AGENTS.md` carries the generated text, `CLAUDE.md` is
  the generated header plus Claude Code's own `@AGENTS.md` import.
- `mcp.yaml` becomes one entry per server in `.mcp.json`, `opencode.json` and a per-repo block of
  `~/.codex/config.toml` (`mcp-claude.ts`, `mcp-opencode.ts`, `mcp-codex.ts`, `mcp-plan.ts`). agn
  owns the entries it names and nothing else: the two JSON files are merged by entry name, and the
  Codex block is bounded by markers.
- A workflow's roles render to `<agentsDir>/<role>.md` and `<commandsDir>/<workflow>.md` for each
  `WorkflowTarget` the caller passes (`workflow-files.ts`, `workflow-plan.ts`). The roles arrive
  resolved to profiles, and the targets come from the registry: both are the daemon's job.
- The header marks a file as agn's - on line 1, or on the first line under a front-matter block. A
  target without it is overwritten only when it already holds what sync would write below it;
  otherwise the plan says `conflict`.

It is not: HTTP, the ledger, git, or anything harness-specific beyond the target table. Deciding
when to sync, and turning a refusal into a status code, is the daemon's job.
