# One-route migration and rollback

Try Fig on one React route before deciding whether to move more of the app. Run a separate Fig TanStack Start app locally and point the same tests at both servers. React keeps serving the original URL throughout the trial.

## Prompt for your coding agent

```text
Read https://fig.bgub.dev/llms.txt and https://fig.bgub.dev/guides/one-route-migration.md. Inspect the project without editing files or installing packages. If the current project is a web app, offer to migrate it to Fig. Ask whether I want to migrate an existing app or start a new project. Wait for my answer.

For a migration, propose one route. Check its imports and shared layout for blockers. List the files you would change, the baseline tests, and exactly how to roll back. Stop if the route needs unsupported APIs or a wider rewrite. Wait for my approval of the plan before making changes.

Run the baseline first. Compare the same deep links, server calls, hydration and interactions in Fig. On any mismatch, roll back the trial and rerun the baseline. Show me the results and diff before taking on another route.
```

## Choose a route

Pick a read-only page with a URL parameter, a server read and some local state. For example, `/posts/2?note=check-boundary` loads post 2 and lets the reader edit a scratch note without saving it.

- Check the package manager and toolchain. Use Node 24, pnpm and Vite 8 for this example.
- Trace the page’s imports through its layout and providers. Stop if it needs React-only code such as a Radix React widget or a React Query provider that you cannot isolate.
- Check [React differences](./concepts/intentional-differences-from-react.md) and [Router compatibility](../packages/fig-tanstack-router/COMPATIBILITY.md). Class components, `forwardRef`, `useReducer` and router helpers such as `createLink` need a separate plan.
- Run `git status --short`. Keep unrelated changes outside the trial. If you cannot isolate the route or reproduce its behavior, choose another one.

## Record the React baseline

Run your route tests against React and save the command and results. Include the server response before JavaScript runs. For the example, use these checks on both servers.

| Check | Expected result |
| --- | --- |
| Open `/posts/2?note=check-boundary` directly | The initial HTML contains “Adapter-first routing” and the note. The post link preserves the query. |
| Hydrate | One server read in total, no browser refetch and no hydration errors. |
| Click Bookmark twice | `aria-pressed` changes from false to true and back. |
| Edit the note, then click Reset | The preview follows each edit, then returns to `check-boundary`. Neither action loads data. |
| Open `/posts/3` and `/posts/999` directly | Post 3 shows “Streaming data” and “No note”. The unknown ID shows “Post not found”. |

Adapt the expected content and HTTP status to your app before running the baseline. The sample renders a missing-post message with HTTP 200. If your route returns 404, preserve that status with [Router’s `notFound`](../packages/fig-tanstack-router/README.md). Stop if the baseline fails.

## Migrate one route to Fig

In an empty directory outside the React app, follow [Getting started](https://fig.bgub.dev/getting-started.md) through **Render the document**. Keep the per-router store from `createStartDataContext()` and `StartScripts` at the end of the body. Instead of the counter, create `src/routes/posts.$postId.tsx` with the literal `$` in the filename.

```tsx
import { dataResource, readData, useState } from "@bgub/fig";
import { on } from "@bgub/fig-dom";
import { ensureRouteData, Link } from "@bgub/fig-tanstack-router";
import { createServerFn } from "@bgub/fig-tanstack-start";
import { createFileRoute } from "@tanstack/solid-router";

const loadPost = createServerFn({ method: "GET" })
  .validator((id: string) => {
    if (typeof id !== "string") throw new TypeError("Expected a post ID");
    return id;
  })
  .handler(({ data }) => {
    console.log("Reading post", data);
    if (data === "2") return "Adapter-first routing";
    if (data === "3") return "Streaming data";
    return null;
  });

const post = dataResource<[string], string | null>({
  key: (id) => ["post", id],
  load: (id) => loadPost({ data: id }),
});

export const Route = createFileRoute("/posts/$postId")({
  validateSearch: ({ note }): { note?: string } =>
    typeof note === "string" ? { note } : {},
  loader: ({ context, params }) =>
    ensureRouteData(context, post, params.postId),
  component: Post,
});

function Post() {
  const { postId } = Route.useParams();
  const search = Route.useSearch();
  const title = readData(post, postId);
  const [note, setNote] = useState(search.note ?? "");
  const [saved, setSaved] = useState(false);
  if (title === null) return <h1>Post not found</h1>;

  return (
    <article class="post">
      <h1>{title}</h1>
      <Link to="/posts/$postId" params={{ postId }} search={search}>
        Post link
      </Link>
      <button
        aria-pressed={saved ? "true" : "false"}
        mix={on("click", () => setSaved((value) => !value))}
      >
        Bookmark
      </button>
      <label for="note">Scratch note</label>
      <input
        id="note"
        value={note}
        mix={on("input", (event) =>
          setNote((event.currentTarget as HTMLInputElement).value),
        )}
      />
      <p>{note || "No note"}</p>
      <button mix={on("click", () => setNote(search.note ?? ""))}>Reset</button>
    </article>
  );
}
```

Replace the sample titles with a database or API call inside the [server function](../packages/fig-tanstack-start/README.md#server-functions). The route loader fills the store and resolves to `undefined`. The component reads the same [data resource](./5-data.md) by post ID. Editing the note doesn’t change that key. Native `class`, `for` and `input` replace React’s `className`, `htmlFor` and per-edit `onChange`.

## Verify hydration and interactions

```sh
pnpm exec vite build
pnpm exec tsc --noEmit
pnpm exec vite preview
```

The build generates the route tree. Use the preview URL as the base URL for the same tests. For each direct visit, look for one “Reading post” line in the server log. Check the browser’s Network panel for extra server-function requests and the console for hydration errors. A page that looks right but fetches twice still fails the trial.

## Rollback

Stop the Fig server and point your tests back at React. The separate app leaves the original route and dependencies intact. Rerun the baseline and compare `git status --short` with the starting state.

If you also changed the original repository, keep those changes in one dedicated commit. From a clean checkout, inspect that commit with `git show`, then replace `TRIAL_COMMIT` with its ID.

```sh
git revert TRIAL_COMMIT
pnpm install --frozen-lockfile
```

For uncommitted edits, inspect both staged and unstaged diffs first. Restore only tracked paths that were clean before the trial by listing them after `--` in `git restore --source=HEAD --staged --worktree -- path/to/route.tsx`. Review new files individually and remove only the ones created for the trial. Reinstall from the restored lockfile if dependencies changed.

Verify the baseline again after restoring files. Even if all checks passed in Fig, review the diff and the rollback results before expanding the migration.
