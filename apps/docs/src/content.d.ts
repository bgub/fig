// The Vite config creates these files from repository Markdown before bundling.
// Keep a fresh checkout type-checkable before Vite has run.
declare module "*/generated/pages.json" {
  const pages: Array<{
    library: string;
    path: string;
    canonical: string;
    markdownPath: string;
    file: string;
    section: string;
    slug: string;
    title: string;
    description?: string;
    headings: Array<{ id: string; text: string; level: string }>;
  }>;
  export default pages;
}
declare module "*/generated/start.json" {
  const start: {
    prompt: string;
    html: string;
  };
  export default start;
}
declare module "*/generated/agent/documents.json" {
  const documents: Record<string, string>;
  export default documents;
}
declare module "*/generated/articles/overview.json" {
  const html: string;
  export default html;
}
