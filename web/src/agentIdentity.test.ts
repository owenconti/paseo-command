import { test } from "node:test";
import assert from "node:assert/strict";
import { agentApiPath, agentClientId } from "./agentIdentity";

const remote = agentClientId("0ca161fd-4026-4b05-88be-20cd96711de1", "srv_bBKim4mfotpi");

test("a remote agent's client ID becomes its daemon ID and host", () => {
  assert.deepEqual(agentApiPath(`agents/${remote}/rename`, { name: "New" }), {
    path: "agents/0ca161fd-4026-4b05-88be-20cd96711de1/rename",
    body: { name: "New", host: "srv_bBKim4mfotpi" },
  });
});

test("an URL-encoded remote client ID is split too (renaming a remote agent)", () => {
  assert.deepEqual(
    agentApiPath(`agents/${encodeURIComponent(remote)}/rename`, {
      name: "New",
      host: "srv_bBKim4mfotpi",
    }),
    {
      path: "agents/0ca161fd-4026-4b05-88be-20cd96711de1/rename",
      body: { name: "New", host: "srv_bBKim4mfotpi" },
    },
  );
});

test("a local agent's ID is left alone", () => {
  assert.deepEqual(agentApiPath("agents/abc-123/rename", { name: "x" }), {
    path: "agents/abc-123/rename",
    body: { name: "x" },
  });
});
