const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const alphabet = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index))

export const countries = alphabet.flatMap((first) => alphabet.map((second) => `${first}${second}`))
  .map((code) => ({ code, name: regionNames.of(code) }))
  .filter(({ code, name }) => name && name !== code && name !== 'Unknown Region')
  .sort((a, b) => a.name.localeCompare(b.name))

