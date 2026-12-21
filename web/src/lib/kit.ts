/**
 * Facts about the Jetson Orin Nano 8GB kits, taken from Cytron's product page (checked December
 * 2026). Prices are left out on purpose: they change. Update this file if the kits change.
 */
export const KIT_PAGE = "https://my.cytron.io/c-jetson-orin/p-nvidia-jetson-orin-nano-8gb-kits";

export const COMPARE_HEAD = [
  "NVIDIA Jetson Orin Nano Developer Kit",
  "NVIDIA Jetson Orin Nano Super Developer Kit",
] as const;

/** Same hardware; the Super software unlocks higher clocks and a 25 W power mode. */
export const COMPARE: readonly { label: string; values: readonly [string, string] }[] = [
  { label: "AI performance", values: ["40 TOPS (sparse)", "67 TOPS (sparse)"] },
  { label: "GPU", values: ["Ampere, 1,024 CUDA cores, 32 Tensor cores", "Same"] },
  { label: "GPU clock", values: ["635 MHz", "1,020 MHz"] },
  {
    label: "CPU",
    values: ["6-core Arm Cortex-A78AE, 1.5 GHz", "6-core Arm Cortex-A78AE, 1.7 GHz"],
  },
  { label: "Memory", values: ["8 GB LPDDR5, 68 GB/s", "8 GB LPDDR5, 102 GB/s"] },
  { label: "Power modes", values: ["7 W, 15 W", "7 W, 15 W, 25 W"] },
];

export const CARRIER: readonly { label: string; value: string }[] = [
  { label: "Camera", value: "2 × MIPI CSI-2, 22-pin" },
  {
    label: "USB",
    value: "4 × USB Type-A 3.2 Gen2, and 1 × USB-C for debug and device mode only (not for power)",
  },
  {
    label: "Network",
    value: "Gigabit Ethernet (RJ45), plus a wireless card: 802.11ac and Bluetooth 5.0",
  },
  { label: "Display", value: "DisplayPort 1.2 (+MST)" },
  {
    label: "Storage",
    value: "microSD card (Developer Kit only), or an NVMe SSD in the M.2 Key-M slot",
  },
  {
    label: "Expansion",
    value:
      "M.2 Key-M slots (PCIe Gen3 x4 and x2) and an M.2 Key-E slot (PCIe x1, USB 2.0, UART, I2S, I2C)",
  },
];

/** Names as on Cytron's page. All use the 8 GB module. */
export const KITS: readonly { name: string; text: string }[] = [
  {
    name: "Developer Kit",
    text: "The NVIDIA Jetson Orin Nano Super Developer Kit on its own. For bench testing and prototyping: 12-month warranty, void if you use it for deployment.",
  },
  {
    name: "Production Kit",
    text: "Built by Cytron around NVIDIA's Orin Nano 8GB production module for 24/7 deployment. 36-month warranty.",
  },
  {
    name: "Deployment Kit",
    text: "Production module, a compatible carrier board, an aluminium case and a 256 GB NVMe SSD with JetPack 6.2 already loaded.",
  },
  {
    name: "Vision Deployment Kit",
    text: "As the Deployment Kit, with a 512 GB NVMe SSD, a USB camera and an extendable camera stand.",
  },
  {
    name: "Training Kit",
    text: "A Super Developer Kit pre-assembled in an aluminium case with antennas, a 256 GB SSD with JetPack 6.2 and a USB camera, for learning AI computer vision.",
  },
];
