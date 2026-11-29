import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * LAME fills each frame's unused ancillary bits with "LAME" + its version and
 * an alternating bit pattern, which fingerprints the encoder. Decoders ignore
 * those bits, so write zeros instead. The patterns are checked against the
 * exact lamejs version pinned in package.json; the build fails if they move.
 */
function quietLameAncillary(): Plugin {
  const swaps: [string, string][] = [
    ["p(r, 76, 8)", "p(r, 0, 8)"], // 'L'
    ["p(r, 65, 8)", "p(r, 0, 8)"], // 'A'
    ["p(r, 77, 8)", "p(r, 0, 8)"], // 'M'
    ["p(r, 69, 8)", "p(r, 0, 8)"], // 'E'
    ["p(r, f.charAt(n), 8)", "p(r, 0, 8)"], // version string
    ["p(r, r.ancillary_flag, 1)", "p(r, 0, 1)"], // alternating fill bits
  ];
  return {
    name: "quiet-lame-ancillary",
    enforce: "pre",
    transform(code, id) {
      if (!/@breezystack[/_]lamejs/.test(id)) return;
      let out = code;
      for (const [from, to] of swaps) {
        const count = out.split(from).length - 1;
        if (count !== 1) this.error(`lamejs patch: expected one "${from}", found ${count}. Was lamejs upgraded?`);
        out = out.replace(from, to);
      }
      return { code: out, map: null };
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), quietLameAncillary()],
  worker: { format: "es", plugins: () => [quietLameAncillary()] },
  // Serve lamejs through the plugin pipeline in dev too (pre-bundling would skip it).
  optimizeDeps: { exclude: ["@breezystack/lamejs"] },
});
