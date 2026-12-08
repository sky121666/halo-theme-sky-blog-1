/**
 * Sky Theme Components - Alpine.js 组件模块入口
 * 各子域已拆分至 ./alpine/ 目录，此处保持对外命名导出与 initializeAll() 契约不变。
 */

import { createFloatingDock } from "./floating-dock.js";
import { onlineStats } from "./online-stats.js";
import { createDesktopMenu, createHeaderController, createNavbarController } from "./alpine/navigation-controllers.js";
import { createShareModal } from "./alpine/share-modal.js";
import { createThemeToggle } from "./alpine/theme-toggle.js";
import { degToDir, welcomeWeatherCard } from "./alpine/weather-card.js";

function initializeAll() {
  Alpine.data("floatingDock", createFloatingDock);
  Alpine.data("shareModal", createShareModal);
  Alpine.data("headerController", createHeaderController);
  Alpine.data("navbarController", createNavbarController);
  Alpine.data("desktopMenu", createDesktopMenu);
  Alpine.data("createThemeToggle", createThemeToggle);
  Alpine.data("welcomeWeatherCard", welcomeWeatherCard);
  Alpine.data("onlineStats", onlineStats);
}

export {
  initializeAll,
  createFloatingDock,
  createShareModal,
  createHeaderController,
  createNavbarController,
  createDesktopMenu,
  createThemeToggle,
  welcomeWeatherCard,
  degToDir,
  onlineStats,
};
