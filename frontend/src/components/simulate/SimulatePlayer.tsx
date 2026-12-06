// The 3D replay for result screens (#91), with the demo room's bundled meshes (#128).
// Loaded lazily (WebView + GLB assets stay out of app start-up and unit tests).

import { demoV3 } from '../../api/demoV3';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunResult } from '../../api/types';
import { bundledLoadersByAssetUrl } from '../../viewer/bundledMeshes';
import { RunPlayer } from './RunPlayer';

// The bundled meshes are demo-v2's; keyed by its asset urls, they never land on another room.
const LOADERS = bundledLoadersByAssetUrl(demoV3.room.objects);

export function SimulatePlayer(props: {
  api: SafeTwinApi;
  sessionId: string;
  run: ModuleRunResult;
  height?: number;
  onPlayback?: (state: 'playing' | 'ended') => void;
}) {
  return <RunPlayer key={props.run.runId} {...props} loadersByUrl={LOADERS} />;
}
