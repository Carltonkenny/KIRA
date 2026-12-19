# Video export checker

Use this read-only checker before handing off an export. It reads the local file with [ffprobe](https://ffmpeg.org/ffprobe.html) and compares its metadata with the delivery requirements you supply.

Requires Node.js 18+ and FFmpeg's `ffprobe`. Add `ffprobe` to your PATH or supply its executable path with `--ffprobe`.

## Drag-and-drop checker

From the KIRA repository root, run:

```sh
node tools/export-check-web.mjs
```

Open [Export Check](http://127.0.0.1:4815/), choose a delivery preset, and drop one or more exports. **Customize a preset** lets you change the spec and save it under a name. Custom presets and the last selection are saved in the current browser profile at this local address. Save under the same custom name to update its settings.

- **Social preview · 15 s** checks for 480 × 854, nominal 9:16, H.264, 15 seconds, and an audio track.
- **Vertical master · 1080p** checks for 1080 × 1920, 9:16, H.264, and an audio track.
- **Silent animation · 1080p** checks for 1080 × 1920, 9:16, H.264, and 30 fps, with audio optional.

The browser version accepts MP4, MOV, WebM, MKV, AVI, and MPEG-TS files up to 256 MiB each. The local server deletes its temporary copy after checking each video. For larger files, use the CLI. The web launcher also looks for a Windows WinGet FFmpeg install. Pass `--ffprobe "path/to/ffprobe"` to select a specific executable or `--port 4816` to use a different local port.

## Check a vertical preview

From the KIRA repository root:

```sh
node tools/export-check.mjs --size 480x854 --aspect 9:16 --duration 15 --require-audio "path/to/preview.mp4"
```

For a silent animation, omit `--require-audio`. For a vertical master with a specified frame rate, use the delivery dimensions and frame rate:

```sh
node tools/export-check.mjs --size 1080x1920 --duration 6 --fps 30 "path/to/master.mp4"
```

Pass multiple paths to apply the same requirements to a batch. The default video codec is `h264`. Duration has a default tolerance of 0.10 seconds, adjustable with `--tolerance`. Use `--json` for automation and `--help` for all options. Exit code `0` means all files passed, `1` means a spec mismatch, and `2` means a usage or probe error.

Dimensions account for quarter-turn rotation metadata. The aspect check also considers pixel aspect ratio and allows a 0.5% deviation for integer dimensions such as 480 × 854. The duration check uses the longest reported container or stream duration.

Review the actual picture and sound separately. An audio stream can contain silence or the wrong track. Metadata alone cannot confirm label legibility, pacing, captions, brand approval, or full-file decodability.
