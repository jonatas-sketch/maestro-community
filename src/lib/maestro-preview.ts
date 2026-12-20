/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { NativeDesk } from "../../shared/maestro-native";

export let nativeDesk: NativeDesk | undefined;
export function enableNativeDesk(value: NativeDesk) {
  nativeDesk = value;
  previewName = value.name;
  document.documentElement.dataset.maestro = "preview";
}

export let previewName: string | undefined;
