import * as fs from "node:fs";
import * as cp from "node:child_process";
import * as crypto from "node:crypto";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { tmpdir } from "node:os";

export type Snapshot = {
  branch: string;
  head: string;
  digest: string;
  files: string[];
};
export type Patch = Snapshot & {
  staged: string;
  unstaged: string;
  untracked: string[];
};
export type Base = { heads: string[]; present: boolean };
export type Transfer = Patch & { bundle?: string };

export type Params = {
  action: "inspect" | "base" | "export" | "import" | "apply";
  repo: string;
  head?: string;
  heads?: string[];
  present?: boolean;
  digest?: string;
  branch?: string;
  input?: Transfer;
};

// Git runs only in a daemon-resolved checkout. No pushes, resets, shell
// interpolation, or writes to the source index. Bundle prerequisites are
// commits the destination already has and this checkout can verify.
export function moveGit(cwd: string, params: Params) {
  const { action, repo, input } = params;
  const dir = fs.mkdtempSync(resolve(tmpdir(), "paseo-move-"));
  const limit = 8 * 1024 * 1024;
  function fail(message: string): never {
    throw Error(message);
  }
  function run(args: string[], ok = [0], input?: Buffer) {
    const r = cp.spawnSync("git", ["--no-optional-locks", ...args], {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" },
      input,
      timeout: 25000,
      maxBuffer: limit,
    });
    if (r.error || r.status === null || !ok.includes(r.status))
      fail(
        "Git could not " +
          args[0] +
          ". Check the checkout, local changes and transfer size.",
      );
    return r;
  }
  const git = (...args: string[]) => run(args).stdout.toString().trim();
  const exists = (ref: string) =>
    run(["rev-parse", "--verify", "--quiet", ref], [0, 1]).status === 0;
  const sha = (value: string) => /^[0-9a-f]{40}$/.test(value);
  const hash = (value: unknown) =>
    crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
  const b64 = (bytes: Buffer) => bytes.toString("base64");
  const check = () => {
    const url = git("remote", "get-url", "origin");
    const m = url.match(
      /^(?:(?:https?|ssh|git):\/\/(?:[^@/]+@)?|[^@/]+@)?github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i,
    );
    if (!m || m[1].toLowerCase() !== repo || git("rev-parse", "--show-prefix"))
      fail("The checkout root or origin no longer matches this project.");
  };
  function snapshot(originalBranch?: string) {
    const head = git("rev-parse", "HEAD"),
      branch = git("branch", "--show-current");
    if (!sha(head) || !/^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,149}$/.test(branch))
      fail("Switch to a named branch with a supported name before moving.");
    if (
      [
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
        "rebase-merge",
        "rebase-apply",
        "sequencer",
      ].some((f) =>
        fs.existsSync(resolve(cwd, git("rev-parse", "--git-path", f))),
      ) ||
      git("ls-files", "-u") ||
      /^160000 /m.test(git("ls-files", "--stage")) ||
      /^[a-zS] /m.test(git("ls-files", "-v"))
    )
      fail(
        "Finish Git operations first. Submodules, sparse and assume-unchanged checkouts cannot be moved.",
      );
    const raw = run([
      "status",
      "--porcelain=v1",
      "-z",
      "--no-renames",
      "-uall",
      "--ignore-submodules=none",
    ]).stdout;
    const files = raw.toString().split("\0").filter(Boolean);
    if (files.length > 300 || raw.toString().includes("\ufffd"))
      fail(
        "Too many changes or unsupported file names. Commit the changes first.",
      );
    const opts = [
      "--binary",
      "--full-index",
      "--no-renames",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--src-prefix=a/",
      "--dst-prefix=b/",
    ];
    const diff = (...args: string[]) =>
      b64(run(["diff", ...opts, ...args]).stdout);
    const staged = diff("--cached", "HEAD"),
      unstaged = diff();
    let size = staged.length + unstaged.length;
    const untracked = files
      .filter((s) => s.startsWith("?? "))
      .map((s) => {
        const name = s.slice(3),
          st = fs.lstatSync(resolve(cwd, name));
        if (!st.isFile() && !st.isSymbolicLink())
          fail("Only regular files and symlinks can be moved.");
        const patch = b64(
          run(["diff", "--no-index", ...opts, "--", "/dev/null", name], [1])
            .stdout,
        );
        if ((size += patch.length) > limit)
          fail("Changes are too large. Commit or sync them first.");
        return patch;
      });
    // A clean/smudge filter (including LFS) can make equal patches produce
    // different file contents. Compare the actual worktree bytes as well.
    const contents = files.map((row) => {
      if (row[0] === "D" || row[1] === "D") return null;
      const path = resolve(cwd, row.slice(3));
      const st = fs.lstatSync(path);
      if (st.isSymbolicLink()) return hash(fs.readlinkSync(path));
      if (!st.isFile() || st.size > limit)
        fail("Commit or sync large and special files before moving.");
      return crypto
        .createHash("sha256")
        .update(fs.readFileSync(path))
        .digest("hex");
    });
    const data = { head, branch, files, staged, unstaged, untracked };
    return {
      ...data,
      digest: hash({ ...data, branch: originalBranch ?? branch, contents }),
    };
  }
  function perform() {
    check();
    if (action === "inspect") {
      const { head, branch, files, digest } = snapshot();
      return { head, branch, files, digest };
    }
    if (action === "base") {
      if (!sha(params.head!)) fail("Invalid commit.");
      const heads = git(
        "for-each-ref",
        "--sort=-committerdate",
        "--count=64",
        "--format=%(objectname)",
        "refs/heads",
        "refs/remotes/origin",
      )
        .split("\n")
        .filter(sha);
      return { heads, present: exists(params.head + "^{commit}") };
    }
    if (action === "export") {
      const data: Transfer = snapshot();
      if (data.digest !== params.digest)
        fail("Local changes have changed. Review the files again.");
      if (!params.present) {
        const exclusions = params
          .heads!.filter(sha)
          .filter((h) => exists(h + "^{commit}"))
          .map((h) => "^" + h);
        if (!exclusions.length)
          fail(
            "No common Git history found. Fetch the repository on the destination first.",
          );
        const path = dir + "/commits";
        run(["bundle", "create", path, "HEAD", ...exclusions]);
        if (fs.statSync(path).size > limit)
          fail("The private bundle is too large. Sync commits manually first.");
        data.bundle = b64(fs.readFileSync(path));
      }
      return data;
    }
    if (action === "import") {
      const { head, branch, bundle } = input!;
      if (!sha(head) || !/^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,149}$/.test(branch))
        fail("Invalid Git reference.");
      if (bundle) {
        fs.writeFileSync(dir + "/commits", Buffer.from(bundle, "base64"));
        git("bundle", "verify", dir + "/commits");
        git("bundle", "unbundle", dir + "/commits");
      }
      if (!exists(head + "^{commit}"))
        fail("The destination is missing the requested commit.");
      const ref = "refs/heads/" + branch;
      if (
        exists(ref) &&
        git("rev-parse", ref) === head &&
        !git("worktree", "list", "--porcelain")
          .split("\n")
          .includes("branch " + ref)
      )
        return { branch };
      if (
        exists(ref) &&
        run(["merge-base", "--is-ancestor", ref, head], [0, 1]).status !== 0
      )
        fail("The destination branch has other commits. Reconcile it first.");
      const name = exists(ref) ? "move-" + randomUUID().slice(0, 8) : branch;
      git("branch", "--no-track", name, head);
      return { branch: name };
    }
    if (action === "apply") {
      const before = snapshot();
      if (
        before.branch !== params.branch ||
        before.head !== input!.head ||
        before.files.length
      )
        fail(
          "The new worktree has changed or is on the wrong commit. Check it before retrying.",
        );
      for (const [i, p] of [
        input!.staged,
        input!.unstaged,
        ...input!.untracked,
      ].entries()) {
        if (p)
          run(
            [
              "apply",
              "--binary",
              "--whitespace=nowarn",
              ...(i === 0 ? ["--index"] : []),
              "-",
            ],
            [0],
            Buffer.from(p, "base64"),
          );
      }
      const after = snapshot(input!.branch);
      if (after.digest !== input!.digest)
        fail(
          "The worktree did not reproduce the local changes exactly. The source is intact.",
        );
      return { ok: true };
    }
    fail("Unknown move step.");
  }

  try {
    const result = perform();
    if (JSON.stringify(result).length > limit)
      fail(
        "The private transfer exceeds 8 MiB. Sync large changes manually first.",
      );
    return result;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
