import type { SysInfo } from "../api/types";

/** What to paste into a support request. Leaves out the hostname and IP address on purpose. */
export function supportText(info: SysInfo, version: string): string {
  return [
    `NVIDIA Jetson Orin Nano Getting Started v${version}`,
    `Model: ${info.model}`,
    `OS: ${info.os}`,
    `Kernel: ${info.kernel}`,
    `Jetson Linux: ${info.l4t}`,
  ].join("\n");
}
