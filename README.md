# mp3 tools

Two small audio tools that run entirely in the browser:

- **MP4 → MP3**: pull the audio track out of one or more videos (MP4, MOV, M4A, WebM, …).
- **Stitch MP3s**: join tracks in any order, back to back, with a silence gap, or with an equal-power crossfade.

Nothing is uploaded. The browser's own decoder (`decodeAudioData`) reads the audio, and
[lamejs](https://github.com/shijinyu/lamejs) encodes MP3 in a Web Worker.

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

Audio is decoded fully into memory, so very long inputs (several hours) can exhaust a tab's memory.
Codec support depends on the browser: Chrome, Edge, Firefox and Safari all decode AAC, MP3 and Opus.
