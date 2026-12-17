import { Link } from "@bgub/fig-tanstack-router";
import { createFileRoute } from "@tanstack/solid-router";
import { ComponentHeading } from "../components/ComponentHeading.tsx";
import { CopyBlock } from "../components/CopyBlock.tsx";
import { registryUrl } from "../components/catalog.ts";

export const Route = createFileRoute("/components/installation")({
  head: () => ({ meta: [{ title: "Install fig-cn · Fig" }] }),
  component: Install,
});
const config = JSON.stringify(
  {
    $schema: "https://ui.shadcn.com/schema.json",
    style: "new-york",
    rsc: false,
    tsx: true,
    tailwind: {
      config: "",
      css: "src/styles/globals.css",
      baseColor: "neutral",
      cssVariables: true,
    },
    aliases: {
      components: "@/components",
      ui: "@/components/ui",
      lib: "@/lib",
      utils: "@/lib/utils",
      hooks: "@/hooks",
    },
    registries: { "@fig-cn": registryUrl("{name}") },
  },
  null,
  2,
);
function Install() {
  return (
    <div class="cn-install max-w-[760px] [&_code]:text-[0.9em] [&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-[22px] [&_h2]:tracking-[-0.03em] [&_p]:mb-3.5">
      <Link class="mb-2.5 inline-block text-[14px] font-[550]" to="/components">
        Components
      </Link>
      <ComponentHeading title="Installation">
        fig-cn uses the shadcn CLI to add editable Fig components to your
        project.
      </ComponentHeading>
      <h2>Prepare your app</h2>
      <p>
        Start with a <Link to="/getting-started">Fig TypeScript app</Link> using{" "}
        <code>@bgub/fig-dom</code> for JSX and <code>@/*</code> mapped to{" "}
        <code>./src/*</code>. Set up Tailwind CSS v4 and import{" "}
        <code>src/styles/globals.css</code> from your entry point. Begin that
        stylesheet with <code>@import "tailwindcss";</code>.
      </p>
      <h2>Connect the registry</h2>
      <p>
        Create <code>components.json</code> in the project root. If you already
        have one, add the <code>@fig-cn</code> entry to your registries.
      </p>
      <CopyBlock text={config} label="registry configuration" />
      <h2>Install the theme and a button</h2>
      <CopyBlock
        text="npx shadcn@latest add @fig-cn/style @fig-cn/button"
        label="install command"
      />
      <p>
        Install the style once. The CLI adds the theme import and writes the{" "}
        <Link to="/components/$name" params={{ name: "button" }}>
          Button
        </Link>{" "}
        source to <code>src/components/ui</code>.
      </p>
      <CopyBlock
        text={
          'import { Button } from "@/components/ui/button";\n\nexport function App() {\n  return <Button>Save</Button>;\n}'
        }
        label="button example"
      />
    </div>
  );
}
