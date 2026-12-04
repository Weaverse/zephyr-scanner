import { OG_FONTS } from "./og-fonts.js";

// Wasm-based SVG→PNG rendering for OG images. The wasm + its JS wrapper, plus
// the .ttf font buffers, are loaded lazily so vitest (Node) doesn't try to
// resolve the wbg-bindgen / Data-module imports at module load — those are
// only valid inside Cloudflare Workers / Wrangler. resvg needs an embedded
// font or it renders shapes with no glyphs (text comes out invisible).

let initPromise: Promise<typeof import("@resvg/resvg-wasm")> | null = null;
let fontsPromise: Promise<Uint8Array[]> | null = null;
let svgFontStyle: string | undefined;

async function loadResvg() {
  if (!initPromise) {
    initPromise = (async () => {
      const mod = await import("@resvg/resvg-wasm");
      // @ts-expect-error -- no type declaration for raw wasm imports
      const wasm = (await import("@resvg/resvg-wasm/index_bg.wasm")).default;
      await mod.initWasm(wasm as WebAssembly.Module);
      return mod;
    })().catch((err) => {
      initPromise = null; // allow retry on the next request
      throw err;
    });
  }
  return initPromise;
}

async function loadFonts(): Promise<Uint8Array[]> {
  if (!fontsPromise) {
    fontsPromise = Promise.all(
      Object.values(OG_FONTS).map(async (font) => new Uint8Array((await font.load()).default)),
    ).catch((err) => {
      fontsPromise = null;
      throw err;
    });
  }
  return fontsPromise;
}

/** A standalone SVG must not depend on fonts installed on the reader's computer. */
export async function withSvgFonts(svg: string): Promise<string> {
  if (!svgFontStyle) {
    let buffers = await loadFonts();
    svgFontStyle = Object.values(OG_FONTS)
      .map(({ family, weight }, i) => {
        let data = btoa(buffers[i]!.reduce((s, byte) => s + String.fromCharCode(byte), ""));
        return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/ttf;base64,${data}) format('truetype')}`;
      })
      .join("");
  }
  return svg.replace("</defs>", `<style>${svgFontStyle}</style></defs>`);
}

export async function svgToPng(svg: string): Promise<Uint8Array> {
  const { Resvg } = await loadResvg();
  const fontBuffers = await loadFonts();
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: 1200 },
    font: {
      loadSystemFonts: false,
      fontBuffers,
      defaultFontFamily: OG_FONTS.body.family,
    },
  });
  try {
    let image = resvg.render();
    try {
      return image.asPng();
    } finally {
      image.free();
    }
  } finally {
    resvg.free();
  }
}
