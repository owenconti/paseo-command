import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  moveGit,
  type Snapshot,
  type Base,
  type Transfer,
} from "../server/git";

test("private Git move preserves HEAD, index, worktree and binary additions, leaving ignored files behind", (t) => {
  const root = mkdtempSync(join(tmpdir(), "move-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, "src"),
    dest = join(root, "dest"),
    work = join(root, "work");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.email=test@localhost",
        "-c",
        "user.name=test",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
  git(root, "init", "-b", "main", src);
  const repo = "acme/test",
    url = "git@github.com:acme/test.git";
  git(src, "remote", "add", "origin", url);
  writeFileSync(src + "/.gitignore", ".env\n");
  writeFileSync(src + "/file", "original");
  git(src, "add", ".");
  git(src, "commit", "-m", "base");
  git(root, "clone", src, dest);
  git(dest, "remote", "set-url", "origin", url);
  git(src, "switch", "-c", "feat/change");
  writeFileSync(src + "/file", "unpushed");
  git(src, "commit", "-am", "private");
  writeFileSync(src + "/file", "staged");
  git(src, "add", "file");
  writeFileSync(src + "/file", "unstaged");
  writeFileSync(src + "/.env", "private");
  writeFileSync(src + "/extra file", Buffer.from([0, 2, 4, 254]));
  const state = moveGit(src, { action: "inspect", repo }) as Snapshot;
  assert.deepEqual(state.files, ["MM file", "?? extra file"]);
  const base = moveGit(dest, {
    action: "base",
    repo,
    head: state.head,
  }) as Base;
  assert.equal(base.present, false);
  assert.throws(
    () => moveGit(src, { action: "export", repo, digest: "old", ...base }),
    /Review/,
  );
  const input = moveGit(src, {
    action: "export",
    repo,
    digest: state.digest,
    ...base,
  }) as Transfer;
  assert.ok(input.bundle);
  assert.throws(
    () => moveGit(dest, { action: "import", repo: "wrong/test", input }),
    /origin/,
  );
  const { branch } = moveGit(dest, { action: "import", repo, input }) as {
    branch: string;
  };
  assert.equal(branch, "feat/change");
  git(dest, "worktree", "add", work, branch);
  moveGit(work, { action: "apply", repo, branch, input });
  assert.deepEqual(moveGit(work, { action: "inspect", repo }), state);
  assert.equal(git(work, "show", ":file"), "staged");
  assert.equal(readFileSync(work + "/file", "utf8"), "unstaged");
  assert.deepEqual(
    readFileSync(work + "/extra file"),
    readFileSync(src + "/extra file"),
  );
  assert.equal(existsSync(work + "/.env"), false);
  assert.deepEqual(moveGit(src, { action: "inspect", repo }), state);
  assert.throws(
    () => moveGit(work, { action: "apply", repo, branch, input }),
    /changed/,
  );
  assert.notEqual(
    (moveGit(dest, { action: "import", repo, input }) as { branch: string })
      .branch,
    branch,
  );
});
