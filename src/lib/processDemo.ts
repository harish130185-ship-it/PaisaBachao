export const PROCESS_DEMO_VIDEO_URL =
  'https://www.youtube.com/shorts/x1tSNyQ1mac?feature=share';

export interface ParsedYouTubeVideo {
  videoId: string;
  isShort: boolean;
  embedUrl: string;
  watchUrl: string;
}

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

export function parseYouTubeVideo(rawUrl: string): ParsedYouTubeVideo | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  let videoId: string | null = null;
  let isShort = false;

  if (host === 'youtu.be') {
    videoId = segments[0] ?? null;
  } else if (segments[0] === 'shorts' && segments[1]) {
    videoId = segments[1];
    isShort = true;
  } else if (segments[0] === 'embed' && segments[1]) {
    videoId = segments[1];
  } else if (segments[0] === 'watch') {
    videoId = parsed.searchParams.get('v');
  }

  if (!videoId || !YOUTUBE_VIDEO_ID_RE.test(videoId)) {
    return null;
  }

  const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&playsinline=1&autoplay=1`;
  const watchUrl = isShort
    ? `https://www.youtube.com/shorts/${videoId}`
    : `https://www.youtube.com/watch?v=${videoId}`;

  return { videoId, isShort, embedUrl, watchUrl };
}
