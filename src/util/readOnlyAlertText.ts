import ellipsize from './ellipsize'

/** Generates the alert text for read-only thoughts that a command could not act on. Names a single thought and counts several. */
const readOnlyAlertText = (
  /** The values of the read-only thoughts. */
  values: string[],
  /** What could not be done to the thoughts. */
  action: 'archived' | 'deleted',
): string =>
  values.length === 1
    ? `"${ellipsize(values[0])}" is read-only and cannot be ${action}.`
    : `${values.length} thoughts are read-only and cannot be ${action}.`

export default readOnlyAlertText
