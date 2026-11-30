# mp3 tools

Two small audio tools that run entirely in the browser:

- **MP4/MOV → MP3**: pull the audio track out of one or more videos (MP4, MOV, M4A, WebM, …). Rename the output, or
  use **Save as…** (Chrome/Edge) to pick a folder.
- **Stitch MP3s**: join tracks in any order, back to back, with a silence gap, or with an equal-power crossfade.
- **Loop**: repeat one track N times or fill a set duration, crossfading the end back into the start, with an
  optional fade-out ending.

Nothing is uploaded, and file length isn't a practical limit:

- **Streaming:** MP4/MOV/M4A are demuxed with [mp4box.js](https://github.com/gpac/mp4box.js) and MP3s with a small
  frame parser, decoded with WebCodecs and encoded with [lamejs](https://github.com/shijinyu/lamejs) piece by piece in a
  Web Worker. For non-fragmented MP4s only the audio bytes are read; the video is skipped.
- **MOV with uncompressed audio:** camera/editor MOVs that store raw PCM (`sowt`, `twos`, `in24`, `lpcm`, …) are read
  straight from the file by `src/lib/mov.ts`, with no decoder needed.
- **Fallback:** formats or browsers that can't stream (WebM, WAV, no WebCodecs) are decoded whole with Web Audio, then fed
  to the encoder in slices.
- **Lossless join:** MP3s with the same sample rate and channel count are joined frame by frame without re-encoding
  (silent frames for gaps, plus a Xing/Info frame so players show the right duration). Crossfades re-encode.
- **Gapless:** encoder priming and padding are trimmed (LAME/Lavc tag for MP3, edit list for MP4/M4A), so loops
  and crossfaded joins have no little gaps at the seams.
- **Quality presets:** Lowest (64 kbps mono), Recommended (192 kbps stereo), Highest (320 kbps stereo).
- **Clean output:** no ID3 tags, no title, generic file names, and LAME's encoder signature in each frame's ancillary
  bits is zeroed (see `quietLameAncillary` in `vite.config.ts`). Lossless joins copy frames untouched, so the original
  encoder's signature can remain there.

Built with React, Vite, Tailwind CSS v4 and TypeScript.

## Develop

```sh
npm install
npm run dev
```

## Build

```sh
npm run build   # outputs to dist/
npm run preview
```

## Deploy (Cloudflare Pages)

It's a fully static site, so no Functions or bindings are needed.

**Git integration:** in the Cloudflare dashboard, go to Workers & Pages → Create → Pages → Connect to Git, pick this repo, and set:

| Setting | Value |
| --- | --- |
| Framework preset | Vite (or None) |
| Build command | `npm run build` |
| Build output directory | `dist` |

**Or from your machine with Wrangler:**

```sh
npx wrangler login
npm run deploy   # builds, then runs: wrangler pages deploy dist --project-name mp3-tools
```

`public/_headers` sets long-lived caching for hashed assets and a few security headers.

## Limits

- The fallback path (no WebCodecs, or formats like WebM/WAV) still decodes the whole file into memory.
- Lossless joins can leave a ~50 ms pause at each join (each MP3's encoder delay and padding).
- `@breezystack/lamejs` is pinned to an exact version because the build patches its source; the build fails if the
  patch no longer applies after an upgrade.
