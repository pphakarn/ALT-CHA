import React from "react";
import { AbsoluteFill, useCurrentFrame } from "remotion";

export const CuttingMatBg: React.FC = () => {
  const frame = useCurrentFrame();
  // Very subtle drift so the background feels alive without distracting
  const driftY = Math.sin(frame * 0.02) * 4;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#297A5B",
        overflow: "hidden",
      }}
    >
      {/* Subtle radial depth lighting */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at 38% 36%, rgba(74, 178, 136, 0.42) 0%, rgba(33, 108, 79, 0.2) 55%, rgba(18, 66, 48, 0.55) 100%)",
        }}
      />

      {/* Cutting mat minor + major grid */}
      <svg
        width="1080"
        height="1960"
        style={{
          position: "absolute",
          top: -20 + driftY,
          left: 0,
          opacity: 0.42,
        }}
      >
        <defs>
          <pattern id="smallGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path
              d="M 24 0 L 0 0 0 24"
              fill="none"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="1"
            />
          </pattern>
          <pattern id="majorGrid" width="120" height="120" patternUnits="userSpaceOnUse">
            <rect width="120" height="120" fill="url(#smallGrid)" />
            <path
              d="M 120 0 L 0 0 0 120"
              fill="none"
              stroke="rgba(255,255,255,0.68)"
              strokeWidth="2"
            />
          </pattern>
        </defs>
        <rect width="1080" height="1960" fill="url(#majorGrid)" />

        {/* Subtle cutting-mat registration border & ruler ticks */}
        <rect
          x="36"
          y="48"
          width="1008"
          height="1824"
          fill="none"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="3"
        />
        {Array.from({ length: 15 }).map((_, i) => (
          <text
            key={i}
            x={72 + i * 68}
            y={76}
            fill="rgba(255,255,255,0.55)"
            fontSize="16"
            fontFamily="monospace"
            fontWeight="700"
          >
            {String(i + 1).padStart(2, "0")}
          </text>
        ))}
      </svg>
    </AbsoluteFill>
  );
};
