import { test } from "node:test";
import assert from "node:assert/strict";
import { monitoredProjects, projectRepo, sanitizeHQConfig, sanitizeHQConfigs } from "./hqConfig";

test("sanitizeHQConfig validates bounds, deduplicates linkedProjects, and rejects corrupt values", () => {
  assert.equal(sanitizeHQConfig(null), null);
  assert.equal(sanitizeHQConfig([]), null);
  assert.deepEqual(
    sanitizeHQConfig({
      linkedProjects: ["prj_a", " prj_a ", "", "srv_1|prj_b", 42],
      instructions: "  Focus on tests. ",
      profile: "fast-claude",
      thinking: "high",
      mode: "plan",
    }),
    {
      linkedProjects: ["prj_a", "srv_1|prj_b"],
      instructions: "Focus on tests.",
      profile: "fast-claude",
      thinking: "high",
      mode: "plan",
    },
  );
  assert.deepEqual(sanitizeHQConfigs({ "prj_hq": { linkedProjects: ["srv_1|prj_a"] }, "": { instructions: "bad" } }), {
    prj_hq: { linkedProjects: ["srv_1|prj_a"] },
  });
});

test("monitoredProjects auto-matches same Git repo across hosts and merges explicit linkedProjects", () => {
  const projects = [
    { projectId: "prj_hq", host: undefined },
    { projectId: "prj_diag_local", host: undefined },
    { projectId: "prj_diag_remote", host: "lab-1" },
    { projectId: "prj_other", host: "lab-1" },
  ];
  const workspaces = [
    { projectId: "prj_diag_local", host: undefined, repo: "diagonal-hq/diagonal" },
    { projectId: "prj_diag_remote", host: "lab-1", repo: "Diagonal-HQ/Diagonal" },
    { projectId: "prj_other", host: "lab-1", repo: "acme/other" },
  ];
  // Auto-match across hosts when repo matches.
  assert.equal(projectRepo(projects[1], workspaces), "diagonal-hq/diagonal");
  const auto = monitoredProjects(projects[1], projects, workspaces);
  assert.deepEqual([...auto.keys].sort(), ["prj_diag_local", "prj_diag_remote@lab-1"]);
  assert.deepEqual([...auto.autoKeys], ["prj_diag_remote@lab-1"]);
  assert.deepEqual([...auto.linkedKeys], []);

  // Hub repo (no repo match of its own) explicitly linking both local and remote diagonal projects.
  const hub = monitoredProjects(projects[0], projects, workspaces, ["prj_diag_local", "prj_diag_remote@lab-1", "prj_hq"]);
  assert.deepEqual([...hub.keys].sort(), ["prj_diag_local", "prj_diag_remote@lab-1", "prj_hq"]);
  assert.deepEqual([...hub.linkedKeys].sort(), ["prj_diag_local", "prj_diag_remote@lab-1"]);
});
