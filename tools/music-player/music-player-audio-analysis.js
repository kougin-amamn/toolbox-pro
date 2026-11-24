/* Local, bounded audio header inspection. No upload and no guessed properties. */
(function (root) {
  'use strict';
  const u16 = (v, p, le = true) => v.getUint16(p, le),
    u32 = (v, p, le = true) => v.getUint32(p, le);
  const str = (a, p, n) => String.fromCharCode(...a.subarray(p, p + n));
  function mp3(a) {
    const rates = [44100, 48000, 32000],
      br1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
      br2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    let p = 0;
    if (a.length >= 10 && str(a, 0, 3) === 'ID3')
      p =
        10 +
        ((a[6] & 127) * 2097152 + (a[7] & 127) * 16384 + (a[8] & 127) * 128 + (a[9] & 127)) +
        (a[5] & 16 ? 10 : 0);
    function frame(i) {
      if (i + 4 > a.length || a[i] !== 255 || (a[i + 1] & 224) !== 224) return null;
      const ver = (a[i + 1] >> 3) & 3,
        layer = (a[i + 1] >> 1) & 3,
        bi = (a[i + 2] >> 4) & 15,
        ri = (a[i + 2] >> 2) & 3;
      if (ver === 1 || layer !== 1 || bi === 0 || bi === 15 || ri === 3) return null;
      const sr = rates[ri] / (ver === 3 ? 1 : ver === 2 ? 2 : 4),
        kbps = (ver === 3 ? br1 : br2)[bi],
        pad = (a[i + 2] >> 1) & 1;
      const length = Math.floor(((ver === 3 ? 144000 : 72000) * kbps) / sr) + pad;
      if (length < 24) return null;
      return { ver, sr, kbps, length, channels: a[i + 3] >> 6 === 3 ? 1 : 2, crc: !(a[i + 1] & 1) };
    }
    for (let i = p; i + 4 < a.length; i++) {
      const first = frame(i);
      if (!first) continue;
      // Validate the next frame to avoid matching sync-like bytes in metadata.
      const second = frame(i + first.length);
      if (!second || second.sr !== first.sr || second.ver !== first.ver) continue;
      const sideInfo =
        first.ver === 3 ? (first.channels === 1 ? 17 : 32) : first.channels === 1 ? 9 : 17;
      const xing = i + 4 + (first.crc ? 2 : 0) + sideInfo;
      const marker = xing + 4 <= a.length ? str(a, xing, 4) : '';
      const vbri = i + 4 + 32;
      let mode =
        marker === 'Xing'
          ? 'VBR'
          : marker === 'Info'
            ? 'CBR'
            : vbri + 4 <= a.length && str(a, vbri, 4) === 'VBRI'
              ? 'VBR'
              : null;
      const observed = new Set([first.kbps, second.kbps]);
      let pos = i + first.length + second.length,
        seen = 2;
      while (seen < 160 && pos + 4 <= a.length) {
        const next = frame(pos);
        if (!next || next.sr !== first.sr || next.ver !== first.ver) break;
        observed.add(next.kbps);
        seen++;
        pos += next.length;
      }
      if (observed.size > 1) mode = 'VBR';
      else if (!mode && seen >= 24) mode = 'CBR'; // sampled frames; not a whole-file guarantee
      return {
        format: 'MP3',
        encoding: 'MPEG Audio Layer III',
        sampleRate: first.sr,
        bitrate: first.kbps,
        channels: first.channels === 1 ? 'Mono' : 'Stereo',
        bitDepth: null,
        bitrateMode: mode,
      };
    }
    return null;
  }
  function wav(a) {
    if (str(a, 0, 4) !== 'RIFF' || str(a, 8, 4) !== 'WAVE') return null;
    const v = new DataView(a.buffer, a.byteOffset, a.byteLength);
    for (let p = 12; p + 8 <= a.length; ) {
      const size = u32(v, p + 4, true),
        next = p + 8 + size + (size % 2);
      if (str(a, p, 4) === 'fmt ' && size >= 16 && p + 24 <= a.length) {
        const codec = u16(v, p + 8),
          channels = u16(v, p + 10),
          sampleRate = u32(v, p + 12),
          byteRate = u32(v, p + 16),
          bits = u16(v, p + 22);
        return {
          format: 'WAV',
          encoding:
            codec === 1
              ? 'PCM'
              : codec === 3
                ? 'IEEE Float'
                : codec === 65534
                  ? 'WAVE_FORMAT_EXTENSIBLE'
                  : 'Codec ' + codec,
          sampleRate,
          channels: channels === 1 ? 'Mono' : channels === 2 ? 'Stereo' : channels + ' ch',
          bitDepth: bits || null,
          bitrate: byteRate ? Math.round((byteRate * 8) / 1000) : null,
          bitrateMode: 'CBR',
        };
      }
      if (next <= p || next > a.length) break;
      p = next;
    }
    return null;
  }
  function flac(a) {
    if (str(a, 0, 4) !== 'fLaC' || a.length < 42) return null;
    let p = 4;
    while (p + 4 <= a.length) {
      const type = a[p] & 127,
        size = (a[p + 1] << 16) | (a[p + 2] << 8) | a[p + 3];
      if (type === 0 && size >= 34 && p + 38 <= a.length) {
        const q = p + 4;
        const n =
          (BigInt(a[q + 10]) << 56n) |
          (BigInt(a[q + 11]) << 48n) |
          (BigInt(a[q + 12]) << 40n) |
          (BigInt(a[q + 13]) << 32n) |
          (BigInt(a[q + 14]) << 24n) |
          (BigInt(a[q + 15]) << 16n) |
          (BigInt(a[q + 16]) << 8n) |
          BigInt(a[q + 17]);
        const sr = Number((n >> 44n) & 0xfffffn),
          ch = Number((n >> 41n) & 7n) + 1,
          bits = Number((n >> 36n) & 31n) + 1;
        return {
          format: 'FLAC',
          encoding: 'FLAC Lossless',
          sampleRate: sr,
          channels: ch === 1 ? 'Mono' : ch === 2 ? 'Stereo' : ch + ' ch',
          bitDepth: bits,
          bitrate: null,
          bitrateMode: 'VBR',
        };
      }
      p += 4 + size;
      if (a[p - 4 - size] & 128) break;
    }
    return null;
  }
  function ogg(a) {
    if (str(a, 0, 4) !== 'OggS') return null;
    for (let p = 0; p + 16 < a.length; p++) {
      if (a[p] === 1 && str(a, p + 1, 6) === 'vorbis') {
        const v = new DataView(a.buffer, a.byteOffset, a.byteLength);
        return {
          format: 'Ogg',
          encoding: 'Vorbis',
          channels: a[p + 11] === 1 ? 'Mono' : a[p + 11] === 2 ? 'Stereo' : a[p + 11] + ' ch',
          sampleRate: u32(v, p + 12, true),
          bitDepth: null,
          bitrate: null,
          bitrateMode: 'VBR',
        };
      }
      if (str(a, p, 8) === 'OpusHead')
        return {
          format: 'Ogg',
          encoding: 'Opus',
          channels: a[p + 9] === 1 ? 'Mono' : a[p + 9] === 2 ? 'Stereo' : a[p + 9] + ' ch',
          sampleRate: 48000,
          bitDepth: null,
          bitrate: null,
          bitrateMode: 'VBR',
        };
    }
    return null;
  }
  // Inspect sparse audio windows to detect bitrate changes beyond the first frames.
  async function mp3File(file, initial, offset) {
    const base = mp3(initial);
    if (!base) return null;
    const modes = new Set(),
      rates = [];
    for (const fraction of [0, 0.25, 0.5, 0.75, 0.94]) {
      const at = fraction === 0 ? offset : Math.max(offset, Math.floor(file.size * fraction));
      const bytes =
        fraction === 0
          ? initial
          : new Uint8Array(await file.slice(at, Math.min(file.size, at + 65536)).arrayBuffer());
      const found = mp3(bytes);
      if (found) {
        rates.push(found.bitrate);
        if (found.bitrateMode) modes.add(found.bitrateMode);
      }
    }
    if (rates.some((v) => v !== rates[0]) || modes.has('VBR')) base.bitrateMode = 'VBR';
    else if (base.bitrateMode === 'CBR' && rates.length >= 3) base.bitrateMode = 'CBR';
    else base.bitrateMode = null;
    // For VBR, avoid displaying the first frame as if it were the average.
    if (base.bitrateMode === 'VBR') base.bitrate = null;
    return base;
  }
  root.MusicAudioAnalysis = {
    async inspect(file) {
      if (!file) return null;
      const head = new Uint8Array(await file.slice(0, Math.min(file.size, 262144)).arrayBuffer());
      if (head.length < 12) return null;
      const detected = wav(head) || flac(head) || ogg(head);
      if (detected) {
        if (detected.format === 'FLAC' && detected.sampleRate && file.size > 42) {
          // FLAC streaminfo sample count is needed for a meaningful average; no fabricated bitrate.
        }
        return detected;
      }
      const mp3Head = mp3(head);
      if (mp3Head) return mp3File(file, head, 0);
      if (str(head, 0, 3) !== 'ID3' || head.length < 10) return null;
      const tagSize =
        (head[6] & 127) * 2097152 +
        (head[7] & 127) * 16384 +
        (head[8] & 127) * 128 +
        (head[9] & 127);
      const offset = 10 + tagSize + (head[5] & 16 ? 10 : 0);
      if (offset >= file.size) return null;
      const chunk = new Uint8Array(
        await file.slice(offset, Math.min(file.size, offset + 262144)).arrayBuffer(),
      );
      return mp3File(file, chunk, offset);
    },
  };
})(window);
