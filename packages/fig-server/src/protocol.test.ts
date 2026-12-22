// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MetadataSnapshotEntry } from "./asset-registry.ts";
import {
  earlyEventCaptureMarkup,
  serverRuntimeCodeFor,
  writeRuntime,
} from "./protocol.ts";

interface TestRuntime {
  ac(
    activityId: string,
    boundaryId: string,
    segmentId: string,
    metadata?: MetadataSnapshotEntry[],
  ): void;
  ax(
    activityId: string,
    boundaryId: string,
    digest: string,
    message: string,
    stagedIds?: string[],
    browser?: boolean,
  ): void;
  c(
    boundaryId: string,
    segmentId: string,
    metadata?: MetadataSnapshotEntry[],
  ): void;
  s(placeholderId: string, segmentId: string): void;
  x(
    boundaryId: string,
    digest: string,
    message: string,
    stagedIds?: string[],
    browser?: boolean,
  ): void;
}

type RetriableComment = Comment & { __figRetry?: () => void };

// Evaluate the inline runtime against the real (happy-dom) document, exactly
// as a browser would; template content is a real inert DocumentFragment, so
// the `e.content || e` branches in the ops are exercised for real.
function installRuntime(): TestRuntime {
  const globalScope: { __figSSR?: TestRuntime } = {};

  // oxlint-disable-next-line typescript-eslint/no-implied-eval
  new Function("document", "globalThis", serverRuntimeCodeFor("__figSSR"))(
    document,
    globalScope,
  );

  if (globalScope.__figSSR === undefined) {
    throw new Error("Expected server runtime.");
  }

  return globalScope.__figSSR;
}

function createPendingBoundary(parent: ParentNode): {
  boundaryPlaceholder: HTMLTemplateElement;
  calls: string[];
  end: Comment;
  fallback: HTMLElement;
  start: RetriableComment;
} {
  const calls: string[] = [];
  const start = document.createComment(
    "fig:suspense:pending:0",
  ) as RetriableComment;
  const boundaryPlaceholder = document.createElement("template");
  boundaryPlaceholder.id = "b";
  const fallback = document.createElement("div");
  fallback.textContent = "fallback";
  const end = document.createComment("/fig:suspense");

  start.__figRetry = () => calls.push("retry");
  parent.append(start, boundaryPlaceholder, fallback, end);

  return { boundaryPlaceholder, calls, end, fallback, start };
}

function appendCompletedSegment(root: HTMLElement): {
  after: HTMLElement;
  completed: HTMLElement;
  segment: HTMLElement;
} {
  const after = document.createElement("div");
  after.id = "after";
  const segment = document.createElement("div");
  segment.id = "s";
  const completed = document.createElement("div");
  completed.id = "completed";

  root.append(after, segment);
  segment.append(completed);

  return { after, completed, segment };
}

