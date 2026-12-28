import React from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import { FEATURE_ITEMS, VIDEO_CONFIG } from "../script";

const ReelMockCard: React.FC<{
  delay: number;
  rotate: number;
  variant: "colorful" | "loading";
  label: string;
  badge?: string;
  localFrame: number;
}> = ({ delay, rotate, variant, label, badge, localFrame }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const pop = spring({
    frame: Math.max(0, localFrame - delay),
    fps,
    config: { damping: 12, stiffness: 150, mass: 0.7 },
  });

  const spin = (frame * 9) % 360;

  return (
    <div
      style={{
        width: 245,
        height: 350,
        backgroundColor: "#FFFFFF",
        borderRadius: 18,
        padding: 12,
        boxShadow: "0 14px 26px rgba(0,0,0,0.28)",
        transform: `scale(${0.2 + pop * 0.8}) rotate(${rotate}deg)`,
        opacity: pop,
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      {/* Card screen */}
      <div
        style={{
          flex: 1,
          borderRadius: 10,
          backgroundColor: variant === "colorful" ? VIDEO_CONFIG.brandYellow : "#23252A",
          border:
            variant === "loading" ? "3px dashed rgba(255,255,255,0.45)" : "3px solid #0047AB",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {variant === "colorful" ? (
          <>
            {/* Playful geometric motion preview */}
            <div
              style={{
                width: 90,
                height: 90,
                borderRadius: "50%",
                backgroundColor: VIDEO_CONFIG.brandBlue,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: "6px 6px 0px #18181B",
                transform: `scale(${1 + Math.sin(frame * 0.2) * 0.08})`,
              }}
            >
              <div
                style={{
                  width: 0,
                  height: 0,
                  borderTop: "18px solid transparent",
                  borderBottom: "18px solid transparent",
                  borderLeft: "30px solid #FEDA54",
                  marginLeft: 6,
                }}
              />
            </div>
            <div
              style={{
                marginTop: 18,
                fontFamily: "'Sukhumvit Set', 'Thonburi', sans-serif",
                fontWeight: 900,
                fontSize: 24,
                color: "#0047AB",
              }}
            >
              {label}
            </div>
          </>
        ) : (
          <>
            {/* Loading spinner just like reference */}
            <svg width="58" height="58" style={{ transform: `rotate(${spin}deg)` }}>
              <circle
                cx="29"
                cy="29"
                r="22"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="5"
                strokeDasharray="95 45"
                strokeLinecap="round"
              />
            </svg>
            <div
              style={{
                marginTop: 14,
                fontFamily: "monospace",
                fontSize: 18,
                color: "rgba(255,255,255,0.75)",
                fontWeight: 700,
              }}
            >
              {label}
            </div>
          </>
        )}
      </div>

      {/* Bottom caption lines like social card */}
      <div style={{ paddingTop: 12, display: "flex", flexDirection: "column", gap: 7 }}>
        <div
          style={{
            height: 10,
            width: "75%",
            borderRadius: 6,
            backgroundColor: "#E4E4E7",
          }}
        />
        <div
          style={{
            height: 10,
            width: "52%",
            borderRadius: 6,
            backgroundColor: "#E4E4E7",
          }}
        />
      </div>

      {/* Floating sticker badge */}
      {badge && (
        <div
          style={{
            position: "absolute",
            right: -18,
            bottom: -14,
            backgroundColor: "#FFFFFF",
            border: "4px solid #18181B",
            borderRadius: 999,
            padding: "8px 16px",
            fontFamily: "'Sukhumvit Set', 'Thonburi', sans-serif",
            fontSize: 22,
            fontWeight: 900,
            color: "#18181B",
            boxShadow: "4px 4px 0px rgba(0,0,0,0.28)",
          }}
        >
          {badge}
        </div>
      )}
    </div>
  );
};

export const SceneCards: React.FC<{ sceneId: string; localFrame: number }> = ({
  sceneId,
  localFrame,
}) => {
  const { fps } = useVideoConfig();

  if (sceneId === "hook") {
    return (
      <div
        style={{
          position: "absolute",
          left: 56,
          top: 520,
          width: 540,
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 26,
        }}
      >
        <ReelMockCard
          delay={6}
          rotate={-4}
          variant="colorful"
          label="REELS 9:16"
          badge="🧋 Alt Cha"
          localFrame={localFrame}
        />
        <ReelMockCard
          delay={14}
          rotate={3}
          variant="loading"
          label="RENDERING..."
          badge="⚡ 30fps"
          localFrame={localFrame}
        />
        <ReelMockCard
          delay={22}
          rotate={2}
          variant="loading"
          label="PUPPET RIG"
          badge="🎬 MP4"
          localFrame={localFrame}
        />
        <ReelMockCard
          delay={30}
          rotate={-3}
          variant="loading"
          label="SCRIPT"
          localFrame={localFrame}
        />
      </div>
    );
  }

  if (sceneId === "features") {
    return (
      <div
        style={{
          position: "absolute",
          left: 58,
          top: 530,
          width: 575,
          display: "flex",
          flexDirection: "column",
          gap: 28,
        }}
      >
        {FEATURE_ITEMS.map((item, idx) => {
          const pop = spring({
            frame: Math.max(0, localFrame - idx * 18),
            fps,
            config: { damping: 12, stiffness: 165, mass: 0.7 },
          });
          const tilt = idx % 2 === 0 ? -1.8 : 1.5;
          return (
            <div
              key={item.tag}
              style={{
                backgroundColor: item.bg,
                color: item.fg,
                border: "7px solid #18181B",
                borderRadius: 22,
                padding: "24px 28px",
                boxShadow: "10px 12px 0px #18181B",
                transform: `translateX(${(1 - pop) * -120}px) scale(${0.7 + pop * 0.3}) rotate(${tilt}deg)`,
                opacity: pop,
                display: "flex",
                alignItems: "center",
                gap: 22,
              }}
            >
              <div
                style={{
                  minWidth: 68,
                  height: 68,
                  borderRadius: 16,
                  backgroundColor: item.fg,
                  color: item.bg,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: "monospace",
                  fontSize: 32,
                  fontWeight: 900,
                }}
              >
                {item.tag}
              </div>
              <div>
                <div
                  style={{
                    fontFamily: "'Sukhumvit Set', 'Thonburi', sans-serif",
                    fontSize: 38,
                    fontWeight: 900,
                    lineHeight: 1.15,
                  }}
                >
                  {item.title}
                </div>
                <div
                  style={{
                    fontFamily: "'Sukhumvit Set', 'Thonburi', sans-serif",
                    fontSize: 24,
                    fontWeight: 600,
                    opacity: 0.85,
                    marginTop: 6,
                  }}
                >
                  {item.subtitle}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // Scene 3: CTA / Brand Mock Card
  const ctaPop = spring({
    frame: Math.max(0, localFrame - 6),
    fps,
    config: { damping: 11, stiffness: 150, mass: 0.8 },
  });

  return (
    <div
      style={{
        position: "absolute",
        left: 62,
        top: 560,
        width: 550,
        transform: `scale(${0.4 + ctaPop * 0.6}) rotate(-2.5deg)`,
        opacity: ctaPop,
      }}
    >
      <div
        style={{
          backgroundColor: VIDEO_CONFIG.brandYellow,
          border: "8px solid #0047AB",
          borderRadius: 28,
          padding: "40px 36px",
          boxShadow: "14px 16px 0px #0047AB",
        }}
      >
        <div
          style={{
            display: "inline-block",
            backgroundColor: "#0047AB",
            color: "#FEDA54",
            fontFamily: "monospace",
            fontSize: 24,
            fontWeight: 900,
            padding: "8px 18px",
            borderRadius: 999,
            marginBottom: 20,
          }}
        >
          MOCK PREVIEW • 9:16
        </div>
        <div
          style={{
            fontFamily: "'Sukhumvit Set', 'Thonburi', sans-serif",
            fontSize: 46,
            fontWeight: 900,
            color: "#0047AB",
            lineHeight: 1.32,
          }}
        >
          ปรับสคริปต์ได้ทันที
          <br />
          ใส่เสียงพากย์ได้
          <br />
          เรนเดอร์ MP4 คมชัด!
        </div>
        <div
          style={{
            marginTop: 26,
            fontFamily: "'Sukhumvit Set', 'Thonburi', sans-serif",
            fontSize: 28,
            fontWeight: 700,
            color: "#18181B",
          }}
        >
          แก้ข้อความที่ไฟล์ src/script.ts
        </div>
      </div>
    </div>
  );
};
