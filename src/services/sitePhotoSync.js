import { subscribeToCollection, saveDocument, deleteDocument } from './firestoreCollectionSync';
import { SITE_PHOTO_COLLECTION, SITE_PHOTO_FULL_COLLECTION } from '../utils/sitePhotos';

export function subscribeToSitePhotos(uid, onUpdate, onError) {
  return subscribeToCollection(uid, SITE_PHOTO_COLLECTION, onUpdate, onError);
}

// Full picture FIRST, then the preview/details. The website only lists
// previews, so if the app dies or the first write is rejected, the website
// never shows a photo whose full picture is missing.
export async function addSitePhotoRemote(uid, { meta, full }) {
  await saveDocument(uid, SITE_PHOTO_FULL_COLLECTION, full);
  return saveDocument(uid, SITE_PHOTO_COLLECTION, meta);
}

export function updateSitePhotoRemote(uid, meta) {
  return saveDocument(uid, SITE_PHOTO_COLLECTION, meta);
}

// Preview/details FIRST (takes it off the website at once), then the full
// picture. If the second delete fails, the leftover full picture is never
// shown anywhere.
export async function deleteSitePhotoRemote(uid, id) {
  await deleteDocument(uid, SITE_PHOTO_COLLECTION, id);
  return deleteDocument(uid, SITE_PHOTO_FULL_COLLECTION, id);
}
