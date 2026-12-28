import React from "react";
import { Img, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const RIG_W = 864;
const RIG_H = 1152;
const PIVOTS = {
  head: { x: 436, y: 538 },
  shoulder: { x: 318, y: 594 },
  elbow: { x: 252, y: 636 },
};

const BradPin: React.FC<{ x: number; y: number; size?: number }> = ({
  x,
  y,
  size = 36,
}) => {
  return (
    <div
      style={{
        position: "absolute",
        left: x - size / 2,
        top: y - size / 2,
        width: size,
        height: size,
        borderRadius: "50%",
        background:
          "radial-gradient(circle at 32% 30%, #FFFFFF 0%, #D9E2EC 38%, #829AB1 78%, #486581 100%)",
        border: "3.5px solid #243B53",
        boxShadow: "0 4px 8px rgba(0,0,0,0.45), inset 0 2px 3px rgba(255,255,255,0.8)",
        pointerEvents: "none",
      }}
    />
  );
};

interface MascotPuppetProps {
  waveIntensity?: number;
  speaking?: boolean;
  scale?: number;
  x?: number;
  y?: number;
}

export const MascotPuppet: React.FC<MascotPuppetProps> = ({
  waveIntensity = 1,
  speaking = true,
  scale = 1.08,
  x = 310,
  y = 740,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Bouncy paper-puppet pop-up entrance
  const enter = spring({
    frame,
    fps,
    config: { damping: 12, stiffness: 120, mass: 0.9 },
  });

  const enterY = (1 - enter) * 420;
  const idleBob = Math.sin(frame * 0.14) * 8;
  const bodyTilt = Math.sin(frame * 0.08) * 1.8;

  // Expressive head tilt + nod synced to rhythm
  const headRot =
    Math.sin(frame * 0.16) * 5.2 * (0.6 + waveIntensity * 0.4) +
    Math.sin(frame * 0.35) * 1.8;

  // Articulated 2-joint paper puppet arm (shoulder -> elbow FK hierarchy)
  const shoulderRot = Math.sin(frame * 0.22) * 11 * waveIntensity - 3;
  const elbowRot = Math.sin(frame * 0.34 - 0.8) * 16 * waveIntensity;

  // Rhythmic talking mouth swap (gives lively stop-motion paper-puppet feel)
  const talkBeat = Math.sin(frame * 0.55) + Math.sin(frame * 0.27) * 0.5;
  const isMouthOpen = speaking && frame > 8 && talkBeat > -0.15;

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y + enterY + idleBob,
        width: RIG_W,
        height: RIG_H,
        transformOrigin: "50% 85%",
        transform: `scale(${scale * (0.85 + enter * 0.15)}) rotate(${bodyTilt}deg)`,
        filter: "drop-shadow(0 18px 24px rgba(0, 0, 0, 0.36))",
      }}
    >
      {/* 1. Torso base layer */}
      <Img
        src={staticFile("puppet/torso.png")}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: RIG_W,
          height: RIG_H,
        }}
      />

      {/* 2. Articulated Waving Arm (Shoulder -> Upper Arm -> Elbow -> Forearm/Hand) */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: RIG_W,
          height: RIG_H,
          transformOrigin: `${PIVOTS.shoulder.x}px ${PIVOTS.shoulder.y}px`,
          transform: `rotate(${shoulderRot}deg)`,
        }}
      >
        <Img
          src={staticFile("puppet/upper-arm.png")}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: RIG_W,
            height: RIG_H,
          }}
        />

        {/* Child Forearm + Waving Hand pivoting at elbow */}
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: RIG_W,
            height: RIG_H,
            transformOrigin: `${PIVOTS.elbow.x}px ${PIVOTS.elbow.y}px`,
            transform: `rotate(${elbowRot}deg)`,
          }}
        >
          <Img
            src={staticFile("puppet/forearm-hand.png")}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: RIG_W,
              height: RIG_H,
            }}
          />
          {/* Elbow metallic brad pin */}
          <BradPin x={PIVOTS.elbow.x} y={PIVOTS.elbow.y} size={32} />
        </div>

        {/* Shoulder metallic brad pin */}
        <BradPin x={PIVOTS.shoulder.x} y={PIVOTS.shoulder.y} size={38} />
      </div>

      {/* 3. Head pivoting at neck */}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: RIG_W,
          height: RIG_H,
          transformOrigin: `${PIVOTS.head.x}px ${PIVOTS.head.y}px`,
          transform: `rotate(${headRot}deg)`,
        }}
      >
        <Img
          src={staticFile(isMouthOpen ? "puppet/head-talk.png" : "puppet/head-smile.png")}
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: RIG_W,
            height: RIG_H,
          }}
        />
      </div>
    </div>
  );
};
