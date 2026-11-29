export type QualityId = "low" | "recommended" | "high";

export interface Quality {
  id: QualityId;
  label: string;
  detail: string;
  bitrate: number;
  channels: 1 | 2;
}

export const QUALITIES: Record<QualityId, Quality> = {
  low: { id: "low", label: "Lowest", detail: "64 kbps mono. Smallest files, fine for speech.", bitrate: 64, channels: 1 },
  recommended: {
    id: "recommended",
    label: "Recommended",
    detail: "192 kbps stereo. Sounds like the original to most ears.",
    bitrate: 192,
    channels: 2,
  },
  high: { id: "high", label: "Highest", detail: "320 kbps stereo. The best MP3 can do.", bitrate: 320, channels: 2 },
};

/** Stitcher-only choice: join MP3 frames as they are, without re-encoding. */
export const ORIGINAL = "original" as const;
