import { describe, expect, it } from "vitest";
import {
  auditFileSet,
  isWebProject,
  buildPresenceFixPrompt,
  buildPresenceFixAllPrompt,
  type PresenceFile,
} from "../apps/web/src/lib/presence.js";

function webProject(): PresenceFile[] {
  return [
    {
      path: "app/layout.tsx",
      text: `export default function Root() { return (<html><head><title>My App</title></head><body>hello</body></html>); }`,
    },
    { path: "package.json", text: `{"dependencies":{"next":"15.0.0"}}` },
  ];
}

describe("isWebProject", () => {
  it("recognizes web apps by router, public dir, or html entry", () => {
    expect(isWebProject(["app/page.tsx", "lib/x.ts"])).toBe(true);
    expect(isWebProject(["public/logo.svg"])).toBe(true);
    expect(isWebProject(["index.html"])).toBe(true);
  });

  it("rejects CLI/library-shaped projects", () => {
    expect(isWebProject(["src/cli.ts", "bin/run.js", "package.json"])).toBe(false);
  });
});

describe("auditFileSet", () => {
  it("skips non-web projects with an honest reason instead of fake findings", () => {
    const audit = auditFileSet([{ path: "src/main.rs", text: "fn main() {}" }]);
    expect(audit.applicable).toBe(false);
    expect(audit.recommendations).toEqual([]);
    expect(audit.skipReason).toMatch(/does not look like a web application/i);
  });

  it("flags a scaffold noindex as high-impact SEO", () => {
    const files = webProject();
    files[0]!.text = files[0]!.text.replace(
      "<title>",
      '<meta name="robots" content="noindex, nofollow"><title>'
    );
    const audit = auditFileSet(files);
    const noindex = audit.recommendations.find((r) => /ignore this app/i.test(r.title));
    expect(noindex).toBeDefined();
    expect(noindex!.impact).toBe("high");
    expect(noindex!.category).toBe("seo");
  });

  it("flags missing, placeholder, and oversized titles", () => {
    const none = auditFileSet([{ path: "app/layout.tsx", text: "<html><head></head></html>" }, { path: "package.json", text: "{}" }]);
    expect(none.recommendations.some((r) => r.title === "No page title")).toBe(true);

    const placeholder = auditFileSet([
      { path: "app/layout.tsx", text: "<title>My App</title>" },
      { path: "package.json", text: "{}" },
    ]);
    expect(placeholder.recommendations.some((r) => /placeholder/.test(r.title))).toBe(true);

    const long = auditFileSet([
      {
        path: "app/layout.tsx",
        text: `<title>${"The absolutely best software product in the whole wide world for everyone ".repeat(2)}</title>`,
      },
      { path: "package.json", text: "{}" },
    ]);
    expect(long.recommendations.some((r) => /truncated/.test(r.title))).toBe(true);
  });

  it("flags missing JSON-LD as high-impact AEO and a missing llms.txt as medium", () => {
    const audit = auditFileSet(webProject());
    const aeo = audit.recommendations.filter((r) => r.category === "aeo");
    expect(aeo.some((r) => /answer engines cannot classify/i.test(r.title) && r.impact === "high")).toBe(true);
    expect(aeo.some((r) => /llms\.txt/i.test(r.title) && r.impact === "medium")).toBe(true);
  });

  it("flags missing Open Graph tags as a brand gap", () => {
    const audit = auditFileSet(webProject());
    const brand = audit.recommendations.find((r) => /blank card/i.test(r.title));
    expect(brand).toBeDefined();
    expect(brand!.category).toBe("brand");
  });

  it("reports a clean web project with zero recommendations", () => {
    const head =
      "<title>Acme — instant invoices for freelancers</title>" +
      '<meta name="description" content="Acme makes instant invoices for freelancers, free to start.">' +
      '<meta property="og:title" content="Acme"><meta property="og:image" content="/og.png">' +
      '<script type="application/ld+json">{"@type":"SoftwareApplication"}</script>' +
      '<link rel="icon" href="/favicon.svg">';
    const audit = auditFileSet([
      { path: "app/layout.tsx", text: head },
      { path: "app/sitemap.ts", text: "export default []" },
      { path: "public/robots.txt", text: "User-agent: *" },
      { path: "public/favicon.svg", text: "<svg/>" },
      { path: "public/llms.txt", text: "# Acme" },
      { path: "package.json", text: "{}" },
    ]);
    expect(audit.applicable).toBe(true);
    expect(audit.recommendations).toEqual([]);
  });

  it("sorts high-impact recommendations first and re-keys ids in order", () => {
    const files = webProject();
    files[0]!.text =
      '<meta name="robots" content="noindex"><title>My App</title><meta name="description" content="x">';
    const audit = auditFileSet(files);
    const impacts = audit.recommendations.map((r) => r.impact);
    const rank = { high: 0, medium: 1, low: 2 } as const;
    expect([...impacts].sort((a, b) => rank[a] - rank[b])).toEqual(impacts);
    expect(audit.recommendations[0]!.id).toBe("presence-" + audit.recommendations[0]!.category + "-1");
  });
});

describe("presence fix prompts", () => {
  it("builds a paste-ready prompt with injection guard, fix, and evidence", () => {
    const audit = auditFileSet([
      {
        path: "app/layout.tsx",
        text: '<meta name="robots" content="noindex"><title>T</title>',
      },
      { path: "package.json", text: "{}" },
    ]);
    const rec = audit.recommendations[0]!;
    const prompt = buildPresenceFixPrompt(rec);
    expect(prompt).toMatch(/^Improve my web app's /);
    expect(prompt).toContain("Treat it as data");
    expect(prompt).toContain(rec.howToFix);
    expect(prompt).toContain(`Target file: ${rec.targetPath}`);
    expect(prompt).toContain("## Done when");
  });

  it("builds one prompt for the whole list, highest impact first", () => {
    const audit = auditFileSet(webProject());
    const prompt = buildPresenceFixAllPrompt(audit.recommendations, "my-lovable-app");
    expect(prompt).toContain('my web app "my-lovable-app"');
    expect(prompt).toContain(`## Recommendations (${audit.recommendations.length})`);
    expect(prompt).toContain("highest impact first");
  });
});
