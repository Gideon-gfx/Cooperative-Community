import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';

export interface PickedFile { uri: string; name: string; type: string }

/** Opens the photo library; resolves null if cancelled or permission denied. */
export async function pickImage(): Promise<PickedFile | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
  if (res.canceled) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.fileName ?? `proof-${Date.now()}.jpg`, type: a.mimeType ?? 'image/jpeg' };
}

/** Opens the document picker for PDFs, the document format accepted by the upload API. */
export async function pickDocument(): Promise<PickedFile | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.[0]) return null;
  const asset = res.assets[0];
  return { uri: asset.uri, name: asset.name, type: asset.mimeType ?? 'application/pdf' };
}
