import wordsData from './sensitive-words.json';

const sensitiveWords: string[] = (wordsData as { words: string[] }).words;

/**
 * Check if the input contains any sensitive words.
 * Returns the first matched word, or null if clean.
 */
export function detectSensitiveWord(input: string): string | null {
  const lower = input.toLowerCase();

  for (const word of sensitiveWords) {
    if (lower.includes(word.toLowerCase())) {
      return word;
    }
  }

  return null;
}
