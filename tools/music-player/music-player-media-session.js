'use strict';
// Android/Chrome lock-screen and notification media controls.
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = !current ? 'none' : audio.paused ? 'paused' : 'playing';
    if (!current) {
      navigator.mediaSession.metadata = null;
      return;
    }
    const cover = artUrls.get(current.id);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.name || current.filename || '不明な曲',
      artist: current.artist || '',
      album: current.album || '',
      artwork: cover ? [{ src: cover }] : [],
    });
    if (
      Number.isFinite(audio.duration) &&
      audio.duration > 0 &&
      navigator.mediaSession.setPositionState
    ) {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate || 1,
        position: Math.min(audio.currentTime, audio.duration),
      });
    }
  } catch (e) {
    console.warn('Media Session metadata unavailable', e);
  }
}
if ('mediaSession' in navigator) {
  const actions = {
    play: () => {
      audio.play().catch(() => {});
    },
    pause: () => audio.pause(),
    previoustrack: () => $('prev').click(),
    nexttrack: () => next(true),
    seekto: (details) => {
      if (Number.isFinite(audio.duration) && Number.isFinite(details.seekTime))
        audio.currentTime = Math.max(0, Math.min(audio.duration, details.seekTime));
    },
    seekbackward: (details) => {
      audio.currentTime = Math.max(0, audio.currentTime - (details.seekOffset || 10));
    },
    seekforward: (details) => {
      if (Number.isFinite(audio.duration))
        audio.currentTime = Math.min(
          audio.duration,
          audio.currentTime + (details.seekOffset || 10),
        );
    },
  };
  for (const [action, handler] of Object.entries(actions)) {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch (e) {}
  }
}
