import type { SwitchProps } from "react-native";

const Switch = require("react-native-web/dist/exports/Switch")
  .default as typeof import("react-native").Switch;

/** react-native-web draws a switch that is on with a thumb colour of its own; Android's has one. */
export default function CanvasSwitch(props: SwitchProps) {
  const web = { activeThumbColor: props.thumbColor };
  return <Switch {...props} {...web} />;
}
