import { mountCatalogDirectory } from "../../apps/links/catalog-directory.js";
import { mountLinksApp } from "../../apps/links/runtime.js";
import { createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount } = page;

page.onMount((context) => mountLinksApp(context, { mountDirectory: mountCatalogDirectory }));
