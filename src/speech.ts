let lastText = '', lastTime = 0
/** Finishes every sentence. Only a new section (now) may interrupt. */
export function say(text: string, language: string, now = false) {
  if (!('speechSynthesis' in window)) return
  const t = performance.now(), passed = t - lastTime
  // Safari occasionally gets stuck on "speaking", so carry on after 12 s regardless
  if (!now && ((speechSynthesis.speaking && passed < 12000) || passed < 2500 || (text === lastText && passed < 7000))) return
  lastText = text
  lastTime = t
  speechSynthesis.cancel()
  const sentence = new SpeechSynthesisUtterance(text)
  sentence.lang = language
  speechSynthesis.speak(sentence)
}
export const silence = () => window.speechSynthesis?.cancel()
