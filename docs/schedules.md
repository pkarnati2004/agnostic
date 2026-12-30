# Schedules: bot runs that start on their own

Write the bot once with `agn bot add <bot>`. Then run `agn schedule add <bot> --daily 08:30`, and agnd starts a run of the bot every day at 08:30. `agn schedule list` shows each schedule, when it runs next, and the problem that stops it when there is one. A scheduled run is an ordinary bot run: it has the bot's limits, it shows in `agn status`, and its final message is saved as `result.md`. See [bots.md](bots.md).

Schedules fire only while agnd is running on a machine that is awake. `agn daemon status` says whether it is running; `agn daemon install` starts agnd at login and restarts it after a crash (see [Run it as a service](setup.md#run-it-as-a-service)).

The workspace's Schedules tab lists, adds, pauses, resumes, runs and removes schedules too; see [Schedules](workspace.md#schedules).

## Triggers

A schedule has exactly one trigger:

| Trigger | Flags | When the bot runs |
|---|---|---|
| Daily | `--daily HH:MM`, `--weekdays mon,tue`, `--catch-up` | Every day at `HH:MM` in the daemon's local time. `--weekdays` limits the days; the days are `mon`, `tue`, `wed`, `thu`, `fri`, `sat` and `sun`. `--catch-up` runs once when agnd starts after a missed time |
| Interval | `--every <N>m` or `--every <N>h` | Every N minutes or hours, from 1m to 24h. The first run is one interval after the schedule is added |
| Folder | `--watch <folder>`, `--quiet <wait>`, `--gap <wait>` | When the folder changes and then stays unchanged for the quiet period. `--quiet` defaults to `30s`. `--gap`, default `5m`, is the least time after a run ends before the next |

`--repo <repo>` runs each run in a new worktree of that repo, as `agn bot run --repo` does. `--prompt "<text>"` is added to the bot's instructions on every run.

`agn schedule pause <id>` stops a schedule firing, and `agn schedule resume <id>` starts it again. `agn schedule remove <id>` deletes it. To change a schedule, remove it and add a new one.

## Local time

A daily time is in the daemon's local time zone. On the day clocks go forward, a time that does not exist still fires: a `--daily 02:30` fires at 03:30 in most zones, the same instant 02:30 would have been before the change. On the day clocks go back, a time that occurs twice fires once, at the first. An interval counts elapsed time and does not change with the clocks.

## One run per bot at a time

A schedule starts no run while the bot has a run open, whoever started it. A daily or interval time that comes while a run is open is skipped and recorded, never queued. The schedule fires again at its next time. `agn schedule run-now <id>` is yours: it starts a run now, paused or not, and is refused only by the bot's `maxRunning`, as `agn bot run` is.

## Missed runs

A schedule's time can pass while agnd is stopped or the machine is asleep. When agnd next checks, a time within one hour runs late. A time more than one hour ago is missed:

- A daily schedule runs nothing, unless it has `--catch-up`. With `--catch-up` it runs once, however many times it missed.
- An interval schedule runs nothing and starts counting again from that moment.

`--catch-up` works with `--daily` only.

## Folder triggers

A watch looks at every file and folder under the watched folder. A file or folder whose name starts with `.` is ignored at every depth, so `.git` and `.DS_Store` start no run. Each change restarts the quiet period, and the bot runs once the folder has been unchanged for the whole of it.

A change while the bot has a run open, or within the gap after the last run ends, starts no run. This includes the bot's own writes to the folder, and also yours. A change in that window is dropped, not kept for later. It is not recorded: `agn schedule list` shows nothing, and the daemon log has one line.

When the watched folder is removed, agnd checks it every 10 seconds, and the schedule shows `problem: watch path missing` until the folder is back. The watch keeps checking every 10 seconds until the schedule is paused and resumed, or agnd restarts.

On macOS, a folder created right before the schedule is added can count as a change. So `mkdir inbox && agn schedule add <bot> --watch inbox` may run the bot once after the quiet period.

The folder must exist, and it cannot be agn's own state folder (`~/.agnostic` by default) or a folder inside it.

## When a schedule cannot run

A schedule whose bot file is removed or invalid, or whose repo is closed or removed, stays. Each time it fires, agnd records the skip and starts no run. `agn schedule list` shows the problem in the state column, and `agn doctor` prints it on the schedule's line:

```
schedule: s4k8m2pqrs daily every 1h problem: bot missing
```

Nothing pauses or removes the schedule on its own. When the bot file is back, the next fire runs. `agn schedule remove <id>` deletes the schedule.

`agn doctor` prints one line per schedule: the next time it runs, `paused`, `on change` for a folder trigger, or its problem.
