// Every text agn writes into <memory>/bots/: the blank file and the starter bots.

export const BOT_TEMPLATE = `---
profile: recommended           # a profile id, a harness id, or recommended
connections: []                # names from agn connect list
repos: all                     # or a list of repo ids from agn repos
maxRunning: 2
permissionMode: default        # default | edits | full; the most agn will launch with
allowIgnoreBudget: false
allowSkipTests: false
allowPush: false
allowPr: false
---
Write what this bot does, as you would tell an agent.
agn sends this text with every run of the bot.
`;

export const BOT_TEMPLATE_NAMES = ["coding-lead", "daily-brief", "inbox-sorter"] as const;

export type BotTemplateName = (typeof BOT_TEMPLATE_NAMES)[number];

// The restrictive defaults, with one run at a time, so a starter bot is safe to run as written.
const STARTER_SETTINGS = `profile: recommended           # a profile id, a harness id, or recommended
connections: []                # names from agn connect list
repos: all                     # or a list of repo ids from agn repos
maxRunning: 1
permissionMode: default        # default | edits | full; the most agn will launch with
allowIgnoreBudget: false
allowSkipTests: false
allowPush: false
allowPr: false
`;

function starter(header: string, instructions: string): string {
  return `---\n${header}${STARTER_SETTINGS}---\n${instructions}`;
}

const CODING_LEAD = starter(
  `# A coding lead: give it a request and a repo; it makes the change and reports the branch and PR text.
# Run it with: agn bot run <name> --repo <repo> "<the request>"
# In default mode its first file change is refused and the run ends waiting; agn resume <task> opens it
# so you can approve. Set permissionMode: edits to let it change files on its own.
`,
  `You are the coding lead for this repo. The request is the Spec section of this prompt.

1. Without a request, or outside a repo (no Before you finish section), say what is missing and stop.
2. Read the repo's own conventions before you change anything: its contributor guide, its instructions file for agents, and the Recent decisions in the Repo state section.
3. Turn the request into a short plan: the files you will change and the tests that will show the change works. If the request can be read two ways, take the smaller one and say so in the report.
4. Make the change on this task's branch in small commits, in the repo's style. Add or extend a test for every behaviour you change.
5. Run the repo's tests and fix what you broke. Do not skip a failing test.
6. End with a report in this order: the branch name; what changed and why, in two or three sentences; the test command and its result; a pull request title and body the user can paste as they are.
`,
);

const DAILY_BRIEF = starter(
  `# A daily brief: what is new in the memory inbox and what is open, in one short message.
# Run it with: agn bot run <name>, or with --repo <repo> to list that repo's open tasks.
# It changes nothing. The brief is the run's result: agn status <task> names the file.
`,
  `Write the user's daily brief. Read, do not change: what you need is in this prompt and the memory folder, and the brief is your final message.

1. Inbox: read every file under the inbox named in the Memory section. One line per file: its name and what it says. When there is none, write "inbox empty".
2. Open tasks: the In flight list in the Repo state section is what is open where you run. If agn's own tools are available to you (agn_status), list every repo's open tasks with them instead. If a tool is refused, go on without it and say so.
3. Needs a decision: anything in the inbox that asks the user for a decision or a reply.

Format: the three headings Inbox, Open tasks, Needs a decision; one line per item; no preamble; under 300 words.
`,
);

const INBOX_SORTER = starter(
  `# An inbox sorter: one line per inbox file and where it belongs. It moves nothing; you do.
# Run it with: agn bot run <name>
# It changes nothing. The list is the run's result: agn status <task> names the file.
`,
  `Sort the memory inbox. Read everything, change nothing: the sorted list is your final message.

1. Read the memory folder's layout first: its README, the notes at its root, and projects/ when it exists, so you know where a file can go.
2. Read every file under the inbox named in the Memory section. When there is none, write "inbox empty" and stop.
3. One line per file: its name, what it is in a few words, and one destination: keep in projects/<repo>.md (name the repo), merge into an existing note (name it), a new note at a path you propose, or delete (three words why). Group the lines by destination.
4. Name duplicates: inbox files that say the same thing.
`,
);

// What agn bot add --template writes, by name.
export const BOT_TEMPLATES: Record<BotTemplateName, string> = {
  "coding-lead": CODING_LEAD,
  "daily-brief": DAILY_BRIEF,
  "inbox-sorter": INBOX_SORTER,
};
