import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const usage = `Usage: node tools/export-check.mjs [options] <video> [<video> ...]

  --size WIDTHxHEIGHT    Require exact displayed dimensions
  --aspect WIDTH:HEIGHT  Require displayed aspect ratio (within 0.5%)
  --duration SECONDS    Require delivery duration, including audio if longer
  --tolerance SECONDS   Allow this duration difference (default 0.10)
  --codec NAME          Require a video codec (default h264)
  --fps RATE            Require average frame rate (for example 24 or 30000/1001)
  --require-audio       Require an audio stream
  --ffprobe PATH        Use this ffprobe binary (defaults to ffprobe on PATH)
  --json                Print machine-readable results
  --help                Show this help

Exit codes: 0 = all pass, 1 = spec mismatch, 2 = usage or probe error.`;

function number(value, label, allowZero = false) {
  const result = Number(value);
  if (!value?.trim() || !Number.isFinite(result) || result < 0 || (!allowZero && result === 0)) {
    throw new Error(`${label} must be a ${allowZero ? 'non-negative' : 'positive'} number.`);
  }
  return result;
}

function ratio(value) {
  const [numerator, denominator = '1'] = (value ?? '').split(/[:/]/);
  const result = Number(numerator) / Number(denominator);
  return Number.isFinite(result) && result > 0 ? result : null;
}

function readSpec(values) {
  if (values.size !== undefined && !/^[1-9]\d*x[1-9]\d*$/i.test(values.size)) {
    throw new Error('--size must use WIDTHxHEIGHT.');
  }
  if (values.aspect !== undefined && (!/^[1-9]\d*:[1-9]\d*$/.test(values.aspect) || ratio(values.aspect) === null)) {
    throw new Error('--aspect must use WIDTH:HEIGHT.');
  }
  const fps = values.fps === undefined ? null : ratio(values.fps);
  if (values.fps !== undefined && (!/^\d+(?:\.\d+|\/\d+)?$/.test(values.fps) || fps === null)) {
    throw new Error('--fps must be a positive number or fraction.');
  }
  if (!values.codec.trim()) throw new Error('--codec must name a video codec.');

  return {
    size: values.size?.toLowerCase(),
    aspect: values.aspect,
    duration: values.duration === undefined ? null : number(values.duration, '--duration'),
    tolerance: number(values.tolerance, '--tolerance', true),
    codec: values.codec.toLowerCase(),
    fps,
    requireAudio: values['require-audio'],
  };
}

function probe(file, binary) {
  const input = resolve(file);
  if (!statSync(input).isFile()) throw new Error('Expected a local video file.');
  const result = spawnSync(binary, [
    '-v', 'error', '-protocol_whitelist', 'file', '-show_streams', '-show_format', '-of', 'json', '-i', input,
  ], { encoding: 'utf8', timeout: 15000, windowsHide: true });

  if (result.error?.code === 'ENOENT') throw new Error('ffprobe was not found. Add it to PATH or use --ffprobe.');
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || 'ffprobe could not read this file.');
  return JSON.parse(result.stdout);
}

function check(file, metadata, spec) {
  const streams = metadata.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic);
  if (!video?.width || !video?.height) throw new Error('No video stream with readable dimensions.');

  const rotation = Number(video.side_data_list?.find((entry) => entry.rotation !== undefined)?.rotation ?? 0);
  const quarterTurn = Math.abs(rotation % 180) === 90;
  const width = quarterTurn ? video.height : video.width;
  const height = quarterTurn ? video.width : video.height;
  const sampleAspect = ratio(video.sample_aspect_ratio) ?? 1;
  const codedAspect = video.width * sampleAspect / video.height;
  const aspect = quarterTurn ? 1 / codedAspect : codedAspect;
  const durations = [metadata.format?.duration, ...streams.map((stream) => stream.duration)].map(Number);
  const duration = Math.max(0, ...durations.filter(Number.isFinite)) || null;
  const fps = ratio(video.avg_frame_rate);
  const audio = streams.filter((stream) => stream.codec_type === 'audio').map((stream) => stream.codec_name ?? 'unknown');
  const codec = video.codec_name ?? 'unknown';
  const size = `${width}x${height}`;
  const failures = [];

  if (spec.size && size !== spec.size) failures.push(`Dimensions: expected ${spec.size}; found ${size}.`);
  const targetAspect = ratio(spec.aspect);
  if (targetAspect && Math.abs(aspect / targetAspect - 1) > 0.005) {
    failures.push(`Aspect: expected ${spec.aspect}; found ${aspect.toFixed(4)}:1.`);
  }
  if (spec.duration !== null && (duration === null || Math.abs(duration - spec.duration) > spec.tolerance + 1e-9)) {
    const actual = duration === null ? 'unknown' : `${duration.toFixed(3)}s`;
    failures.push(`Duration: expected ${spec.duration}s ± ${spec.tolerance}s; found ${actual}.`);
  }
  if (codec !== spec.codec) failures.push(`Video codec: expected ${spec.codec}; found ${codec}.`);
  if (spec.fps !== null && (fps === null || Math.abs(fps - spec.fps) > 0.01)) {
    failures.push(`Frame rate: expected ${spec.fps.toFixed(3)} fps; found ${fps?.toFixed(3) ?? 'unknown'} fps.`);
  }
  if (spec.requireAudio && audio.length === 0) failures.push('Audio: required audio stream is missing.');

  return { file, status: failures.length ? 'FAIL' : 'PASS', width, height, rotation, aspect, duration, fps, codec, audio, failures };
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    size: { type: 'string' }, aspect: { type: 'string' }, duration: { type: 'string' },
    tolerance: { type: 'string', default: '0.10' }, codec: { type: 'string', default: 'h264' },
    fps: { type: 'string' }, 'require-audio': { type: 'boolean' },
    ffprobe: { type: 'string', default: 'ffprobe' }, json: { type: 'boolean' }, help: { type: 'boolean' },
  } });
  if (values.help) {
    console.log(usage);
  } else {
    if (positionals.length === 0) throw new Error('Provide at least one local video file.');
    const spec = readSpec(values);
    const results = positionals.map((file) => {
      try {
        return check(file, probe(file, values.ffprobe), spec);
      } catch (error) {
        return { file, status: 'ERROR', error: error.message };
      }
    });
    if (values.json) {
      console.log(JSON.stringify({ spec, results }, null, 2));
    } else {
      for (const result of results) {
        console.log(`${result.status} ${result.file}`);
        if (result.error) {
          console.log(`  ${result.error}`);
          continue;
        }
        const { width, height, codec, duration, fps, audio, failures } = result;
        console.log(`  ${width}x${height} ${codec} | ${duration?.toFixed(3) ?? '?'} s | ${fps?.toFixed(3) ?? '?'} fps | audio: ${audio.join(', ') || 'none'}`);
        for (const failure of failures) console.log(`  - ${failure}`);
      }
    }
    process.exitCode = Math.max(...results.map(({ status }) => ({ PASS: 0, FAIL: 1, ERROR: 2 })[status]));
  }
} catch (error) {
  console.error(`${error.message}\n\n${usage}`);
  process.exitCode = 2;
}
