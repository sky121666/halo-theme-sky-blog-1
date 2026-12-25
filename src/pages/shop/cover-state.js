// @ts-check

export {
  INTRINSIC_COVER_MAX_PX,
  isIntrinsicCover,
  mountHomeShowcase,
  mountShopCovers,
  observeNearViewport,
  readSharedGlobalInfo,
  resolveCoverState,
} from "../../common/js/shop-shared.js";

export const SINGLE_RATIO_MIN = 0.8;
export const SINGLE_RATIO_MAX = 1.65;
export const SINGLE_COVER_TOLERANCE = 0.04;

/**
 * @param {number} naturalWidth
 * @param {number} naturalHeight
 * @returns {number | null}
 */
export function computeSingleGalleryRatio(naturalWidth, naturalHeight) {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return null;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return null;
  const raw = naturalWidth / naturalHeight;
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.min(SINGLE_RATIO_MAX, Math.max(SINGLE_RATIO_MIN, raw));
}

/**
 * @param {number} naturalWidth
 * @param {number} naturalHeight
 * @param {number} frameWidth
 * @param {number} frameHeight
 * @returns {"cover" | "contain" | null}
 */
export function computeSingleGalleryFit(naturalWidth, naturalHeight, frameWidth, frameHeight) {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(frameHeight)
  ) {
    return null;
  }
  if (!(naturalWidth > 0) || !(naturalHeight > 0) || !(frameWidth > 0) || !(frameHeight > 0)) return null;
  const naturalRatio = naturalWidth / naturalHeight;
  const frameRatio = frameWidth / frameHeight;
  if (!Number.isFinite(naturalRatio) || !Number.isFinite(frameRatio) || naturalRatio <= 0 || frameRatio <= 0) return null;
  return Math.abs(frameRatio - naturalRatio) / naturalRatio <= SINGLE_COVER_TOLERANCE ? "cover" : "contain";
}

/**
 * @param {number} naturalWidth
 * @param {number} naturalHeight
 * @returns {number}
 */
export function computeIntrinsicScale(naturalWidth, naturalHeight) {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return 1;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return 1;
  const longest = Math.max(naturalWidth, naturalHeight);
  return Math.max(1, Math.min(2, 144 / longest));
}
