import { isDeepStrictEqual } from 'node:util';
import { decodeSetting, type InzoneClient, type SettingValue, type WritableKey } from 'inzone-sdk';

function restoreSteps<K extends WritableKey>(key: K, original: Uint8Array): SettingValue<K>[] {
  const value = decodeSetting(key, original);
  if (key === 'autoPowerOffMinutes' && original[0] === 0 && original[1]) {
    return [original[1], value] as SettingValue<K>[];
  }
  return [value];
}

export async function restore<K extends WritableKey>(client: InzoneClient, key: K, original: Uint8Array) {
  for (const value of restoreSteps(key, original)) await client.set(key, value);
  const readback = await client.getRaw(key);
  return { readback, ok: isDeepStrictEqual(readback, original) };
}
