import { extensions } from "../../.blood/engine";

export type ExtensionAction = "install" | "enable" | "resume" | "reload" | "disable";
export type Feature = {
  id: string;
  name: string;
  description: string;
  state: "available" | "disabled" | "running" | "failed" | "external";
  actions: ExtensionAction[];
  reason: string;
};
export type ExtensionSettings = {
  enabled: boolean;
  canDisable: boolean;
  items: Feature[];
};
export type ExtensionChange = {
  id: string;
  action: ExtensionAction | "turn-off";
  allowHost: boolean;
  confirmed: true;
};

export function extensionPlan(snapshot: Parameters<typeof extensions>[0]) {
  return extensions<ExtensionSettings>(snapshot);
}
