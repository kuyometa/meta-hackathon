// The bedroom's real photo (#197), published with its owner's consent: a resized copy
// (max 1280 px, no EXIF/GPS) bundled with the app. The office lobby has no photo (no
// consent), and user photos are never bundled or stored.

import type { ImageSourcePropType } from 'react-native';

export interface BundledPhoto {
  source: ImageSourcePropType;
  width: number;
  height: number;
}

/** Null until the resized copy is added to `assets/rooms/bedroom.jpg`. */
export const BEDROOM_PHOTO: BundledPhoto | null = null;
