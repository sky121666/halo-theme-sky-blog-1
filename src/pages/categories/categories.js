/**
 * 分类索引与归档页共用脚本。
 * 分类切换和翻页由真实链接交给 Halo/Swup 处理，确保 URL、分页器与每页文章数一致。
 */
import './categories.css';
import { createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount, registerAlpine } = page;

function registerCategoryComponents() {
  const emptyPage = () => ({});
  Alpine.data('categoriesPage', emptyPage);
  Alpine.data('categoryArchive', emptyPage);
}

page.useAlpine(registerCategoryComponents);
