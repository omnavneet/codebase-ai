export function codeSuggestions(answer: string) {
  return Array.from(answer.matchAll(/^```[^`\n]*\n([\s\S]*?)^```[ \t]*\r?$/gm),
    match => match[1].replace(/\r?\n$/, '')).filter(block => block.trim())
}

export function lineEdit(source: string, start: number, end: number) {
  // Keep untouched bytes, including mixed line endings and the final newline.
  const lines = source.split(/(?<=\n)/)
  const selected = lines.slice(start - 1, end).join('')
  const ending = selected.match(/\r?\n$/)?.[0] ?? ''
  const newline = selected.match(/\r?\n/)?.[0] ?? source.match(/\r?\n/)?.[0] ?? '\n'
  const original = selected.slice(0, selected.length - ending.length).replace(/\r\n/g, '\n')
  return {
    original,
    replace(value: string) {
      const replacement = value ? value.replace(/\r?\n/g, newline) + ending : ''
      return lines.slice(0, start - 1).join('') + replacement + lines.slice(end).join('')
    },
  }
}
