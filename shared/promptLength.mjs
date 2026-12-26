// HappyHorse allows 2,500 Chinese or 5,000 other characters. Estimate mixed
// prompts by charging two units per Han character.
export function promptLength(prompt, unit) {
  if (unit === 'utf16') return prompt.length;
  let count = 0;
  for (const char of prompt) {
    count += unit === 'double-han' && /\p{Script=Han}/u.test(char) ? 2 : 1;
  }
  return count;
}
