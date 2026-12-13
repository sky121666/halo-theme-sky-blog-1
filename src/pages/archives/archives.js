/**
 * 归档页脚本
 * 模板位置：templates/archives.html
 */
import "./archives.css";
import { createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount, registerAlpine } = page;

page.useAlpine((Alpine) => {
  Alpine.data("archiveScroll", () => {
    let sections;
    let navSize;
    let onScroll;
    let headerOffset = 100;

    return {
      currentMonth: {},

      init() {
        // 月份随本页模板一次挂载。每年只展示一个月时，标题的默认月份始终正确。
        sections = Array.from(this.$el.children).flatMap((year) => {
          const months = year.querySelectorAll(".month-section");
          return months.length > 1 ? Array.from(months) : [];
        });
        if (sections.length) {
          onScroll = () => this.updateCurrentMonth();
          window.addEventListener("scroll", onScroll, { passive: true });
        }

        const nav = document.querySelector(".nav-wrapper .navbar");
        if (nav && typeof ResizeObserver === "function") {
          navSize = new ResizeObserver(() => {
            const inset = Math.ceil(nav.getBoundingClientRect().bottom) + 16;
            this.$el.style.setProperty("--archive-nav-clearance", `${inset}px`);
            headerOffset = Math.max(100, inset);
            this.updateCurrentMonth();
          });
          navSize.observe(nav);
        }
        this.updateCurrentMonth();
      },

      destroy() {
        navSize?.disconnect();
        if (onScroll) window.removeEventListener("scroll", onScroll);
      },

      updateCurrentMonth() {
        // 按文档顺序找最后一个进入标题区的月份。实时读取位置以兼容换行、缩放和延迟加载。
        let lo = 0;
        let hi = sections.length;
        let active;
        while (lo < hi) {
          const mid = Math.floor((lo + hi) / 2);
          const rect = sections[mid].getBoundingClientRect();
          if (rect.top <= headerOffset + 50) {
            if (rect.bottom > headerOffset) active = sections[mid];
            lo = mid + 1;
          } else {
            hi = mid;
          }
        }
        if (active) {
          const { year, month } = active.dataset;
          if (this.currentMonth[year] !== month) this.currentMonth[year] = month;
        }
        // 快速回到年份开头可能直接跳过首月的触发区，此时恢复模板的默认月份。
        const nextYear = sections[lo]?.dataset.year;
        if (nextYear && nextYear !== sections[lo - 1]?.dataset.year && this.currentMonth[nextYear]) {
          delete this.currentMonth[nextYear];
        }
      },
    };
  });
});
