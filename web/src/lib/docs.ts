/**
 * Guides shown on the Docs page. Every link was opened and checked when it was added; they live
 * on other sites, so one can still move later. Descriptions follow each page's own summary, and
 * are left out where we do not know what the page says.
 */

import aiLabArt from "../assets/jetson-ai-lab.jpg";

import type { SourceLogoId } from "../components/SourceLogo";

export type DocSource = "nvidia" | "cytron";

export interface DocLink {
  title: string;
  href: string;
  source: DocSource;
  group: string;
  description?: string;
  /** Shown in "Start here", in this order. */
  start?: number;
  /** Small mark for cards that link to a site or list instead of one guide. */
  logo?: SourceLogoId;
  /** Preview picture shown on the card. Cards without one show a plain placeholder. */
  image?: string;
  /** The Jetson Linux major release (the R in R36) this guide is written for. */
  release?: number;
}

/** The big headings the page groups guides under, in order. */
export const SOURCES: readonly DocSource[] = ["nvidia", "cytron"];

export const SOURCE_NOTE: Record<DocSource, string> = {
  nvidia: "Official guides and resources from NVIDIA",
  cytron: "Tutorials and community from Cytron",
};

export const SOURCE_LABEL: Record<DocSource, string> = {
  nvidia: "NVIDIA",
  cytron: "Cytron",
};

const NVIDIA = "Resources";
const SETUP = "Set up and upgrade";
const AI = "AI on the Orin Nano";
const INSTALL = "Install and update";
const SOFTWARE = "Software and tools";
const CAMERA = "Camera and GPIO";
const AGENTS = "AI agents";

