import { brand } from "@multica/core/brand";
import { replaceSource } from "fumadocs-core/mdx-plugins/stringifier";
import type { Root, Text } from "mdast";

type Node = { type: string; value?: string; children?: Node[] };

/** Resolve application prose without changing commands, URLs or source attribution. */
export function remarkBrand() {
  return (tree: Root, file: Parameters<typeof replaceSource>[0]) => {
    if (!brand.custom || /(?:changelog|privacy|terms|license)/i.test(String(file.path ?? ""))) return;
    function visit(node: Node) {
      if (node.type === "code" || node.type === "inlineCode") return;
      if (node.type === "text" && node.value?.includes("Multica")) {
        node.value = node.value.replaceAll("Multica", brand.name);
        replaceSource(file, node as Text, node.value);
      }
      node.children?.forEach(visit);
    }
    visit(tree);
  };
}
