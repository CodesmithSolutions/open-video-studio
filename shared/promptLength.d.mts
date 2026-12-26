export type PromptLimit = { max: number; unit?: 'utf16' | 'double-han' };
export function promptLength(prompt: string, unit?: PromptLimit['unit']): number;