export const DOCS: readonly DocLink[] = [
  {
    title: "Getting started with the Jetson Orin Nano Developer Kit",
    href: "https://docs.nvidia.com/jetson/orin-nano-devkit/user-guide/latest/quick_start.html",
    source: "nvidia",
    image:
      "https://www.nvidia.com/content/dam/en-zz/Solutions/gtcf22/embedded-systems/jetson-orin/nvidia-jetson-orin-og.jpg",
    group: NVIDIA,
    start: 1,
    description: "NVIDIA's user guide: set up, flash and boot the kit for the first time.",
  },
  {
    title: "JetPack SDK",
    href: "https://developer.nvidia.com/embedded/jetpack",
    source: "nvidia",
    image: "https://d29g4g2dyqv443.cloudfront.net/sites/default/files/akamai/jetpack-sdk.jpg",
    group: NVIDIA,
    description:
      "The Jetson software stack, with Jetson Linux, CUDA and TensorRT, and release notes.",
  },
  {
    title: "Jetson downloads",
    href: "https://developer.nvidia.com/embedded/downloads",
    source: "nvidia",
    image:
      "https://d29g4g2dyqv443.cloudfront.net/sites/default/files/akamai/embedded/images/jetson-developer-kit-850x480.jpg",
    group: NVIDIA,
    description: "Flash images, SDK Manager and other tools.",
  },
  {
    title: "Jetson documentation",
    href: "https://docs.nvidia.com/jetson/",
    source: "nvidia",
    image:
      "https://www.nvidia.com/content/dam/en-zz/Solutions/intelligent-machines/embedded-systems/jetson-orin-og.jpg",
    group: NVIDIA,
    description: "Developer guides and release notes for Jetson Linux.",
  },
  {
    title: "Jetson AI Lab",
    href: "https://www.jetson-ai-lab.com/",
    source: "nvidia",
    image: aiLabArt,
    group: NVIDIA,
    start: 3,
    description: "Tutorials for running language, vision and robotics models on Jetson.",
  },
  {
    title: "Jetson Orin Nano Super Developer Kit",
    href: "https://www.nvidia.com/en-us/autonomous-machines/embedded-systems/jetson-orin/nano-super-developer-kit/",
    source: "nvidia",
    image:
      "https://www.nvidia.com/content/dam/en-zz/Solutions/autonomous-machines/embedded-systems/nano-super-developer-kit/jetson-orin-nano-super-developer-kit-og.jpg",
    group: NVIDIA,
    description: "Specifications and what is in the box.",
  },

  {
    title: "Update Jetson firmware (JetPack 6.x update path)",
    href: "https://docs.nvidia.com/jetson/orin-nano-devkit/user-guide/latest/update_firmware.html",
    source: "nvidia",
    image:
      "https://docs.nvidia.com/jetson/orin-nano-devkit/user-guide/latest/_images/fw-update_from_36-4.3.JPG",
    group: INSTALL,
    description:
      "Check the UEFI firmware version and update the QSPI firmware before booting JetPack 6 or the JetPack 7.2.1 ISO.",
  },
  {
    title: "Install JetPack with SDK Manager",
    href: "https://docs.nvidia.com/sdk-manager/install-with-sdkm-jetson/index.html",
    source: "nvidia",
    group: INSTALL,
    image: "https://docs.nvidia.com/sdk-manager/_images/jetpack72-jetsonboard-step2.png",
    description:
      "Set up the host computer, pick components, flash Jetson Linux and finish setup. Also covers repair and recovery.",
  },
  {
    title: "Set up JetPack on the Orin Nano Developer Kit",
    href: "https://docs.nvidia.com/jetson/orin-nano-devkit/user-guide/latest/setup_jetpack.html",
    source: "nvidia",
    image:
      "https://docs.nvidia.com/jetson/orin-nano-devkit/user-guide/latest/_images/jetson-orin-nano-dev-kit-sd-slot.jpg",
    group: INSTALL,
    description:
      "Install JetPack components with apt, check your JetPack release, or reinstall with SDK Manager.",
  },

  {
    title: "reComputer vs. NVIDIA Jetson developer kits",
    href: "https://my.cytron.io/tutorial/difference-between-recomputer-nvidia-jetson",
    source: "cytron",
    group: SETUP,
    image:
      "https://static.cytron.io/image/tutorial/difference-between-recomputer-nvidia-jetson/thumbnail-nvidia-ai.png",
    description: "How reComputer, built for long-term deployment, differs from the developer kits.",
  },
  {
    title: "How to install JetPack 7.2 on Jetson Orin Nano Super",
    href: "https://my.cytron.io/tutorial/how-to-install-jetPack-7.2-on-jetson-orin-nano-super",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/how-to-install-jetpack-7.2-on-jetson-orin-nano-sup/6210700522122055303.jpg",
    group: SETUP,
    start: 2,
    release: 39,
    description:
      "Flash the new Jetson ISO installer, install Jetson Linux 39.2 and enable MAXN SUPER mode.",
  },
  {
    title: "Upgrade Jetson Orin Nano to Super using NVIDIA SDK Manager",
    href: "https://my.cytron.io/tutorial/upgrade-jetson-orin-nano-to-super-using-nvidia-sdk-manager",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/upgrade-jetson-orin-nano-to-super-using-nvidia-sdk-manager/thumbnail-nvidia-ai-4.png",
    group: SETUP,
    description: "Use NVIDIA SDK Manager on an x86 Linux computer, with an NVMe SSD.",
  },
  {
    title: "Upgrade your Jetson Orin Nano to Super using a microSD card",
    href: "https://my.cytron.io/tutorial/upgrade-your-jetson-orin-nano-to-the-super-powered-version",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/upgrade-your-jetson-orin-nano-to-the-super-powered/thumbnail-nvidia-ai-11.png",
    group: SETUP,
    description: "Get the Super performance and memory modes with a software update.",
  },
  {
    title: "How to upgrade to JetPack 6.2.2 using APT",
    href: "https://my.cytron.io/tutorial/upgrade-jetpack-6-2-2-using-apt-orin-nano",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/upgrade-jetpack-6-2-2-using-apt-orin-nano/thumbnail-nvidia-ai-2.png",
    group: SETUP,
    release: 36,
    description:
      "Upgrade Orin devices with APT. Covers requirements, steps and how to check it worked.",
  },

  {
    title: "Install Ubuntu on the host computer for Jetson (x86)",
    href: "https://my.cytron.io/tutorial/how-to-install-ubuntu-os-on-host-computer-x86-for-",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/how-to-install-ubuntu-os-on-host-computer-x86-for/thumbnail-nvidia-ai-8.png",
    group: SETUP,
    description: "Set up the Ubuntu PC that NVIDIA SDK Manager needs to flash your Jetson.",
  },
  {
    title: "Upgrade JetPack 6.1 to 6.2 on an SSD install",
    href: "https://my.cytron.io/tutorial/upgrading-jetpack-6.1-to-jetpack-6.2-on-jetson-orin-nano-SSD-installation",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/updating-jetpack-6.1-to-jetpack-6.2-on-jetson-orin/thumbnail-nvidia-ai-1.png",
    group: SETUP,
    release: 36,
    description: "Move an Orin Nano from JetPack 6.1 to 6.2 without losing your files.",
  },
  {
    title: "JetPack 6.1 vs. 6.2 on the Orin Nano Super",
    href: "https://my.cytron.io/tutorial/jetpack-6.1-vs-6.2:-performance-feature-comparison-on-jetson-orin-nano-super",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/jetpack-6.1-vs-6.2-performance-feature-comparison/performance--feature-1.jpg",
    group: SETUP,
    release: 36,
    description: "What changes between the two releases, including performance and new features.",
  },
  {
    title: "Set up Docker on JetPack 6.2",
    href: "https://my.cytron.io/tutorial/docker-setup-for-jetson-orin-nano-super-jp6.2",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/docker-setup-for-jetson-orin-nano-super-jp6.2/thumbnail-nvidia-ai-6.png",
    group: SOFTWARE,
    release: 36,
    description: "Install and configure Docker, which JetPack 6.2 no longer includes.",
  },
  {
    title: "Install conda on the Orin Nano Super",
    href: "https://my.cytron.io/tutorial/p-conda-on-jetson-orin-nano-super",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/p-conda-on-jetson-orin-nano-super/thumbnail-nvidia-ai-5.png",
    group: SOFTWARE,
    description: "Set up conda for your Python environments.",
  },
  {
    title: "Build OpenCV with CUDA support",
    href: "https://my.cytron.io/tutorial/build-opencv-with-cuda-support-for-jetson",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/build-opencv-with-cuda-support-for-jetson/thumbnail-nvidia-ai-3.png",
    group: SOFTWARE,
    description: "Compile OpenCV so computer vision runs on the Jetson GPU.",
  },
  {
    title: "Fix \u201cJetPack not installed\u201d in jtop",
    href: "https://my.cytron.io/tutorial/fixing-jtop-for-jetson-jetpack-6-2",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/fixing-jtop-for-jetson-jetpack-6-2/thumbnail-nvidia-ai-2.png",
    group: SOFTWARE,
    release: 36,
    description: "Check, install or repair the JetPack packages so jtop shows them.",
  },
  {
    title: "Fix Chromium not starting on Jetson Orin",
    href: "https://my.cytron.io/tutorial/fixing-browser-on-orin-nano",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/fixing-browser-on-orin-nano/thumbnail-nvidia-ai-4.png",
    group: SOFTWARE,
    description: "Get the browser working again after an update or a fresh flash.",
  },
  {
    title: "Modelfiles for Ollama on the Orin Nano",
    href: "https://my.cytron.io/tutorial/ollama-modelfile-orin-nano",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/ollama-modelfile-orin-nano/thumbnail-nvidia-ai-15.png",
    group: SOFTWARE,
    description: "Create and customise Modelfiles to change how your Ollama models behave.",
  },
  {
    title: "Install the Raspberry Pi HQ camera driver",
    href: "https://my.cytron.io/tutorial/how-to-install-driver-raspberry-pi-hq-camera-in-nvidia-jetson-orin-nano",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/how-to-install-drive-rpi-hq-camera-in-nvidia-jetson-orin-nano/thumbnail-nvidia-ai-5.png",
    group: CAMERA,
    description: "Install and configure the driver so the HQ camera works on the Orin Nano.",
  },
  {
    title: "Auto detect the IMX219 camera with Jetson-IO",
    href: "https://my.cytron.io/tutorial/enabling-auto-detection-for-IMX219-on-jetpack6.2-using-jetson-IO",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/enabling-auto-detection-for-imx219-on-jetpack6.2-u/thumbnail-nvidia-ai.png",
    group: CAMERA,
    release: 36,
    description: "Set up the 24-pin CSI connector so JetPack 6.2 detects the IMX219 on its own.",
  },
  {
    title: "Fix broken GPIO pins on JetPack 6.2",
    href: "https://my.cytron.io/tutorial/jetson-orin-nano-gpio-fix-jetpack-6-2",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/jetson-orin-nano-gpio-fix-jetpack-6-2/thumbnail-nvidia-ai-1.png",
    group: CAMERA,
    release: 36,
    description: "Repair GPIO that stopped working after updating to JetPack 6.2.",
  },
  {
    title: "Blink an LED with the GPIO pins",
    href: "https://my.cytron.io/tutorial/use-led-with-nvidia-jetson-orin-nano-gpio",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/use-nvidia-jetson-orin-nano-gpio-to-blink-led/thumbnail-nvidia-ai-3.png",
    group: CAMERA,
    description: "Your first steps with the 40-pin header.",
  },
  {
    title: "Use a buzzer with the GPIO pins",
    href: "https://my.cytron.io/tutorial/use-buzzer-with-nvidia-jetson-orin-nano-gpio",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/use-buzzer-with-nvidia-jetson-orin-nano-gpio/thumbnail-nvidia-ai-2.png",
    group: CAMERA,
    description: "Drive a buzzer from the expansion header.",
  },
  {
    title: "Install PyTorch with CUDA on the Jetson Orin Nano Super",
    href: "https://my.cytron.io/tutorial/pytorch-for-jetson-orin-nano",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/pytorch-for-jetson-orin-nano/thumbnail-nvidia-ai-16.png",
    group: AI,
    description: "Set up GPU-accelerated deep learning with PyTorch and CUDA.",
  },
  {
    title: "Build a local RAG system on the Jetson Orin Nano Super",
    href: "https://my.cytron.io/tutorial/building-rag-system-nvidia-orin-nano-local",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/building-rag-system-nvidia-orin-nano-local/thumbnail-nvidia-ai-18.png",
    group: AI,
    description:
      "Answer questions from your own documents with ChromaDB, nomic-embed-text and Ollama.",
  },
  {
    title: "Google Gemma 2 personal assistant on the Jetson Orin Nano",
    href: "https://my.cytron.io/tutorial/jetson-orin-nano-google-gemma-2-personal-assistant",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/jetson-orin-nano-google-gemma-2-personal-assistant/thumbnail-nvidia-ai-10.png",
    group: AI,
    description: "Run a Jarvis-like assistant with Google Gemma 2, RAG and Piper text to speech.",
  },
  {
    title: "AI-assisted workflows with Jetson Device Skills",
    href: "https://my.cytron.io/tutorial/ai-assisted-workflows-with-jetson-device-skills",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/ai-assisted-workflows-with-jetson-device-skills/6244798645442121694.jpg",
    group: AI,
  },

  {
    title: "Run DeepSeek R1 with Ollama and Open WebUI",
    href: "https://my.cytron.io/tutorial/deepseek-r1-on-nvidia-jetson-orin-nano-super",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/deepseek-r1-on-nvidia-jetson-orin-nano-super/thumbnail-nvidia-ai-6.png",
    group: AI,
    description: "Deploy DeepSeek R1 locally and see the speed in each power mode.",
  },
  {
    title: "Hand gesture recognition with MediaPipe and OpenCV",
    href: "https://my.cytron.io/tutorial/nvidia-jetson-orin-nano-super-gesture-recognition",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/nvidia-jetson-orin-nano-super-gesture-recognition/thumbnail-nvidia-ai-7.png",
    group: AI,
    description: "Build a real-time hand gesture recogniser in Python.",
  },
  {
    title: "Text to speech with F5-TTS",
    href: "https://my.cytron.io/tutorial/nvidia-jetson-orin-nanotext-to-speech-synthesis-with-f5-tts",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/nvidia-jetson-orin-nanotext-to-speech-synthesis-wi/thumbnail-nvidia-ai-14.png",
    group: AI,
    description: "Run high-quality speech synthesis on the Jetson.",
  },
  {
    title: "Audio transcription with OpenAI Whisper",
    href: "https://my.cytron.io/tutorial/nvidia-jetson-orin-nano-audio-transcription-using-openai-whisper",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/nvidia-jetson-orin-nano-audio-transcription-using-openai-whisper/thumbnail-nvidia-ai-12.png",
    group: AI,
    description: "Turn speech into text on the Jetson.",
  },
  {
    title: "Speech to text and language translation",
    href: "https://my.cytron.io/tutorial/nvidia-jetson-orin-nano-speech-to-text-ai-language-translation",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/nvidia-jetson-orin-nano-speech-to-text-ai-language-translation/thumbnail-nvidia-ai-13.png",
    group: AI,
    description: "Transcribe with Whisper and translate with a Hugging Face model.",
  },
  {
    title: "AI table monitoring system",
    href: "https://my.cytron.io/tutorial/ai-table-monitoring-system-with-nvidia-jetson-orin-nano",
    source: "cytron",
    image:
      "https://static.cytron.io/image/tutorial/ai-table-monitoring-system-with-nvidia-jetson-orin/thumbnail-nvidia-ai-9.png",
    group: AI,
    description: "A simple computer vision project on the Orin Nano Training Kit.",
  },
  {
    title: "OpenClaw bot setup on the Jetson Orin Nano",
    href: "https://my.cytron.io/tutorial/openclaw-bot-installation-and-setup-guide-for-nvid",
    source: "cytron",
    group: AGENTS,
    image:
      "https://static.cytron.io/image/tutorial/openclaw-bot-installation-and-setup-guide-for-nvid/openclaw-bot-installation-and-setup-guide-for-nvidia-jetson-orin-nano.png",
    description: "Install OpenClaw and set it up to automate device control with local AI models.",
  },
  {
    title: "OpenClaw advanced configuration guide",
    href: "https://my.cytron.io/tutorial/openclaw-advanced-configuration-guide",
    source: "cytron",
    group: AGENTS,
    image:
      "https://static.cytron.io/image/tutorial/openclaw-advanced-configuration-guide/openclaw-advanced-configuration-guide.png",
    description: "More OpenClaw settings. Builds on the setup guide above.",
  },
  {
    title: "NemoClaw and OpenShell on the Jetson Orin Nano",
    href: "https://my.cytron.io/tutorial/the-definitive-guide-to-nemoclaw--openshell-integration-on-orin-nano",
    source: "cytron",
    group: AGENTS,
    image:
      "https://static.cytron.io/image/tutorial/the-definitive-guide-to-nemoclaw-openshell-integra/nemoclaw--openshell-guide-for-orin-nano.png",
    description: "Install NemoClaw and build a sandbox for autonomous AI agents.",
  },
];

