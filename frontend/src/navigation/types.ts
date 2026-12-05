import type { BottomTabScreenProps } from '@react-navigation/bottom-tabs';

/** Bottom tabs from spec §5: Home · Scan · Simulate · Agent · Reports. */
export type RootTabParamList = {
  Home: undefined;
  Scan: undefined;
  Simulate: undefined;
  Agent: undefined;
  Reports: undefined;
  /** Confirm objects (#59): reached from Home / Scan, not shown as a tab. */
  Confirm: undefined;
};

export type RootTabScreenProps<T extends keyof RootTabParamList> = BottomTabScreenProps<
  RootTabParamList,
  T
>;
