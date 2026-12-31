/**
 * Sky Theme Components - Alpine.js 组件注册入口
 */

import { createFloatingDock } from "./floating-dock.js";
import { createDesktopMenu, createHeaderController, createNavbarController } from "./alpine/navigation-controllers.js";
import { createShareModal } from "./alpine/share-modal.js";
import { createThemeToggle } from "./alpine/theme-toggle.js";
import { welcomeWeatherCard } from "./alpine/weather-card.js";

function initializeAll() {
  Alpine.data("floatingDock", createFloatingDock);
  Alpine.data("shareModal", createShareModal);
  Alpine.data("headerController", createHeaderController);
  Alpine.data("navbarController", createNavbarController);
  Alpine.data("desktopMenu", createDesktopMenu);
  Alpine.data("createThemeToggle", createThemeToggle);
  Alpine.data("welcomeWeatherCard", welcomeWeatherCard);
}

export { initializeAll };
