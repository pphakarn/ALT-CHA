import React from "react";
import { Composition } from "remotion";
import { MascotPromo } from "./MascotPromo";
import { VIDEO_CONFIG } from "./script";

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="MascotPromo"
      component={MascotPromo}
      durationInFrames={VIDEO_CONFIG.durationInFrames}
      fps={VIDEO_CONFIG.fps}
      width={VIDEO_CONFIG.width}
      height={VIDEO_CONFIG.height}
    />
  );
};
