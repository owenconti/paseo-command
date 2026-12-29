# Move thread

Install on both trusted hosts running Paseo 0.23 or newer.

```sh
paseo plugin install github:owenconti/paseo-command:plugins/thread-move
```

Open a conversation in Command and choose **Move to another host…** from its header or ⌘K. Or ask “Move this thread to diagonal-lab-1”. The agent tool can propose a destination for its own thread for ten minutes. Review or dismiss the request when its turn finishes. No agent tool can approve the move.

## What moves

Command uses each daemon’s management RPC to check the GitHub origin, relay a private Git bundle of missing commits, and reproduce staged, unstaged and non-ignored untracked files in a new Paseo worktree. Check the listed files for secrets before approving. No push occurs. Existing branches are never overwritten. A branch already in use or behind gets a new name at the requested commit. Resolve divergent branches first. The source checkout stays intact.

Both machines need Git, a named branch and matching registered checkouts. The transfer is limited to 300 changed files and 8 MiB of encoded Git data. Sparse checkouts, submodules, in-progress Git operations and assume-unchanged files are unsupported. Sync large changes manually. A failed move may leave a worktree or branch for inspection. Check the destination before retrying a timeout.

The destination plugin saves user and assistant text and move events in owner-only JSON files in its data directory. Each move reads up to 600 recent timeline entries and retains about a million characters across moves. The new provider session receives a smaller handoff with recent turns and decision excerpts. Attachments, tool traces, terminal sessions, forks and subagents stay on the source. The old agent is archived after the new agent confirms readiness. Deleting a saved JSON file removes those earlier messages from Command on that host. Plugin removal alone leaves its data in place.
