import { brand } from "@multica/core/brand";
import { toFumadocsSource } from "fumadocs-mdx/runtime/server";
import { docs } from "@/.source/server";
import { loader } from "fumadocs-core/source";
import { i18n } from "./i18n";

export const source = loader({
  baseUrl: "/",
  source: toFumadocsSource(
    docs.docs.map(page => /(?:changelog|privacy|terms|license)/i.test(page.info.path) ? page : ({
      ...page,
      title: page.title.replaceAll("Multica", brand.name),
      description: page.description?.replaceAll("Multica", brand.name),
    })),
    docs.meta.map(meta => ({...meta, title: meta.title?.replaceAll("Multica", brand.name)})),
  ),
  i18n,
});
