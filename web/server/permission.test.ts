import assert from "node:assert/strict";
import { test } from "node:test";
import { permissionResponse } from "./daemon";

const request = {
  id: "ask", kind: "question",
  input: { original: ["daemon"], questions: [{ header: "Choose", question: "Where?", options: [{ label: "Here" }] }] },
  actions: [{ id: "approve", behavior: "allow" }, { id: "reject", behavior: "deny" }],
};

test("permission replies keep the daemon’s input, rechecking current actions and answer keys", () => {
  const answers = { Choose: "Here" };
  assert.deepEqual(permissionResponse(request, { behavior: "allow", answers, input: { original: ["other"] } }), {
    behavior: "allow", updatedInput: { ...request.input, answers },
  });
  assert.deepEqual(permissionResponse(request, { behavior: "deny", actionId: "reject", answers }), {
    behavior: "deny", selectedActionId: "reject", message: "Denied by user",
  });
  assert.deepEqual(permissionResponse(request, { behavior: "allow", actionId: "approve" }), {
    behavior: "allow", selectedActionId: "approve",
  });
  assert.throws(() => permissionResponse(request, { behavior: "unknown" }), /Invalid decision/);
  assert.throws(() => permissionResponse(request, { behavior: "allow", actionId: "reject" }), /action changed/);
  assert.throws(() => permissionResponse(request, { behavior: "allow", actionId: "gone" }), /Unknown action/);
  assert.throws(() => permissionResponse({}, { behavior: "allow", answers }), /no questions/);
  for (const invalid of [[], false, { Other: "Here" }, { Choose: 1 }, { Choose: "a".repeat(10001) }])
    assert.throws(() => permissionResponse(request, { behavior: "allow", answers: invalid }), /Invalid answers/);
});
