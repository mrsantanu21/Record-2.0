import { reverseGeocodeApi } from './api';

export interface VoiceCaptureController {
  supported: boolean;
  start: (
    onTranscript: (text: string) => void,
    onError: (message: string) => void,
    onEnd: () => void,
  ) => void;
  stop: () => void;
}

export interface VoiceCaptureEnvironment {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  isSecureContext?: boolean;
}

export function mapVoiceErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Allow microphone access in browser settings.';
    case 'no-speech':
      return 'No speech was detected. Please try speaking again.';
    case 'audio-capture':
      return 'No working microphone was found. Check your microphone connection.';
    case 'network':
      return 'Speech recognition could not connect. Check your internet connection and try again.';
    default:
      return 'Voice input encountered an issue. You can type your description instead.';
  }
}

export function createVoiceCapture(env?: VoiceCaptureEnvironment): VoiceCaptureController {
  const win =
    env ??
    (typeof window !== 'undefined'
      ? (window as unknown as VoiceCaptureEnvironment)
      : {});
  const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

  let activeRec: SpeechRecognitionLike | null = null;

  const disposeActive = () => {
    if (!activeRec) return;
    const prev = activeRec;
    activeRec = null;
    prev.onresult = null;
    prev.onerror = null;
    prev.onend = null;
    try {
      prev.stop();
    } catch {
      // ignore stop errors on already-ended instances
    }
  };

  return {
    supported: Boolean(SpeechRec),
    start(onTranscript, onError, onEnd) {
      if (win.isSecureContext === false) {
        onError(
          'Microphone access requires a secure connection (HTTPS or localhost). You can type your description instead.',
        );
        onEnd();
        return;
      }

      if (!SpeechRec) {
        onError('Voice input is not supported in this browser. You can type instead.');
        onEnd();
        return;
      }

      disposeActive();

      try {
        const rec = new SpeechRec();
        rec.lang = 'en-US';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onresult = (event) => {
          const transcript = event.results?.[0]?.[0]?.transcript ?? '';
          if (transcript) onTranscript(transcript);
        };
        rec.onerror = (event) => {
          onError(mapVoiceErrorMessage(event.error));
        };
        rec.onend = () => {
          if (activeRec === rec) {
            activeRec = null;
          }
          onEnd();
        };
        activeRec = rec;
        rec.start();
      } catch {
        disposeActive();
        onError('Unable to start voice input. You can type your description instead.');
        onEnd();
      }
    },
    stop() {
      disposeActive();
    },
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function detectBrowserLocation(): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser. Please enter location manually.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const latNum = pos.coords.latitude;
        const lngNum = pos.coords.longitude;
        const lat = latNum.toFixed(5);
        const lng = lngNum.toFixed(5);
        const acc =
          typeof pos.coords.accuracy === 'number' && Number.isFinite(pos.coords.accuracy)
            ? ` (±${Math.round(pos.coords.accuracy)}m)`
            : '';
        try {
          const geo = await reverseGeocodeApi(latNum, lngNum);
          if (!geo.fallback && geo.formattedAddress) {
            resolve(`${geo.formattedAddress} [GPS ${lat}, ${lng}${acc}]`);
            return;
          }
        } catch {
          // Fall back cleanly to raw coordinates
        }
        resolve(`${lat}, ${lng}${acc} (GPS)`);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('Location permission denied. You can enter a location manually or skip it.'));
        } else {
          reject(new Error('Could not detect current location. You can enter it manually.'));
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 },
    );
  });
}

export function formatShortDateTime(iso: string): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
}

export function formatTimeOnly(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeTime(iso: string): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
