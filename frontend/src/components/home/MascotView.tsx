// The mascot's 3D part (#186), imported lazily by Mascot.tsx so neither the WebView nor
// the three.js page is loaded at app start-up.

import { Asset } from 'expo-asset';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { MASCOT_HTML } from '../../../viewer/dist/viewerBundle';
import { glbDataUri } from '../../viewer/base64';
import { isAllowedViewerNavigation, VIEWER_BASE_URL } from '../../viewer/navigation';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro asset module */
const MASCOT_GLB = require('../../../assets/mascot/mascot.glb');
/* eslint-enable @typescript-eslint/no-require-imports */

type NoExtraProps = Record<never, never>;

function readBytes(uri: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', uri);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () =>
      xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)
        ? resolve(new Uint8Array(xhr.response as ArrayBuffer))
        : reject(new Error(`HTTP ${xhr.status}`));
    xhr.onerror = () => reject(new Error(`cannot read ${uri}`));
    xhr.send();
  });
}

async function mascotUri(): Promise<string> {
  const asset = Asset.fromModule(MASCOT_GLB);
  await asset.downloadAsync();
  return glbDataUri(await readBytes(asset.localUri ?? asset.uri));
}

interface Props {
  visible: boolean;
  /** Changes when the mascot is tapped: say hello again. */
  helloCount: number;
  onLoaded: () => void;
  onFail: () => void;
}

export function MascotView({ visible, helloCount, onLoaded, onFail }: Props) {
  const webview = useRef<WebView<NoExtraProps>>(null);
  const send = (msg: object) =>
    webview.current?.injectJavaScript(`window.__stMascot && window.__stMascot.receive(${JSON.stringify(msg)}); true;`);

  useEffect(() => {
    if (helloCount > 0) send({ type: 'hello' });
  }, [helloCount]);

  const onMessage = async (e: WebViewMessageEvent) => {
    let event: { type?: string };
    try {
      event = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (event.type === 'ready') {
      send({ type: 'settings', reduceMotion: await AccessibilityInfo.isReduceMotionEnabled() });
      try {
        send({ type: 'load', uri: await mascotUri() });
      } catch {
        onFail();
      }
    } else if (event.type === 'loaded') onLoaded();
    else if (event.type === 'error') onFail();
  };

  return (
    <WebView<NoExtraProps>
      ref={webview}
      style={[styles.fill, { opacity: visible ? 1 : 0 }]}
      source={{ html: MASCOT_HTML, baseUrl: VIEWER_BASE_URL }}
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={(req) => isAllowedViewerNavigation(req.url)}
      onMessage={onMessage}
      onError={onFail}
      onContentProcessDidTerminate={onFail}
      javaScriptEnabled
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      setSupportMultipleWindows={false}
      pointerEvents="none"
      testID="mascot-3d"
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, width: '100%', backgroundColor: 'transparent' },
});