/** Sites and lists that hold more than we show here. Each card carries a mark instead of a picture. */
export const MORE: readonly DocLink[] = [
  {
    title: "NVIDIA Developer Forums: Jetson",
    href: "https://forums.developer.nvidia.com/c/robotics-edge-computing/jetson-systems/70",
    source: "nvidia",
    group: "More",
    logo: "nvidia",
    description: "Search answers or ask a question, read by NVIDIA engineers and the community.",
  },
  {
    title: "Jetson community projects",
    href: "https://developer.nvidia.com/embedded/community/jetson-projects",
    source: "nvidia",
    group: "More",
    logo: "nvidia",
    description: "Projects built on Jetson by the community, for ideas and code to start from.",
  },
  {
    title: "NVIDIA Developer on YouTube",
    href: "https://www.youtube.com/@NVIDIADeveloper",
    source: "nvidia",
    group: "More",
    logo: "youtube",
    description: "Talks, demos and walkthroughs from NVIDIA's developer channel.",
  },
  {
    title: "Hello AI World (jetson-inference)",
    href: "https://github.com/dusty-nv/jetson-inference",
    source: "nvidia",
    group: "More",
    logo: "github",
    description: "A guide to running image, object and pose models with TensorRT on Jetson.",
  },
  {
    title: "Jetson containers",
    href: "https://github.com/dusty-nv/jetson-containers",
    source: "nvidia",
    group: "More",
    logo: "github",
    description: "Ready-made machine learning containers for Jetson and JetPack.",
  },
  {
    title: "All Jetson Orin Nano tutorials",
    href: "https://my.cytron.io/tutorial/orin-nano",
    source: "cytron",
    group: "More",
    logo: "cytron",
    description: "Cytron's full list of Orin Nano tutorials.",
  },
  {
    title: "All NVIDIA AI tutorials",
    href: "https://my.cytron.io/tutorial/nvidia-ai",
    source: "cytron",
    group: "More",
    logo: "cytron",
    description: "Cytron's wider NVIDIA collection, including Orin NX and AI agents.",
  },
  {
    title: "Jetson Orin Nano kits from Cytron",
    href: "https://my.cytron.io/c-jetson-orin/p-nvidia-jetson-orin-nano-8gb-kits",
    source: "cytron",
    group: "More",
    logo: "cytron",
    description: "Developer, Production, Deployment, Vision and Training kits.",
  },
  {
    title: "Cytron Jetson community on Telegram",
    href: "https://t.me/nvidiajetson_cytron",
    source: "cytron",
    group: "More",
    logo: "telegram",
    description: "Ask other Jetson users.",
  },
];