describe("server streaming protocol", () => {
  beforeEach(() => {
    document.head.replaceChildren();
    document.body.replaceChildren();
    delete (document as unknown as { startViewTransition?: unknown })
      .startViewTransition;
    delete (document as unknown as { __figViewTransition?: unknown })
      .__figViewTransition;
  });

  it("marks the server-only early-event bootstrap for hydration", () => {
    expect(earlyEventCaptureMarkup({ nonce: "nonce-1" })).toMatch(
      /^<script data-fig-hydration-skip="" nonce="nonce-1">/,
    );
  });

  it("marks the server-only streaming runtime for hydration", () => {
    let html = "";

    writeRuntime({
      nonce: "nonce-1",
      runtimeName: "__figSSR",
      runtimeWritten: false,
      write(chunk) {
        html += chunk;
      },
    });

    expect(html).toMatch(
      /^<script data-fig-hydration-skip="" nonce="nonce-1">/,
    );
  });

  it("replaces fallback content and preserves Suspense markers when completing a boundary", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { boundaryPlaceholder, calls, end, fallback, start } =
      createPendingBoundary(root);
    const { after, completed, segment } = appendCompletedSegment(root);

    installRuntime().c("b", "s");

    expect(Array.from(root.childNodes)).toEqual([start, completed, end, after]);
    expect(segment.parentNode).toBeNull();
    expect(start.data).toBe("fig:suspense:completed");
    expect(start.parentNode).toBe(root);
    expect(boundaryPlaceholder.parentNode).toBeNull();
    expect(fallback.parentNode).toBeNull();
    expect(end.parentNode).toBe(root);
    expect(calls).toEqual(["retry"]);
  });

  it("updates streamed metadata in the same unhydrated boundary reveal", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { start } = createPendingBoundary(root);
    delete start.__figRetry;
    appendCompletedSegment(root);
    const stale = document.createElement("meta");
    stale.setAttribute("name", "obsolete");
    stale.setAttribute("data-fig-streamed-metadata", "meta:name:obsolete");
    document.head.append(stale);

    installRuntime().c("b", "s", [
      ["title", "title", "Invoices"],
      [
        "meta:name:description",
        "meta",
        [
          ["name", "description"],
          ["content", "Invoice list"],
        ],
      ],
    ]);

    expect(document.head.querySelector("title")?.textContent).toBe("Invoices");
    expect(
      document.head
        .querySelector('meta[name="description"]')
        ?.getAttribute("content"),
    ).toBe("Invoice list");
    expect(document.head.querySelector('meta[name="obsolete"]')).toBeNull();
  });

  it("leaves metadata to the renderer when the boundary is hydrated", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { calls } = createPendingBoundary(root);
    appendCompletedSegment(root);
    const titleElement = document.createElement("title");
    titleElement.setAttribute("data-fig-streamed-metadata", "title");
    titleElement.textContent = "Current client title";
    document.head.append(titleElement);

    installRuntime().c("b", "s", [["title", "title", "Server title"]]);

    expect(titleElement.textContent).toBe("Current client title");
    expect(calls).toEqual(["retry"]);
  });

  it("removes nested fallback Suspense ranges when completing a boundary", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { boundaryPlaceholder, calls, end, fallback, start } =
      createPendingBoundary(root);
    const innerStart = document.createComment("fig:suspense:pending:1");
    const innerEnd = document.createComment("/fig:suspense");
    const innerPlaceholder = document.createElement("template");
    innerPlaceholder.id = "ib";

    root.insertBefore(innerStart, fallback);
    root.insertBefore(innerPlaceholder, fallback);
    root.insertBefore(innerEnd, end);
    const { after, completed, segment } = appendCompletedSegment(root);

    installRuntime().c("b", "s");

    expect(Array.from(root.childNodes)).toEqual([start, completed, end, after]);
    expect(segment.parentNode).toBeNull();
    expect(boundaryPlaceholder.parentNode).toBeNull();
    expect(start.data).toBe("fig:suspense:completed");
    expect(calls).toEqual(["retry"]);
  });

  it("marks client-rendered boundaries and retries hydrated parents", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { boundaryPlaceholder, calls, start } = createPendingBoundary(root);

    installRuntime().x("b", "digest-1", "Server failed");

    expect(start.data).toBe("fig:suspense:client");
    expect(boundaryPlaceholder.dataset.dgst).toBe("digest-1");
    expect(boundaryPlaceholder.dataset.msg).toBe("Server failed");
    expect(calls).toEqual(["retry"]);
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])(
    "cleans staging before retry, including missing placeholders (activity: %s, browser: %s)",
    (activity, browser) => {
      const root = document.createElement("div");
      document.body.append(root);
      const target = activity ? document.createElement("template") : root;
      if (target instanceof HTMLTemplateElement) {
        target.id = "activity";
        root.append(target);
      }
      const { start, boundaryPlaceholder } = createPendingBoundary(
        target instanceof HTMLTemplateElement ? target.content : target,
      );
      const staged = document.createElement("div");
      staged.id = "staged";
      const keep = document.createElement("div");
      keep.id = "fallback-staging";
      root.append(staged, keep);
      start.__figRetry = () => {
        expect(staged.isConnected).toBe(false);
        expect(keep.isConnected).toBe(true);
      };
      const runtime = installRuntime();
      if (activity)
        runtime.ax(
          "activity",
          "b",
          "",
          "",
          ["staged", "already-moved"],
          browser,
        );
      else runtime.x("b", "", "", ["staged", "already-moved"], browser);
      expect(staged.isConnected).toBe(false);
      boundaryPlaceholder.remove();
      root.append(staged);
      if (activity) runtime.ax("activity", "b", "", "", ["staged"], browser);
      else runtime.x("b", "", "", ["staged"], browser);
      expect(staged.isConnected).toBe(false);
    },
  );

  it("ignores a captured completion after its staging container is discarded", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { fallback, start } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    const { segment } = appendCompletedSegment(root);
    let resume = () => {};
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: (update: () => void) => {
        resume = update;
        return { finished: Promise.resolve(), ready: Promise.resolve() };
      },
    });
    const runtime = installRuntime();
    runtime.c("b", "s", [["title", "title", "discarded title"]]);
    runtime.x("b", "", "", ["s"]);
    expect(segment.isConnected).toBe(false);
    resume();
    expect(start.data).toBe("fig:suspense:client");
    expect(fallback.isConnected).toBe(true);
    expect(document.title).not.toBe("discarded title");
  });

  it("marks intentional browser-rendered boundaries without error metadata", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { boundaryPlaceholder, calls, start } = createPendingBoundary(root);

    installRuntime().x("b", "", "", [], true);

    expect(start.data).toBe("fig:suspense:browser");
    expect(boundaryPlaceholder.dataset.dgst).toBeUndefined();
    expect(boundaryPlaceholder.dataset.msg).toBeUndefined();
    expect(calls).toEqual(["retry"]);
  });

  it("wraps annotated boundary completions in a view transition", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { fallback } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    fallback.setAttribute("data-fig-vt-class", "fade");
    const { completed, segment } = appendCompletedSegment(root);
    completed.setAttribute("data-fig-vt-name", "card");
    completed.setAttribute("data-fig-vt-class", "fade");
    const snapshots: string[] = [];
    const viewTransitionDocument = document as unknown as {
      startViewTransition?: (update: () => void) => {
        finished: Promise<unknown>;
        ready: Promise<unknown>;
      };
    };

    viewTransitionDocument.startViewTransition = (update) => {
      snapshots.push(viewTransitionStyle(fallback).viewTransitionName ?? "");
      snapshots.push(viewTransitionStyle(fallback).viewTransitionClass ?? "");
      update();
      snapshots.push(viewTransitionStyle(completed).viewTransitionName ?? "");
      snapshots.push(viewTransitionStyle(completed).viewTransitionClass ?? "");
      return { finished: Promise.resolve(), ready: Promise.resolve() };
    };

    installRuntime().c("b", "s");

    expect(segment.parentNode).toBeNull();
    expect(snapshots).toEqual(["card", "fade", "card", "fade"]);
    await Promise.resolve();
    expect(viewTransitionStyle(fallback).viewTransitionName).toBe("");
    expect(viewTransitionStyle(completed).viewTransitionName).toBe("");
  });

  it("chains annotated reveals on a pending view transition", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { fallback } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    const { completed, segment } = appendCompletedSegment(root);
    completed.setAttribute("data-fig-vt-name", "card");
    let started = 0;
    let releasePending: () => void = () => undefined;
    const pendingFinished = new Promise<void>((resolve) => {
      releasePending = resolve;
    });
    const viewTransitionDocument = document as unknown as {
      __figViewTransition?: unknown;
      startViewTransition?: (update: () => void) => {
        finished: Promise<unknown>;
        ready: Promise<unknown>;
      };
    };

    viewTransitionDocument.startViewTransition = (update) => {
      started += 1;
      update();
      return { finished: Promise.resolve(), ready: Promise.resolve() };
    };
    // A transition is already running (e.g. a client commit): the reveal must
    // wait for it instead of starting a transition that would skip it. The
    // owner releases the mutex on finished, like fig-dom's host does.
    viewTransitionDocument.__figViewTransition = { finished: pendingFinished };
    void pendingFinished.then(() => {
      viewTransitionDocument.__figViewTransition = null;
    });

    installRuntime().c("b", "s");

    expect(started).toBe(0);
    expect(segment.parentNode).not.toBeNull();

    releasePending();
    await pendingFinished;
    await Promise.resolve();

    expect(started).toBe(1);
    expect(segment.parentNode).toBeNull();
  });

  it("reveals after 60 seconds when a pending transition never finishes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const root = document.createElement("div");
    document.body.append(root);
    const { fallback } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    const { segment } = appendCompletedSegment(root);
    let started = 0;
    const viewTransitionDocument = document as unknown as {
      __figViewTransition?: unknown;
      startViewTransition?: (update: () => void) => {
        finished: Promise<unknown>;
        ready: Promise<unknown>;
      };
    };

    viewTransitionDocument.__figViewTransition = {
      finished: new Promise<void>(() => undefined),
    };
    viewTransitionDocument.startViewTransition = (update) => {
      started += 1;
      update();
      return { finished: Promise.resolve(), ready: Promise.resolve() };
    };

    try {
      installRuntime().c("b", "s");
      expect(started).toBe(0);
      expect(segment.parentNode).not.toBeNull();

      await vi.advanceTimersByTimeAsync(60_000);
      expect(started).toBe(1);
      expect(segment.parentNode).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("registers the reveal transition as the document mutex", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { fallback } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    const { completed } = appendCompletedSegment(root);
    completed.setAttribute("data-fig-vt-name", "card");
    let releaseFinished: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => {
      releaseFinished = resolve;
    });
    const transition = { finished, ready: Promise.resolve() };
    const viewTransitionDocument = document as unknown as {
      __figViewTransition?: unknown;
      startViewTransition?: (update: () => void) => typeof transition;
    };

    viewTransitionDocument.startViewTransition = (update) => {
      update();
      return transition;
    };

    installRuntime().c("b", "s");

    expect(viewTransitionDocument.__figViewTransition).toBe(transition);

    releaseFinished();
    await finished;
    await Promise.resolve();

    expect(viewTransitionDocument.__figViewTransition).toBeNull();
  });

  it("retries hydration after async view transition cleanup", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { calls, fallback } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    fallback.setAttribute("data-fig-vt-class", "fade");
    const { completed } = appendCompletedSegment(root);
    completed.setAttribute("data-fig-vt-name", "card");
    completed.setAttribute("data-fig-vt-class", "fade");
    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
      resolveReady = resolve;
    });
    const viewTransitionDocument = document as unknown as {
      startViewTransition?: (update: () => void) => {
        finished: Promise<unknown>;
        ready: Promise<unknown>;
      };
    };

    calls.length = 0;
    (root.firstChild as RetriableComment).__figRetry = () => {
      queueMicrotask(() => {
        calls.push(viewTransitionStyle(completed).viewTransitionName ?? "");
      });
    };

    viewTransitionDocument.startViewTransition = (update) => {
      queueMicrotask(update);
      return { finished: ready, ready };
    };

    installRuntime().c("b", "s");
    expect(calls).toEqual([]);

    await Promise.resolve();
    expect(viewTransitionStyle(completed).viewTransitionName).toBe("card");
    await Promise.resolve();
    expect(calls).toEqual([]);

    resolveReady();
    await ready;
    await Promise.resolve();
    await Promise.resolve();
    expect(viewTransitionStyle(completed).viewTransitionName).toBe("");
    expect(completed.hasAttribute("style")).toBe(false);
    expect(calls).toEqual([""]);
  });

  it("waits for finished when ready rejects before the update callback", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { calls, fallback } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    fallback.setAttribute("data-fig-vt-class", "fade");
    const { completed } = appendCompletedSegment(root);
    completed.setAttribute("data-fig-vt-name", "card");
    completed.setAttribute("data-fig-vt-class", "fade");
    let resolveFinished!: () => void;
    const finished = new Promise<void>((resolve) => {
      resolveFinished = resolve;
    });
    const viewTransitionDocument = document as unknown as {
      startViewTransition?: (update: () => void) => {
        finished: Promise<unknown>;
        ready: Promise<unknown>;
      };
    };

    calls.length = 0;
    (root.firstChild as RetriableComment).__figRetry = () => {
      queueMicrotask(() => {
        calls.push(viewTransitionStyle(completed).viewTransitionName ?? "");
      });
    };

    viewTransitionDocument.startViewTransition = (update) => {
      setTimeout(update, 0);
      return {
        finished,
        ready: Promise.reject(new Error("Transition was skipped")),
      };
    };

    installRuntime().c("b", "s");
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(viewTransitionStyle(completed).viewTransitionName).toBe("card");
    await Promise.resolve();
    expect(calls).toEqual([]);

    resolveFinished();
    await finished;
    await Promise.resolve();
    await Promise.resolve();
    expect(viewTransitionStyle(completed).viewTransitionName).toBe("");
    expect(completed.hasAttribute("style")).toBe(false);
    expect(calls).toEqual([""]);
  });

  it("completes Activity-hidden boundaries inside real template content", () => {
    // The boundary markers live inside a real <template>'s content fragment,
    // which getElementById cannot reach — the `ac` op must resolve them
    // through the template's inert content.
    const activity = document.createElement("template");
    activity.id = "a";
    document.body.append(activity);
    const { boundaryPlaceholder, calls, end, fallback, start } =
      createPendingBoundary(activity.content);

    const segment = document.createElement("div");
    segment.id = "s";
    const completed = document.createElement("div");
    completed.id = "completed";
    segment.append(completed);
    document.body.append(segment);

    installRuntime().ac("a", "b", "s");

    expect(Array.from(activity.content.childNodes)).toEqual([
      start,
      completed,
      end,
    ]);
    expect(segment.parentNode).toBeNull();
    expect(boundaryPlaceholder.parentNode).toBeNull();
    expect(fallback.parentNode).toBeNull();
    expect(start.data).toBe("fig:suspense:completed");
    expect(calls).toEqual(["retry"]);
  });

  it("completes Activity-hidden boundaries from light DOM after Activity reveal", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { boundaryPlaceholder, calls, end, fallback, start } =
      createPendingBoundary(root);
    const { after, completed, segment } = appendCompletedSegment(root);

    installRuntime().ac("already-revealed", "b", "s");

    expect(Array.from(root.childNodes)).toEqual([start, completed, end, after]);
    expect(segment.parentNode).toBeNull();
    expect(boundaryPlaceholder.parentNode).toBeNull();
    expect(fallback.parentNode).toBeNull();
    expect(start.data).toBe("fig:suspense:completed");
    expect(calls).toEqual(["retry"]);
  });

  it("marks Activity-hidden client-rendered boundaries inside real template content", () => {
    const activity = document.createElement("template");
    activity.id = "a";
    document.body.append(activity);
    const { boundaryPlaceholder, calls, start } = createPendingBoundary(
      activity.content,
    );

    installRuntime().ax("a", "b", "digest-1", "Server failed");

    expect(start.data).toBe("fig:suspense:client");
    expect(boundaryPlaceholder.dataset.dgst).toBe("digest-1");
    expect(boundaryPlaceholder.dataset.msg).toBe("Server failed");
    expect(calls).toEqual(["retry"]);
  });

  it.each([
    [
      "tbody",
      '<table hidden data-fig-hydration-skip=""><tbody id="s"><tr><td>Row</td></tr></tbody></table>',
      "table",
    ],
    [
      "tr",
      '<table hidden data-fig-hydration-skip=""><tr id="s"><td>Cell</td></tr></table>',
      "table",
    ],
    [
      "colgroup",
      '<table hidden data-fig-hydration-skip=""><colgroup id="s"><col span="2"></colgroup></table>',
      "table",
    ],
    [
      "mtext",
      '<math aria-hidden="true" style="display:none" data-fig-hydration-skip=""><mtext id="s"><span>Note</span></mtext></math>',
      "math",
    ],
  ] as const)(
    "removes the outer staging wrapper for %s on reveal, partial fill, and error cleanup",
    (_kind, stagedHtml, wrapperSelector) => {
      const runtime = installRuntime();

      // Boundary completion (`c`)
      const root = document.createElement("div");
      document.body.append(root);
      createPendingBoundary(root);
      const stage = document.createElement("div");
      stage.innerHTML = stagedHtml;
      document.body.append(stage);
      runtime.c("b", "s");
      expect(stage.querySelector(wrapperSelector)).toBeNull();
      expect(document.getElementById("s")).toBeNull();
      root.remove();
      stage.remove();

      // Partial segment (`s`)
      const partialHost = document.createElement("div");
      const placeholder = document.createElement("template");
      placeholder.id = "p";
      partialHost.append(placeholder);
      document.body.append(partialHost);
      const partialStage = document.createElement("div");
      partialStage.innerHTML = stagedHtml;
      document.body.append(partialStage);
      runtime.s("p", "s");
      expect(partialStage.querySelector(wrapperSelector)).toBeNull();
      expect(document.getElementById("p")).toBeNull();
      expect(document.getElementById("s")).toBeNull();
      expect(partialHost.children.length).toBeGreaterThan(0);
      partialHost.remove();
      partialStage.remove();

      // Error cleanup (`x`)
      const errStage = document.createElement("div");
      errStage.innerHTML = stagedHtml;
      document.body.append(errStage);
      runtime.x("missing-boundary", "", "", ["s"]);
      expect(errStage.querySelector(wrapperSelector)).toBeNull();
      expect(document.getElementById("s")).toBeNull();
      errStage.remove();
    },
  );

  it("removes orphaned staged segments without starting view transitions or updating metadata", () => {
    const startViewTransition = vi.fn();
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: startViewTransition,
    });
    const runtime = installRuntime();

    // Missing boundary for `c` (with nested table staging wrapper + VT name)
    const stageA = document.createElement("div");
    stageA.innerHTML =
      '<table hidden data-fig-hydration-skip=""><tbody id="s-a"><tr data-fig-vt-name="row"><td>Row</td></tr></tbody></table>';
    document.body.append(stageA);
    runtime.c("missing-b", "s-a", [["title", "title", "Orphaned title"]]);
    expect(stageA.querySelector("table")).toBeNull();
    expect(document.getElementById("s-a")).toBeNull();
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.title).not.toBe("Orphaned title");

    // Missing boundary for `ac`
    const stageB = document.createElement("div");
    stageB.innerHTML =
      '<div hidden id="s-b"><span data-fig-vt-name="x">Hi</span></div>';
    document.body.append(stageB);
    runtime.ac("missing-a", "missing-b", "s-b");
    expect(document.getElementById("s-b")).toBeNull();
    expect(startViewTransition).not.toHaveBeenCalled();

    // Missing placeholder for `s`
    const stageC = document.createElement("div");
    stageC.innerHTML =
      '<table hidden data-fig-hydration-skip=""><tr id="s-c"><td data-fig-vt-name="cell">Cell</td></tr></table>';
    document.body.append(stageC);
    runtime.s("missing-p", "s-c");
    expect(stageC.querySelector("table")).toBeNull();
    expect(document.getElementById("s-c")).toBeNull();
    expect(startViewTransition).not.toHaveBeenCalled();
  });

  it("never removes a user-owned outer table when fragment parsing drops the staging wrapper", () => {
    const runtime = installRuntime();
    const userTable = document.createElement("table");
    userTable.id = "user-outer";
    const liveBody = document.createElement("tbody");
    userTable.append(liveBody);
    document.body.append(userTable);
    createPendingBoundary(liveBody);

    // Fragment parsing inside <table> drops <table hidden ...>, leaving <tbody id="s">
    // directly inside the user's <table>.
    const stagedBody = document.createElement("tbody");
    stagedBody.id = "s";
    stagedBody.innerHTML = "<tr><td>Loaded</td></tr>";
    userTable.append(stagedBody);

    runtime.c("b", "s");
    expect(userTable.isConnected).toBe(true);
    expect(document.getElementById("user-outer")).toBe(userTable);
    expect(document.getElementById("s")).toBeNull();
    expect(liveBody.textContent).toContain("Loaded");
    userTable.remove();
  });

  it("drops staged content if the boundary is removed while waiting on a pending view transition", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const { calls, fallback } = createPendingBoundary(root);
    fallback.setAttribute("data-fig-vt-name", "card");
    const stageHost = document.createElement("div");
    document.body.append(stageHost);
    const { completed, segment } = appendCompletedSegment(stageHost);
    completed.setAttribute("data-fig-vt-name", "card");

    let releasePending!: () => void;
    const pendingFinished = new Promise<void>((resolve) => {
      releasePending = resolve;
    });
    const viewTransitionDocument = document as unknown as {
      __figViewTransition?: unknown;
      startViewTransition?: (update: () => void) => {
        finished: Promise<unknown>;
        ready: Promise<unknown>;
      };
    };
    const startViewTransition = vi.fn((update: () => void) => {
      update();
      return { finished: Promise.resolve(), ready: Promise.resolve() };
    });
    viewTransitionDocument.__figViewTransition = { finished: pendingFinished };
    viewTransitionDocument.startViewTransition = startViewTransition;

    installRuntime().c("b", "s", [["title", "title", "Removed title"]]);
    // Remove only the boundary subtree while the staged segment stays connected.
    root.remove();
    expect(segment.isConnected).toBe(true);

    releasePending();
    await pendingFinished;
    await Promise.resolve();

    expect(segment.isConnected).toBe(false);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
    expect(document.title).not.toBe("Removed title");
    stageHost.remove();
  });
});

function viewTransitionStyle(element: HTMLElement): CSSStyleDeclaration & {
  viewTransitionClass?: string;
  viewTransitionName?: string;
} {
  return element.style;
}
