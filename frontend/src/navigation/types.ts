import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';

import type { ComparisonResult, ModuleRunRequest, ModuleRunResult, RoomSession } from '../api/types';

/** Bottom tabs from spec §5: Home · Scan · Simulate · Agent · Reports. */
export type RootTabParamList = {
  Home: undefined;
  /**
   * From Home (#188, #202): open the camera or the photo library, or start the bedroom
   * (`demo`), at once; `at` makes each tap new.
   */
  Scan: { source: 'camera' | 'library' | 'demo'; at: number } | undefined;
  /** From Confirm (#90): the saved twin's session. */
  Simulate: { sessionId: string } | undefined;
  /** From Simulate (#91): the run to explain. */
  Agent: { request: ModuleRunRequest; run: ModuleRunResult } | undefined;
  Reports: undefined;
  /** Confirm objects (#59): reached from Home / Scan, not shown as a tab. */
  Confirm: { twin: RoomSession } | undefined;
  /** Before / after (#92): reached from "Try this fix", not shown as a tab. */
  Compare: { comparison: ComparisonResult; sessionId?: string } | undefined;
};

export type RootTabScreenProps<T extends keyof RootTabParamList> = BottomTabScreenProps<
  RootTabParamList,
  T
>;
