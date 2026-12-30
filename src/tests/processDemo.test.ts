import { describe, expect, it } from 'vitest';
import { PROCESS_DEMO_VIDEO_URL, parseYouTubeVideo } from '@/lib/processDemo';

describe('parseYouTubeVideo', () => {
  it('parses the configured PaisaBachao YouTube Shorts URL', () => {
    const parsed = parseYouTubeVideo(PROCESS_DEMO_VIDEO_URL);
    expect(parsed).toEqual({
      videoId: 'x1tSNyQ1mac',
      isShort: true,
      embedUrl: 'https://www.youtube-nocookie.com/embed/x1tSNyQ1mac?rel=0&playsinline=1&autoplay=1',
      watchUrl: 'https://www.youtube.com/shorts/x1tSNyQ1mac',
    });
  });

  it('parses standard watch, youtu.be, and embed URLs as landscape videos', () => {
    expect(parseYouTubeVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      isShort: false,
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&autoplay=1',
      watchUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });

    expect(parseYouTubeVideo('https://youtu.be/dQw4w9WgXcQ?si=abc')).toMatchObject({
      videoId: 'dQw4w9WgXcQ',
      isShort: false,
    });

    expect(parseYouTubeVideo('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')).toMatchObject({
      videoId: 'dQw4w9WgXcQ',
      isShort: false,
    });
  });

  it('rejects non-YouTube URLs, unsafe schemes, and malformed IDs', () => {
    expect(parseYouTubeVideo('')).toBeNull();
    expect(parseYouTubeVideo('javascript:alert(1)')).toBeNull();
    expect(parseYouTubeVideo('https://evil.com/shorts/x1tSNyQ1mac')).toBeNull();
    expect(parseYouTubeVideo('https://youtube.com.evil.com/watch?v=x1tSNyQ1mac')).toBeNull();
    expect(parseYouTubeVideo('https://www.youtube.com/shorts/bad!')).toBeNull();
    expect(parseYouTubeVideo('https://www.youtube.com/watch')).toBeNull();
  });
});
