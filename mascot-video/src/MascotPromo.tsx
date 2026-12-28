import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";
import { CuttingMatBg } from "./components/CuttingMatBg";
import { MascotPuppet } from "./components/MascotPuppet";
import { SceneCards } from "./components/SceneCards";
import { TitleCard } from "./components/TitleCard";
import { SCENES } from "./script";

export const MascotPromo: React.FC = () => {
  const frame = useCurrentFrame();

  const activeScene =
    SCENES.find(
      (s) => frame >= s.startFrame && frame < s.startFrame + s.durationFrames
    ) ?? SCENES[SCENES.length - 1];

  const localFrame = frame - activeScene.startFrame;

  return (
    <AbsoluteFill>
      {/* 1. Green cutting-mat background */}
      <CuttingMatBg />

      {/* 2. Top paper-cutout Thai kinetic title box */}
      <TitleCard
        line1={activeScene.titleLine1}
        line2={activeScene.titleLine2}
        accentColor={activeScene.accentColor}
        sceneLocalFrame={localFrame}
      />

      {/* 3. Left-side paper-cutout cards / story elements */}
      <SceneCards sceneId={activeScene.id} localFrame={localFrame} />

      {/* 4. Bottom-right articulated paper-puppet mascot */}
      <MascotPuppet
        waveIntensity={activeScene.waveIntensity}
        speaking={activeScene.speaking}
        scale={1.06}
        x={335}
        y={820}
      />

      {/* 5. Bottom subtle progress bar */}
      <div
        style={{
          position: "absolute",
          bottom: 42,
          left: 56,
          right: 56,
          height: 10,
          borderRadius: 999,
          backgroundColor: "rgba(255,255,255,0.22)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            height: "100%",
            width: `${((frame + 1) / 360) * 100}%`,
            backgroundColor: "#FEDA54",
            borderRadius: 999,
          }}
        />
      </div>
    </AbsoluteFill>
  );
};
