import { ImageResponse } from "next/og";
import { MARK_HEIGHT, MARK_WIDTH, markSvg } from "@/lib/streamethMark";

export const OG_SIZE = { width: 1200, height: 630 };

/** "Superphiz, Hsiao-Wei Wang, Pol Lanski and 5 more" (three names, then a count) */
export function speakerLine(names: (string | undefined)[], max = 3): string {
  const unique = [...new Set(names.filter((n): n is string => !!n))];
  if (unique.length <= max) return unique.join(", ");
  return `${unique.slice(0, max).join(", ")} and ${unique.length - max} more`;
}

/** A course share card (opengraph-image): the StreamETH mark, a label, a big
 * title, a stats line and a footer line, on the site's purple gradient. */
export function renderCourseCard({
  label,
  title,
  stats,
  footer,
}: {
  label: string;
  title: string;
  stats: string;
  footer?: string;
}) {
  const markWidth = 72;
  const markHeight = Math.round((markWidth * MARK_HEIGHT) / MARK_WIDTH);
  const mark = `data:image/svg+xml;base64,${Buffer.from(markSvg(markWidth)).toString("base64")}`;
  const titleSize = title.length > 40 ? 68 : 84;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(135deg, #1a1252 0%, #2c1f8f 50%, #4b2fd9 100%)",
          fontFamily: "system-ui, sans-serif",
          color: "#ffffff",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              display: "flex",
              width: 104,
              height: 104,
              borderRadius: 24,
              background: "#ffffff",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
            <img src={mark} width={markWidth} height={markHeight} />
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", fontSize: 36, fontWeight: 700 }}>StreamETH</div>
            <div style={{ display: "flex", fontSize: 26, color: "#cfc6f7", letterSpacing: 2, textTransform: "uppercase" }}>
              {label}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize: titleSize, fontWeight: 700, letterSpacing: -2, lineHeight: 1.05, maxWidth: 1040 }}>
            {title}
          </div>
          <div style={{ display: "flex", fontSize: 36, color: "#ffb59c", fontWeight: 600 }}>{stats}</div>
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#cfc6f7", maxWidth: 1040 }}>{footer ?? ""}</div>
      </div>
    ),
    { ...OG_SIZE }
  );
}
