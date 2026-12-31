import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAndroidBridgeStatus } from '@/lib/androidBridge';
import {
  checkForNativeAppUpdate,
  completeNativeAppUpdate,
  getNativeAppUpdateStatus,
  isNativeAppUpdateBridgeAvailable,
  parseAppUpdateSnapshot,
  resetNativeAppUpdateBridgeStateForTests,
  startNativeFlexibleUpdate,
  subscribeNativeAppUpdateEvents,
} from '@/lib/androidAppUpdates';

interface MockPort {
  postMessage: (msg: string) => void;
  onmessage: ((ev: { data?: unknown }) => void) | null;
}

describe('androidAppUpdates WebMessageListener bridge', () => {
  afterEach(() => {
    resetNativeAppUpdateBridgeStateForTests();
    vi.unstubAllGlobals();
  });

  it('returns null gracefully on Web/PWA where native update bridge is absent', async () => {
    vi.stubGlobal('window', {
      setTimeout,
      clearTimeout,
    });
    expect(isNativeAppUpdateBridgeAvailable()).toBe(false);
    expect(await getNativeAppUpdateStatus()).toBeNull();
    expect(await checkForNativeAppUpdate()).toBeNull();
    expect(await startNativeFlexibleUpdate()).toBeNull();
    expect(await completeNativeAppUpdate()).toBeNull();
  });

  it('parses and clamps update snapshots safely', () => {
    const parsed = parseAppUpdateSnapshot({
      versionName: '3.0.0',
      versionCode: 4,
      installSource: 'play_store',
      state: 'downloading',
      availableVersionCode: 5,
      bytesDownloaded: 500,
      totalBytes: 1000,
      downloadPercent: 140,
      message: 'Downloading...',
    });
    expect(parsed).toEqual({
      versionName: '3.0.0',
      versionCode: 4,
      installSource: 'play_store',
      state: 'downloading',
      availableVersionCode: 5,
      bytesDownloaded: 500,
      totalBytes: 1000,
      downloadPercent: 100,
      message: 'Downloading...',
    });

    const invalidState = parseAppUpdateSnapshot({
      versionName: '3.0.0',
      versionCode: 4,
      installSource: 'unknown_source',
      state: 'force_apk_download',
    });
    expect(invalidState?.installSource).toBe('sideloaded');
    expect(invalidState?.state).toBe('error');
    expect(parseAppUpdateSnapshot(null)).toBeNull();
  });

  it('handles full command lifecycle and streaming InstallState progress events', async () => {
    const sent: Array<{ type: string; requestId: string }> = [];
    const seenEvents: string[] = [];

    const port: MockPort = {
      onmessage: null,
      postMessage: (raw) => {
        const msg = JSON.parse(raw) as { type: string; requestId: string };
        sent.push(msg);
        queueMicrotask(() => {
          if (msg.type === 'check_for_update') {
            port.onmessage?.({
              data: JSON.stringify({
                type: 'update_result',
                requestId: msg.requestId,
                versionName: '3.0.0',
                versionCode: 4,
                installSource: 'play_store',
                state: 'available',
                availableVersionCode: 5,
                bytesDownloaded: 0,
                totalBytes: 0,
                message: 'A newer version is available on Google Play.',
              }),
            });
          } else if (msg.type === 'start_flexible_update') {
            port.onmessage?.({
              data: JSON.stringify({
                type: 'update_result',
                requestId: msg.requestId,
                versionName: '3.0.0',
                versionCode: 4,
                installSource: 'play_store',
                state: 'downloading',
                availableVersionCode: 5,
                bytesDownloaded: 250,
                totalBytes: 1000,
                downloadPercent: 25,
                message: 'Downloading update in background...',
              }),
            });
          } else if (msg.type === 'complete_update') {
            port.onmessage?.({
              data: JSON.stringify({
                type: 'update_result',
                requestId: msg.requestId,
                versionName: '3.0.0',
                versionCode: 4,
                installSource: 'play_store',
                state: 'installing',
                availableVersionCode: 5,
                bytesDownloaded: 1000,
                totalBytes: 1000,
                downloadPercent: 100,
                message: 'Restarting to finish update...',
              }),
            });
          }
        });
      },
    };

    vi.stubGlobal('window', {
      PaisaBachaoUpdates: port,
      PaisaBachaoAndroid: {
        getBridgeInfo: () =>
          JSON.stringify({
            platform: 'android',
            version: 5,
            hostedOrigin: 'https://paisabachao.railplus.in',
            appVersionName: '3.0.0',
            appVersionCode: 4,
            nativeGoogleAuthAvailable: true,
            nativeGoogleAuthConfigured: true,
            nativeAppUpdateAvailable: true,
            notificationAccessGranted: false,
            disclosureConsented: false,
            listenerEnabled: false,
            selectedSourceIds: [],
            pendingCount: 0,
          }),
      },
      setTimeout,
      clearTimeout,
    });

    const bridgeStatus = getAndroidBridgeStatus();
    expect(bridgeStatus?.appVersionName).toBe('3.0.0');
    expect(bridgeStatus?.appVersionCode).toBe(4);
    expect(bridgeStatus?.nativeAppUpdateAvailable).toBe(true);

    const unsubscribe = subscribeNativeAppUpdateEvents((snap) => {
      seenEvents.push(`${snap.state}:${snap.downloadPercent ?? ''}`);
    });

    const checked = await checkForNativeAppUpdate();
    expect(checked?.state).toBe('available');
    expect(checked?.availableVersionCode).toBe(5);

    const started = await startNativeFlexibleUpdate();
    expect(started?.state).toBe('downloading');
    expect(started?.downloadPercent).toBe(25);

    // Push live downloaded event from native InstallStateUpdatedListener
    port.onmessage?.({
      data: JSON.stringify({
        type: 'update_state',
        versionName: '3.0.0',
        versionCode: 4,
        installSource: 'play_store',
        state: 'downloaded',
        availableVersionCode: 5,
        bytesDownloaded: 1000,
        totalBytes: 1000,
        downloadPercent: 100,
        message: 'Update downloaded. Save any open entry, then tap Restart to update.',
      }),
    });

    const completed = await completeNativeAppUpdate();
    expect(completed?.state).toBe('installing');
    unsubscribe();

    expect(sent.map((m) => m.type)).toEqual([
      'check_for_update',
      'start_flexible_update',
      'complete_update',
    ]);
    expect(seenEvents).toEqual(['available:', 'downloading:25', 'downloaded:100', 'installing:100']);
  });
});
