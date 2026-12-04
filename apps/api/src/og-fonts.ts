// Static faces: resvg does not select different weights from a variable TTF.
export const OG_FONTS = {
  display: {
    family: "Space Grotesk",
    weight: 700,
    load: () => import("./fonts/space-grotesk/SpaceGrotesk-Bold.ttf"),
  },
  body: { family: "Geist", weight: 400, load: () => import("./fonts/geist/Geist-Regular.ttf") },
  label: { family: "Geist", weight: 600, load: () => import("./fonts/geist/Geist-SemiBold.ttf") },
  number: {
    family: "Geist Mono",
    weight: 600,
    load: () => import("./fonts/geist-mono/GeistMono-SemiBold.ttf"),
  },
};
