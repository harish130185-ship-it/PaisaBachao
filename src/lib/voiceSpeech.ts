import type { LanguageCode } from '@/types/domain';

interface NativeVoiceBridge {
  startVoiceRecognition?: (localeTag: string) => boolean;
  stopVoiceRecognition?: () => boolean;
  isNativeVoiceAvailable?: () => boolean;
}

export function getSpeechLocaleTag(lang: LanguageCode): string {
  switch (lang) {
    case 'hi':
      return 'hi-IN';
    case 'gu':
      return 'gu-IN';
    case 'hg':
    case 'en':
    default:
      return 'en-IN';
  }
}

export function getNativeVoiceBridge(): NativeVoiceBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { PaisaBachaoAndroid?: NativeVoiceBridge })
    .PaisaBachaoAndroid;
  if (!candidate || typeof candidate.startVoiceRecognition !== 'function') {
    return null;
  }
  return candidate;
}

export function isWebSpeechSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function getVoiceEngineAvailability(): 'native_android' | 'web_speech' | 'manual_only' {
  const nativeBridge = getNativeVoiceBridge();
  if (
    nativeBridge &&
    (typeof nativeBridge.isNativeVoiceAvailable !== 'function' ||
      nativeBridge.isNativeVoiceAvailable())
  ) {
    return 'native_android';
  }
  if (isWebSpeechSupported()) return 'web_speech';
  return 'manual_only';
}
