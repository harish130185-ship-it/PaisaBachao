import type { LanguageCode } from '@/types/domain';

interface NativeVoiceBridge {
  startVoiceRecognition?: (localeTag: string) => boolean;
  startVoiceRecognitionSession?: (localeTag: string, clientSessionId: string) => boolean;
  stopVoiceRecognition?: () => boolean;
  isNativeVoiceAvailable?: () => boolean;
  getVoiceDiagnostics?: () => string;
  openAppDetailsSettings?: () => boolean;
  speakText?: (text: string, localeTag: string) => boolean;
  stopSpeaking?: () => boolean;
}

export interface NativeVoiceDiagnostics {
  available: boolean;
  onDeviceAvailable: boolean;
  permissionGranted: boolean;
  providerPackage: string | null;
}

export function getNativeVoiceDiagnostics(): NativeVoiceDiagnostics | null {
  const bridge = getNativeVoiceBridge();
  if (!bridge || typeof bridge.getVoiceDiagnostics !== 'function') return null;
  try {
    const parsed = JSON.parse(bridge.getVoiceDiagnostics()) as Partial<NativeVoiceDiagnostics>;
    return {
      available: Boolean(parsed.available),
      onDeviceAvailable: Boolean(parsed.onDeviceAvailable),
      permissionGranted: Boolean(parsed.permissionGranted),
      providerPackage:
        typeof parsed.providerPackage === 'string' && parsed.providerPackage.trim()
          ? parsed.providerPackage.trim()
          : null,
    };
  } catch {
    return null;
  }
}

export function openNativeAppDetailsSettings(): boolean {
  try {
    return Boolean(getNativeVoiceBridge()?.openAppDetailsSettings?.());
  } catch {
    return false;
  }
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

let activeTtsSpeaking = false;

export function isVoiceConfirmationSpeaking(): boolean {
  if (activeTtsSpeaking) return true;
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    return Boolean(window.speechSynthesis.speaking);
  }
  return false;
}

export function stopVoiceConfirmation(): void {
  activeTtsSpeaking = false;
  try {
    getNativeVoiceBridge()?.stopSpeaking?.();
  } catch {
    // ignore native TTS stop errors
  }
  try {
    if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore web TTS stop errors
  }
}

/**
 * Reads a brief confirmation aloud (opt-in only). Callers must ensure speech
 * recognition is stopped before invoking this so the app never listens to its own audio.
 */
export function speakVoiceConfirmation(text: string, lang: LanguageCode): Promise<void> {
  const clean = (text || '').trim();
  if (!clean || typeof window === 'undefined') return Promise.resolve();

  stopVoiceConfirmation();
  const locale = getSpeechLocaleTag(lang);
  const nativeBridge = getNativeVoiceBridge();
  if (nativeBridge && typeof nativeBridge.speakText === 'function') {
    activeTtsSpeaking = true;
    try {
      const started = nativeBridge.speakText(clean, locale);
      if (!started) {
        activeTtsSpeaking = false;
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        window.setTimeout(() => {
          activeTtsSpeaking = false;
          resolve();
        }, Math.min(4000, Math.max(1200, clean.length * 65)));
      });
    } catch {
      activeTtsSpeaking = false;
      return Promise.resolve();
    }
  }

  if (typeof window.speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      activeTtsSpeaking = false;
      resolve();
    };
    try {
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = locale;
      utter.rate = 1.05;
      utter.onend = finish;
      utter.onerror = finish;
      activeTtsSpeaking = true;
      window.speechSynthesis.speak(utter);
      window.setTimeout(finish, 4500);
    } catch {
      finish();
    }
  });
}
