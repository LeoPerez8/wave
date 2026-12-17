import { canvasDevice, type CanvasParams } from "@wave/core";
import { Appearance, Dimensions } from "react-native";
import { seedFilmGrainTheme, startFilmGrain } from "./filmGrain";
import { Storage } from "./kvStore";

/** Apply the URL before the router or any screen is imported. */
export const applyCanvasVariants = (params: CanvasParams): void => {
  const device = canvasDevice(params.device);
  const dimensions = {
    width: device.width,
    height: device.height,
    scale: device.pixelRatio,
    fontScale: params.fontScale,
  };
  // RNW otherwise reports the desktop viewport, including on browser resize.
  Dimensions.get = () => dimensions;
  Dimensions.addEventListener = () => ({ remove: () => {} });

  // The normal appearance module reads this before applying Uniwind's theme.
  Storage.setItemSync("settings.appearance", params.theme);
  Appearance.getColorScheme = () => params.theme;
  Appearance.addChangeListener = () => ({ remove: () => {} });
  document.documentElement.lang = params.lang;
  document.documentElement.classList.remove("light", "dark");
  document.documentElement.classList.add(params.theme);
  document.documentElement.style.colorScheme = params.theme;

  const style = document.createElement("style");
  style.textContent = `
    html, body { margin: 0; min-height: 100%; }
    body { background: #777; }
    #root {
      position: relative; flex: none; width: ${device.width}px; height: ${device.height}px;
      overflow: hidden; isolation: isolate;
      background: ${params.theme === "dark" ? "#000" : "#fff"};
    }
    #root::before, #root::after {
      content: ""; position: absolute; left: 0; right: 0; z-index: 99998;
      pointer-events: none; background: rgb(127 127 127 / 8%);
    }
    #root::before { top: 0; height: ${device.insets.top}px; }
    #root::after { bottom: 0; height: ${device.insets.bottom}px; }
  `;
  document.head.append(style);

  // Mock: film grain on Teal + Gold over Graphite (canvas only).
  seedFilmGrainTheme();
  startFilmGrain();
};