/** The guides to read first, in order. */
export const startHere = (list: readonly DocLink[]) =>
  list.filter((d) => d.start).sort((a, b) => (a.start ?? 0) - (b.start ?? 0));

/** Jetson Linux major release from /etc/nv_tegra_release ("# R36 (release), ..."), or null. */
export function jetsonLinuxMajor(l4t: string | null | undefined): number | null {
  const m = /\bR(\d{2,3})\b/.exec(l4t ?? "");
  return m?.[1] ? Number(m[1]) : null;
}

export interface ReleaseNote {
  match: boolean;
  text: string;
}

/** Whether a guide fits the release on this board; null when the guide does not say. */
export function releaseNote(doc: DocLink, board: number | null): ReleaseNote | null {
  if (!doc.release) return null;
  if (board === null) return { match: false, text: `For Jetson Linux ${doc.release}` };
  return board === doc.release
    ? { match: true, text: "Matches your board" }
    : { match: false, text: `For Jetson Linux ${doc.release}, yours is ${board}` };
}

/** Case-insensitive match on title, description and group; every word must appear. */
export function filterDocs(list: readonly DocLink[], query: string): DocLink[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter((d) => {
    const hay =
      `${d.title} ${d.description ?? ""} ${d.group} ${SOURCE_LABEL[d.source]}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
