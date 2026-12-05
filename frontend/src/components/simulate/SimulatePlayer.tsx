// The 3D replay for result screens (#91), with the scanned room's bundled meshes.
// Loaded lazily (WebView + GLB assets stay out of app start-up and unit tests).

import { fixtures } from '../../api/fixtures';
import type { SafeTwinApi } from '../../api/SafeTwinApi';
import type { ModuleRunResult } from '../../api/types';
import { bundledLoadersByAssetUrl } from '../../viewer/bundledMeshes';
import { RunPlayer } from './RunPlayer';

const LOADERS = bundledLoadersByAssetUrl(fixtures.scannedRoom.objects);

export function SimulatePlayer(props: {
  api: SafeTwinApi;
  sessionId: string;
  run: ModuleRunResult;
  height?: number;
}) {
  return <RunPlayer key={props.run.runId} {...props} loadersByUrl={LOADERS} />;
}
