// Camera / gallery for Scan (#117), via expo-image-picker (approved; works in Expo Go and in
// a standalone build). One module, so tests mock it in one place.

import * as ImagePicker from 'expo-image-picker';

export type PhotoSource = 'camera' | 'library';

export type PickResult =
  | { kind: 'photo'; uri: string; width: number; height: number }
  | { kind: 'cancel' }
  | { kind: 'denied'; source: PhotoSource };

const OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  // JPEG at 0.7: the picker has no pixel-size option; the backend scales for SAM (ADR-0003).
  quality: 0.7,
  allowsEditing: false,
  exif: false,
  // iOS: hand over a JPEG rather than HEIC.
  preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

/**
 * Camera asks for permission on the first tap. The iOS / Android photo pickers run out of
 * process and need no library permission, so choosing from the gallery never prompts.
 */
export async function pickPhoto(source: PhotoSource): Promise<PickResult> {
  if (source === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) return { kind: 'denied', source };
  }
  const r =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(OPTIONS)
      : await ImagePicker.launchImageLibraryAsync(OPTIONS);
  const a = r.canceled ? undefined : r.assets?.[0];
  if (!a) return { kind: 'cancel' };
  return { kind: 'photo', uri: a.uri, width: a.width, height: a.height };
}

export const pickerCopy = {
  camera: 'Take a photo',
  library: 'Choose from gallery',
  denied:
    'SafeTwin can’t use the camera. You can allow it in Settings, choose a photo from the gallery, or use the demo room.',
  tip: 'Stand in a corner and fit as much of the floor and furniture as you can.',
};
