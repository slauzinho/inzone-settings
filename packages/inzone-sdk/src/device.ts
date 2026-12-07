export const SONY_VENDOR_ID = 0x054c;
export const CONTROL_USAGE_PAGE = 0xff04;

export const ReceiverProductId = { pc: 0x0fa8, other: 0x0fa9 } as const;
export type ReceiverMode = keyof typeof ReceiverProductId;

export const receiverFilters = Object.values(ReceiverProductId).map((productId) => ({
  vendorId: SONY_VENDOR_ID,
  productId,
}));

export function classifyReceiver(device: { vendorId: number; productId: number }): ReceiverMode | undefined {
  if (device.vendorId !== SONY_VENDOR_ID) return undefined;
  if (device.productId === ReceiverProductId.pc) return 'pc';
  if (device.productId === ReceiverProductId.other) return 'other';
  return undefined;
}
