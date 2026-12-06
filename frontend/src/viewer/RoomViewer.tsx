// React Native wrapper around the bundled three.js viewer page (#58, ADR-0004 §4).
// The page is an inline HTML string (viewer/build.mjs), so it needs no network.

import { useCallback, useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { VIEWER_HTML } from '../../viewer/dist/viewerBundle';
import {
  commandScript,
  parseViewerEvent,
  readyCommands,
  type ViewerCommand,
  type ViewerEvent,
  type ViewerObject,
  type ViewerPoses,
  type ViewerRoom,
  type ViewerSettings,
} from './messages';
import { useTheme } from '../theme/useTheme';
import { isAllowedViewerNavigation, VIEWER_BASE_URL } from './navigation';

export interface RoomViewerHandle {
  loadRoom(room: ViewerRoom, objects: ViewerObject[]): void;
  setMesh(objectId: string, uri: string): void;
  play(poses?: ViewerPoses): void;
  pause(): void;
  seek(t: number): void;
  spin(on: boolean): void;
}

interface Props {
  ref?: Ref<RoomViewerHandle>;
  onEvent?: (event: ViewerEvent) => void;
}

// react-native-webview defaults its extra-props parameter to `undefined`, which makes
// the props type `never` under this TypeScript version; pass an empty props type.
type NoExtraProps = Record<never, never>;

export function RoomViewer({ ref, onEvent }: Props) {
  const webview = useRef<WebView<NoExtraProps>>(null);
  const ready = useRef(false);
  const queue = useRef<ViewerCommand[]>([]);
  const { scheme } = useTheme();
  /** Current settings, re-sent whole on every change and on every `ready`. */
  const settings = useRef<ViewerSettings>({ reduceMotion: false, colorScheme: scheme });

  const send = useCallback((command: ViewerCommand) => {
    if (!ready.current || !webview.current) {
      queue.current.push(command);
      return;
    }
    webview.current.injectJavaScript(commandScript(command));
  }, []);

  const updateSettings = useCallback(
    (patch: Partial<ViewerSettings>) => {
      settings.current = { ...settings.current, ...patch };
      send({ type: 'settings', ...settings.current });
    },
    [send],
  );

  // The 3D room follows the app's light/dark theme (#136).
  useEffect(() => {
    updateSettings({ colorScheme: scheme });
  }, [scheme, updateSettings]);

  // iOS Reduce Motion → the page skips the camera follow and marker pulses (#129).
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => live && updateSettings({ reduceMotion: value }),
      () => {},
    );
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) =>
      updateSettings({ reduceMotion: value }),
    );
    return () => {
      live = false;
      sub.remove();
    };
  }, [updateSettings]);

  useImperativeHandle(
    ref,
    () => ({
      loadRoom: (room, objects) => send({ type: 'loadRoom', room, objects }),
      setMesh: (objectId, uri) => send({ type: 'setMesh', objectId, uri }),
      play: (poses) => send({ type: 'play', poses }),
      pause: () => send({ type: 'pause' }),
      seek: (t) => send({ type: 'seek', t }),
      spin: (on) => send({ type: 'spin', on }),
    }),
    [send],
  );

  const onMessage = useCallback(
    (e: WebViewMessageEvent) => {
      const event = parseViewerEvent(e.nativeEvent.data);
      if (event.type === 'ready') {
        ready.current = true;
        const pending = queue.current;
        queue.current = [];
        readyCommands(pending, settings.current).forEach(send);
      }
      onEvent?.(event);
    },
    [onEvent, send],
  );

  return (
    <WebView<NoExtraProps>
      ref={webview}
      style={styles.fill}
      source={{ html: VIEWER_HTML, baseUrl: VIEWER_BASE_URL }}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(req) => isAllowedViewerNavigation(req.url)}
      onMessage={onMessage}
      onError={(e) => onEvent?.({ type: 'error', message: 'WebView error', detail: e.nativeEvent.description })}
      onContentProcessDidTerminate={() => {
        ready.current = false;
        onEvent?.({ type: 'error', message: 'WebView content process terminated' });
        webview.current?.reload();
      }}
      javaScriptEnabled
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      setSupportMultipleWindows={false}
      allowsInlineMediaPlayback
      webviewDebuggingEnabled={__DEV__}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: 'transparent' },
});
