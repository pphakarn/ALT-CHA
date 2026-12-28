export interface SceneConfig {
  id: string;
  startFrame: number;
  durationFrames: number;
  titleLine1: string;
  titleLine2: string;
  accentColor: string;
  waveIntensity: number;
  speaking: boolean;
}

export const VIDEO_CONFIG = {
  width: 1080,
  height: 1920,
  fps: 30,
  durationInFrames: 360, // 12 seconds @ 30fps
  brandYellow: "#FEDA54",
  brandBlue: "#0047AB",
  accentRed: "#E53935",
  matGreen: "#2B7A5B",
};

export const SCENES: SceneConfig[] = [
  {
    id: "hook",
    startFrame: 0,
    durationFrames: 120,
    titleLine1: "ทุกแบรนด์ต้องมี",
    titleLine2: "คลิปมาสคอต!",
    accentColor: "#E53935",
    waveIntensity: 1.0,
    speaking: true,
  },
  {
    id: "features",
    startFrame: 120,
    durationFrames: 120,
    titleLine1: "เปลี่ยนมาสคอตนิ่งๆ",
    titleLine2: "ให้ขยับเล่าเรื่องได้",
    accentColor: "#0047AB",
    waveIntensity: 0.65,
    speaking: true,
  },
  {
    id: "cta",
    startFrame: 240,
    durationFrames: 120,
    titleLine1: "พร้อมทำคลิปจริง",
    titleLine2: "ส่งสคริปต์มาได้เลย!",
    accentColor: "#E53935",
    waveIntensity: 1.15,
    speaking: true,
  },
];

export const FEATURE_ITEMS = [
  {
    tag: "01",
    title: "มาสคอตแบรนด์เราเอง",
    subtitle: "ดึงลายเส้นจริง 100% ไม่เพี้ยน",
    bg: "#FEDA54",
    fg: "#0047AB",
  },
  {
    tag: "02",
    title: "หุ่นกระดาษข้อต่อขยับได้",
    subtitle: "ขอบขาว + หมุดข้อต่อสไตล์ Paper Cutout",
    bg: "#FFFFFF",
    fg: "#18181B",
  },
  {
    tag: "03",
    title: "แก้ข้อความ เรนเดอร์ใหม่",
    subtitle: "เปลี่ยนสคริปต์ได้ทันที 9:16 คมชัด",
    bg: "#0047AB",
    fg: "#FFFFFF",
  },
];
