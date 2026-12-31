import { invoke as tauriInvoke, type InvokeArgs, type InvokeOptions } from "@tauri-apps/api/core";
import { embedded } from "./embed";

/** Runs a backend command: the program's own, or the plugin's inside another app (embed.ts). */
export function invoke<T>(cmd: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  return tauriInvoke<T>(embedded ? `plugin:gitpilot|${cmd}` : cmd, args, options);
}
