import React from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";

interface TitleCardProps {
  line1: string;
  line2: string;
  accentColor: string;
  sceneLocalFrame: number;
}

export const TitleCard: React.FC<TitleCardProps> = ({
  line1,
  line2,
  accentColor,
  sceneLocalFrame,
}) => {
  const { fps } = useVideoConfig();

  const boxPop = spring({
    frame: sceneLocalFrame,
    fps,
    config: { damping: 12, stiffness: 180, mass: 0.7 },
  });

  const line2Pop = spring({
    frame: Math.max(0, sceneLocalFrame - 8),
    fps,
    config: { damping: 11, stiffness: 170, mass: 0.7 },
  });

  return (
    <div
      style={{
        position: "absolute",
        top: 150,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          backgroundColor: "#FFFFFF",
          border: "8px solid #18181B",
          borderRadius: 24,
          padding: "32px 54px",
          boxShadow: "14px 16px 0px #18181B",
          transform: `scale(${0.4 + boxPop * 0.6}) rotate(-2deg)`,
          opacity: boxPop,
          maxWidth: 900,
          textAlign: "left",
        }}
      >
        <div
          style={{
            fontFamily:
              "'Sukhumvit Set', 'Kanit', 'Thonburi', 'Noto Sans Thai', sans-serif",
            fontSize: 74,
            fontWeight: 900,
            lineHeight: 1.18,
            color: "#18181B",
            letterSpacing: "-0.5px",
          }}
        >
          {line1}
        </div>
        <div
          style={{
            fontFamily:
              "'Sukhumvit Set', 'Kanit', 'Thonburi', 'Noto Sans Thai', sans-serif",
            fontSize: 78,
            fontWeight: 900,
            lineHeight: 1.18,
            color: accentColor,
            marginTop: 6,
            transform: `translateY(${(1 - line2Pop) * 24}px)`,
            opacity: line2Pop,
          }}
        >
          {line2}
        </div>
      </div>
    </div>
  );
};
