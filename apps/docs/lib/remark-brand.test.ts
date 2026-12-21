// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { Root } from "mdast";
vi.mock("@multica/core/brand", () => ({brand: {custom:true,name:"Example & Co"}}));
import { remarkBrand } from "./remark-brand";

it("brands prose without changing command identifiers or link destinations", () => {
  const tree: Root = {type:"root", children:[{type:"paragraph", children:[
    {type:"text",value:"Welcome to Multica"},
    {type:"inlineCode",value:"multica daemon start"},
    {type:"link",url:"https://multica.ai",children:[{type:"text",value:"Multica docs"}]},
  ]}]};
  remarkBrand()(tree, {path:"guide.mdx"} as Parameters<ReturnType<typeof remarkBrand>>[1]);
  expect(JSON.stringify(tree)).toContain("Welcome to Example & Co");
  expect(JSON.stringify(tree)).toContain("multica daemon start");
  expect(JSON.stringify(tree)).toContain('"url":"https://multica.ai"');
});
it("preserves historical and legal source attribution", () => {
  const tree: Root = {type:"root",children:[{type:"paragraph",children:[{type:"text",value:"Multica copyright"}]}]};
  remarkBrand()(tree, {path:"license.mdx"} as Parameters<ReturnType<typeof remarkBrand>>[1]);
  expect(JSON.stringify(tree)).toContain("Multica copyright");
});
