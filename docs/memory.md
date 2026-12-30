# Memory: a folder of notes every repo task reads

Run `agn memory init` to create a memory folder at `~/agnostic-memory`. To use a folder you already have, run `agn memory init <path>`. agn records the folder as `memory.path` in `~/.agnostic/config.yaml` and names it in the launch prompt of every repo task.

## Layout

```
agnostic-memory/
  README.md              # what the folder is; written only when absent
  inbox/                 # the only place an agent may write
  bots/                  # bot definitions
  skills/                # skills, one folder each
  projects/<repo>.md     # optional: notes for one repo; you create projects/
```

`agn memory init` creates the folder, `inbox/`, `bots/` and `skills/`, and writes `README.md` when there is none. On an existing folder it adds only the entries that are missing. It changes no file that is already there, and it prints `created` or `kept` for each entry. Run it again at any time. A path that is a file is refused.

`bots/` holds one file per bot; [bots.md](bots.md) describes the file and how to run one.

`projects/<repo>.md` is keyed on the repo's name, as `agn repos` prints it. agn does not create `projects/`.

## What a task reads and writes

When a task starts in a registered repo, its prompt has a `## Memory` section. The section names the folder and gives the agent one rule:

- Read anything in the folder.
- Write only new files under `inbox/`.
- Change nothing else in the folder.

When `projects/<repo>.md` exists for the task's repo, the section also carries that file's text, as written. The file is read at each launch, so an edit counts from the next task.

When no folder is set, or the folder is not on disk, the prompt has no `## Memory` section.

You review `inbox/`: move what is worth keeping into `projects/` or another note, and delete the rest.

## The write rule is not a sandbox

The rule is an instruction in the prompt. agn does not block a write. The agent's own permission settings are the second rule: Claude Code's permissions, Codex's sandbox and approval settings, or the equivalent in another agent. A git repo in the folder shows any change an agent made outside `inbox/`, and lets you revert it.

## Syncing

The folder is plain Markdown. To use it on more than one machine, make it a git repo, or put it in any folder sync you already use. agn does not sync it. Obsidian opens the folder as a vault; nothing here needs Obsidian.

## Finding the folder

`agn memory path` prints the folder agn uses. When none is set it exits 1 and says to run `agn memory init`. Running `agn memory init <other path>` switches to another folder and prints the one it replaced.

The workspace's Memory tab lists, edits, and moves the folder's Markdown files; see [Memory](workspace.md#memory). It lists `.md` files only, skips dot-named folders such as `.obsidian` and `.git` and any `node_modules`, does not follow a linked folder, refuses to overwrite a file changed since it was opened, and shows or saves files up to 1 MiB.
