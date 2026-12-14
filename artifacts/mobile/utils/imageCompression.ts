import * as ImageManipulator from "expo-image-manipulator";

export interface ImagePickerAssetLike {
  uri?: string | null;
  base64?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
}

/**
 * Compress a student/teacher/alumni profile photo to a compact JPEG data URI
 * (max width 320px, quality 0.65 -> typically 15-30 KB instead of 300 KB-1.5 MB).
 * Falls back safely to the original picker base64 if image manipulation fails.
 */
export async function compressAvatarPhoto(
  asset: ImagePickerAssetLike,
  maxWidth = 320,
  compress = 0.65,
): Promise<string | null> {
  if (asset.uri) {
    try {
      const actions: ImageManipulator.Action[] =
        !asset.width || asset.width > maxWidth ? [{ resize: { width: maxWidth } }] : [];
      const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
        compress,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      });
      if (manipulated.base64) {
        return `data:image/jpeg;base64,${manipulated.base64}`;
      }
    } catch {
      // Fall through to raw base64 fallback below.
    }
  }
  if (asset.base64) {
    const mime = asset.mimeType || "image/jpeg";
    return `data:${mime};base64,${asset.base64}`;
  }
  return null;
}

/**
 * Compress an uploaded supporting document / attendance attachment photo
 * (max width 1024px, JPEG quality 0.68 -> typically 60-150 KB).
 */
export async function compressDocumentPhoto(
  asset: ImagePickerAssetLike,
  maxWidth = 1024,
  compress = 0.68,
): Promise<{ base64: string; mimeType: string } | null> {
  if (asset.uri) {
    try {
      const actions: ImageManipulator.Action[] =
        !asset.width || asset.width > maxWidth ? [{ resize: { width: maxWidth } }] : [];
      const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
        compress,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      });
      if (manipulated.base64) {
        return { base64: manipulated.base64, mimeType: "image/jpeg" };
      }
    } catch {
      // Fall through to raw base64 fallback below.
    }
  }
  if (asset.base64) {
    return {
      base64: asset.base64,
      mimeType: asset.mimeType || "image/jpeg",
    };
  }
  return null;
}

/**
 * Compress school branding assets (logo / stamp / signature).
 * Preserves PNG transparency when the source image is PNG; otherwise uses JPEG 0.72.
 */
export async function compressBrandingImage(
  asset: ImagePickerAssetLike,
  isLogo: boolean,
): Promise<string | null> {
  const maxWidth = isLogo ? 400 : 600;
  const isPng =
    (asset.mimeType || "").toLowerCase().includes("png") ||
    (asset.uri || "").toLowerCase().endsWith(".png");

  if (asset.uri) {
    try {
      const actions: ImageManipulator.Action[] =
        !asset.width || asset.width > maxWidth ? [{ resize: { width: maxWidth } }] : [];
      const format = isPng
        ? ImageManipulator.SaveFormat.PNG
        : ImageManipulator.SaveFormat.JPEG;
      const manipulated = await ImageManipulator.manipulateAsync(asset.uri, actions, {
        compress: isPng ? 0.8 : 0.72,
        format,
        base64: true,
      });
      if (manipulated.base64) {
        const mime = isPng ? "image/png" : "image/jpeg";
        return `data:${mime};base64,${manipulated.base64}`;
      }
    } catch {
      // Fall through to raw base64 fallback below.
    }
  }
  if (asset.base64) {
    const mime = asset.mimeType || (isPng ? "image/png" : "image/jpeg");
    return `data:${mime};base64,${asset.base64}`;
  }
  return null;
}
