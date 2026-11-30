// SPDX-License-Identifier: MIT
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  CONTEXT,
  indexPullRequests,
  findRoot,
  tipsOf,
  affectedRoots,
  unarchivedFromEntries,
  verdictFor,
  evaluate,
  run,
} = require("./openspec-stack.cjs");

function pr(number, head, base, headSha = `sha${number}`) {
  return { number, headRefName: head, baseRefName: base, headSha };
}

// main <- a(#1) <- b(#2) <- c(#3)
//                       \<- d(#4)
// main <- solo(#9)
const STACK = [
  pr(1, "a", "main"),
  pr(2, "b", "a"),
  pr(3, "c", "b"),
  pr(4, "d", "b"),
  pr(9, "solo", "main"),
];

test("findRoot walks down to the pull request on main", () => {
  const index = indexPullRequests(STACK);
  assert.equal(findRoot(3, index), 1);
  assert.equal(findRoot(1, index), 1);
  assert.equal(findRoot(9, index), 9);
  assert.equal(findRoot(42, index), undefined);
});

test("tipsOf returns the leaves above a pull request", () => {
  const index = indexPullRequests(STACK);
  assert.deepEqual(tipsOf(1, index), [3, 4]);
  assert.deepEqual(tipsOf(2, index), [3, 4]);
  assert.deepEqual(tipsOf(3, index), [3]);
  assert.deepEqual(tipsOf(9, index), [9]);
});

test("findRoot survives a base cycle", () => {
  const index = indexPullRequests([pr(1, "x", "y"), pr(2, "y", "x")]);
  assert.ok([1, 2].includes(findRoot(1, index)));
});

test("affectedRoots follows a closed pull request to the stack it left", () => {
  const index = indexPullRequests(STACK.filter((p) => p.number !== 3));
  assert.deepEqual(
    affectedRoots({ number: 3, formerBases: ["b"] }, index),
    [1]
  );
  assert.deepEqual(
    affectedRoots({ number: 9, formerBases: ["main", "c"] }, index),
    [9]
  );
});

test("unarchivedFromEntries keeps directories other than archive", () => {
  assert.deepEqual(
    unarchivedFromEntries([
      { type: "dir", name: "archive" },
      { type: "dir", name: "zeta" },
      { type: "file", name: "README.md" },
      { type: "dir", name: "alpha" },
    ]),
    ["alpha", "zeta"]
  );
});

test("verdictFor fails every layer below an unarchived tip", () => {
  const index = indexPullRequests(STACK);
  const changes = new Map([
    [3, []],
    [4, ["my-change"]],
  ]);
  assert.equal(verdictFor(1, index, changes).state, "failure");
  assert.match(verdictFor(2, index, changes).description, /#4: my-change/);
  assert.equal(verdictFor(3, index, changes).state, "success");
  const tip = verdictFor(4, index, changes);
  assert.equal(tip.state, "failure");
  assert.match(tip.description, /this tip/);
});

test("verdictFor passes when every tip is archived", () => {
  const index = indexPullRequests(STACK);
  const changes = new Map([
    [3, []],
    [4, []],
  ]);
  for (const n of [1, 2, 3, 4]) {
    assert.equal(verdictFor(n, index, changes).state, "success");
  }
});

test("verdictFor keeps the description within the status limit", () => {
  const index = indexPullRequests([pr(1, "a", "main")]);
  const names = Array.from({ length: 30 }, (_, i) => `change-${i}`);
  const verdict = verdictFor(1, index, new Map([[1, names]]));
  assert.ok(verdict.description.length <= 140);
});

test("evaluate reads only tips and aborts on a read error", async () => {
  const index = indexPullRequests(STACK);
  const read = [];
  const results = await evaluate([1], index, async (sha) => {
    read.push(sha);
    return [];
  });
  assert.deepEqual(read, ["sha3", "sha4"]);
  assert.deepEqual(
    results.map((r) => r.number),
    [1, 2, 3, 4]
  );

  await assert.rejects(
    evaluate([1], index, async () => {
      throw new Error("boom");
    }),
    /boom/
  );
});

function fakeGitHub({ pulls, contents }) {
  const statuses = [];
  const github = {
    paginate: async (_method, _options) => pulls,
    rest: {
      pulls: { list: () => {} },
      repos: {
        getContent: async ({ ref }) => {
          if (!(ref in contents)) {
            const error = new Error("Not Found");
            error.status = 404;
            throw error;
          }
          return { data: contents[ref] };
        },
        createCommitStatus: async (status) => {
          statuses.push(status);
        },
      },
    },
  };
  return { github, statuses };
}

function rawPull(number, head, base, sha, repo = "o/r") {
  return {
    number,
    head: { ref: head, sha, repo: { full_name: repo } },
    base: { ref: base },
  };
}

function fakeCore() {
  const core = {
    failed: undefined,
    info: () => {},
    setFailed: (message) => {
      core.failed = message;
    },
    summary: { addRaw: () => ({ write: async () => {} }) },
  };
  return core;
}

test("run writes a status on every member of the stack", async () => {
  const pulls = [
    rawPull(1, "a", "main", "s1"),
    rawPull(2, "b", "a", "s2"),
    rawPull(7, "other", "main", "s7"),
  ];
  const { github, statuses } = fakeGitHub({
    pulls,
    contents: { s2: [{ type: "dir", name: "pending-change" }] },
  });
  const context = {
    repo: { owner: "o", repo: "r" },
    serverUrl: "https://github.com",
    runId: 5,
    payload: { pull_request: { ...pulls[0], state: "open" } },
  };
  await run({ github, context, core: fakeCore() });
  assert.deepEqual(
    statuses.map((s) => [s.sha, s.state, s.context]),
    [
      ["s1", "failure", CONTEXT],
      ["s2", "failure", CONTEXT],
    ]
  );
});

test("run fails a fork with unarchived changes without writing statuses", async () => {
  const fork = rawPull(3, "main", "main", "f3", "someone/r");
  const { github, statuses } = fakeGitHub({
    pulls: [fork],
    contents: { f3: [{ type: "dir", name: "x" }] },
  });
  const core = fakeCore();
  await run({
    github,
    context: {
      repo: { owner: "o", repo: "r" },
      payload: { pull_request: { ...fork, state: "open" } },
    },
    core,
  });
  assert.equal(statuses.length, 0);
  assert.match(core.failed, /x/);
});

test("run writes nothing when the stack moved while it was read", async () => {
  const before = [rawPull(1, "a", "main", "s1"), rawPull(2, "b", "a", "s2")];
  const after = [rawPull(1, "a", "main", "s1"), rawPull(2, "b", "a", "s2b")];
  const { github, statuses } = fakeGitHub({
    pulls: before,
    contents: { s2: [{ type: "dir", name: "pending-change" }] },
  });
  let calls = 0;
  github.paginate = async () => (calls++ === 0 ? before : after);
  await run({
    github,
    context: {
      repo: { owner: "o", repo: "r" },
      serverUrl: "https://github.com",
      runId: 6,
      payload: { pull_request: { ...before[0], state: "open" } },
    },
    core: fakeCore(),
  });
  assert.equal(statuses.length, 0);
});
