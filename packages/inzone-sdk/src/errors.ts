export class InzoneError extends Error {
  override name = 'InzoneError';
}

export class TimeoutError extends InzoneError {
  override name = 'TimeoutError';
  readonly key: string;
  constructor(key: string, ms: number) {
    super(`No reply for ${key} within ${ms} ms. The headset is off, out of range, or this model lacks the setting.`);
    this.key = key;
  }
}

export class UnsupportedError extends InzoneError {
  override name = 'UnsupportedError';
}

export class InvalidValueError extends InzoneError {
  override name = 'InvalidValueError';
}

export class DecodeError extends InzoneError {
  override name = 'DecodeError';
}

export class ClosedError extends InzoneError {
  override name = 'ClosedError';
  constructor() {
    super('The client is closed.');
  }
}

export class ReceiverUnavailableError extends InzoneError {
  override name = 'ReceiverUnavailableError';
  readonly reason: 'absent' | 'other-mode';
  constructor(reason: 'absent' | 'other-mode') {
    super(
      reason === 'absent'
        ? 'No INZONE receiver found.'
        : 'The receiver switch is on OTHER, which has no settings channel. Set it to PC.',
    );
    this.reason = reason;
  }
}

export class DescriptorMismatchError extends InzoneError {
  override name = 'DescriptorMismatchError';
  constructor() {
    super(
      'Output report 0x02 on this receiver is not owned by the 0xFF04 settings collection alone. Nothing was sent.',
    );
  }
}
