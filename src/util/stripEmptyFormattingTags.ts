/** Strips all empty formatting tags, and line breaks, which a thought cannot hold. A note can hold line breaks, so with keepLineBreaks only those at either end are stripped, such as the one Safari adds to an empty contenteditable. */
const stripEmptyFormattingTags = (s: string, { keepLineBreaks }: { keepLineBreaks?: boolean } = {}) => {
  const stripped = s.replace(/((<\w+>)+( |\n|(<br>))*(<\/\w+>)+)+/g, '')
  return keepLineBreaks ? stripped.replace(/^(<br>)+|(<br>)+$/gi, '') : stripped.replace(/<br>/g, '')
}

export default stripEmptyFormattingTags
