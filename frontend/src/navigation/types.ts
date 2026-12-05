import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';

import type { ComparisonResult } from '../api/types';

/** Bottom tabs from spec §5: Home · Scan · Simulate · Agent · Reports. */
export type RootTabParamList = {
  Home: undefined;
  Scan: undefined;
  Simulate: undefined;
  Agent: undefined;
  Reports: undefined;
  /** Confirm objects (#59): reached from Home / Scan, not shown as a tab. */
  Confirm: undefined;
  /** Before / after (#92): reached from "Try this fix", not shown as a tab. */
  Compare: { comparison: ComparisonResult } | undefined;
};

export type RootTabScreenProps<T extends keyof RootTabParamList> = BottomTabScreenProps<
  RootTabParamList,
  T
>;
